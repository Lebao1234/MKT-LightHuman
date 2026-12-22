import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { supabase } from '../config/supabase';
import { parseId } from '../helpers/parseId';
import { formatPaginated } from '../helpers/pagination';
import { cleanFileNameForStorage } from '../helpers/fileUtils';
import { badRequest, HttpError, notFound } from '../helpers/http';
import {
  assertCanDeletePost,
  assertCanEditPost,
  assertRefsExist,
  canEditPostRecord,
  hasPermission,
  isManager,
  isMediaManager,
  isManagerOrOwner,
} from '../helpers/permissions';
import { USER_MINIMAL_SELECT, USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { sendRealtimeNotification } from '../sockets/socketManager';
import type {
  CreatePostInput,
  ListPostsQuery,
  SetAssigneesInput,
  UpdatePostChannelInput,
  UpdatePostInput,
  ReviewPostInput,
} from '../schemas/media';
import type { BulkIdsInput } from '../schemas/common';
import { runBulkDelete } from '../helpers/bulk';

const BUCKET = 'attachments';

const listInclude = {
  channel:   { select: { id: true, name: true, platform: true } },
  channels:  {
    select: {
      id:           true,
      channel_id:   true,
      url:          true,
      published_at: true,
      channel:      { select: { id: true, name: true, platform: true } },
    },
    orderBy: { id: 'asc' as const },
  },
  campaign:  { select: { id: true, name: true } },
  owner:     { select: USER_SUMMARY_SELECT },
  assignees: { select: { user_id: true, role: true, user: { select: USER_SUMMARY_SELECT } } },
  tags:      { select: { tag: { select: { id: true, name: true } } } },
  // Snapshot số liệu mới nhất, để bảng hiển thị lượt xem mà không cần gọi thêm
  metrics:   { orderBy: { captured_at: 'desc' as const }, take: 1 },
} satisfies Prisma.PostInclude;

type PostWithList = Prisma.PostGetPayload<{ include: typeof listInclude }>;

// Phẳng hoá quan hệ cho frontend: tags thành mảng {id, name}, metrics[0]
// thành latest_metric, kèm cờ can_edit để giao diện ẩn/hiện nút sửa.
const present = (post: PostWithList, user: { id: number; role: string }) => {
  const { tags, metrics, ...rest } = post;
  return {
    ...rest,
    tags:          tags.map((t) => t.tag),
    latest_metric: metrics[0] ?? null,
    can_edit:      canEditPostRecord(user, post),
    can_delete:    isManagerOrOwner(user, post.owner_id),
  };
};

const requireId = (raw: string) => {
  const id = parseId(raw);
  if (id === null) throw badRequest('ID bài đăng không hợp lệ.');
  return id;
};

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

// Tag nhập bằng tên: tên chưa có thì tạo mới. So khớp không phân biệt hoa
// thường để "Tuyển dụng" và "tuyển dụng" không thành hai tag.
const resolveTagIds = async (names: string[]): Promise<number[]> => {
  if (names.length === 0) return [];

  const existing = await prisma.tag.findMany({
    where:  { OR: names.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
    select: { id: true, name: true },
  });
  const byLower = new Map(existing.map((t) => [t.name.toLowerCase(), t.id]));

  const missing = names.filter((n) => !byLower.has(n.toLowerCase()));
  if (missing.length > 0) {
    await prisma.tag.createMany({ data: missing.map((name) => ({ name })), skipDuplicates: true });
    const created = await prisma.tag.findMany({ where: { name: { in: missing } }, select: { id: true, name: true } });
    created.forEach((t) => byLower.set(t.name.toLowerCase(), t.id));
  }

  return names.map((n) => byLower.get(n.toLowerCase())).filter((id): id is number => id !== undefined);
};

// Chuyển sang PUBLISHED mà chưa có ngày đăng thì lấy thời điểm hiện tại, để
// bài không biến mất khỏi các báo cáo lọc theo ngày đăng.
const publishedAtFor = (
  status: string | undefined,
  publishedAt: string | null | undefined,
  current: Date | null = null
): Date | null | undefined => {
  if (publishedAt !== undefined) return toDate(publishedAt);
  if (status === 'PUBLISHED' && !current) return new Date();
  return undefined;
};

// ─── LIST ─────────────────────────────────────────────────────────────────────

export const list = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const q = validQuery<ListPostsQuery>(req);

  const and: Prisma.PostWhereInput[] = [];
  if (q.type)        and.push({ type: { in: q.type } });
  if (q.status)      and.push({ status: { in: q.status } });
  if (q.channel_id)  and.push({ OR: [{ channel_id: q.channel_id }, { channels: { some: { channel_id: q.channel_id } } }] });
  if (q.campaign_id) and.push({ campaign_id: q.campaign_id });
  if (q.owner_id)    and.push({ owner_id: q.owner_id });
  if (q.mine)        and.push({ OR: [{ owner_id: user.id }, { assignees: { some: { user_id: user.id } } }] });
  if (q.tag)         and.push({ tags: { some: { tag: { name: { equals: q.tag, mode: 'insensitive' } } } } });
  if (q.from)        and.push({ published_at: { gte: new Date(q.from) } });
  if (q.to)          and.push({ published_at: { lte: new Date(q.to) } });
  if (q.cal_from || q.cal_to) {
    const range: Prisma.DateTimeNullableFilter = {
      ...(q.cal_from ? { gte: new Date(q.cal_from) } : {}),
      ...(q.cal_to ? { lte: new Date(q.cal_to) } : {}),
    };
    and.push({ OR: [{ scheduled_at: range }, { published_at: range }, { review_due_at: range }] });
  }
  if (q.unscheduled) and.push({ scheduled_at: null, published_at: null });
  if (q.search) {
    and.push({
      OR: [
        { title:   { contains: q.search, mode: 'insensitive' } },
        { content: { contains: q.search, mode: 'insensitive' } },
      ],
    });
  }

  const where: Prisma.PostWhereInput = and.length ? { AND: and } : {};

  // Sắp theo lượt xem cần snapshot mới nhất của từng bài, thứ Prisma không
  // sắp được trực tiếp. Lấy thứ tự id bằng SQL trước rồi mới tải chi tiết.
  if (q.sort === 'views') {
    const total = await prisma.post.count({ where });
    const ids = await prisma.post.findMany({ where, select: { id: true } });
    const ordered = ids.length
      ? await prisma.$queryRaw<Array<{ id: number }>>`
          SELECT p.id
          FROM posts p
          LEFT JOIN LATERAL (
            SELECT views FROM post_metrics m
            WHERE m.post_id = p.id ORDER BY m.captured_at DESC LIMIT 1
          ) l ON TRUE
          WHERE p.id = ANY(${ids.map((i) => i.id)}::int[])
          ORDER BY l.views DESC NULLS LAST, p.id DESC
          OFFSET ${(q.page - 1) * q.limit} LIMIT ${q.limit}`
      : [];

    const posts = await prisma.post.findMany({ where: { id: { in: ordered.map((o) => o.id) } }, include: listInclude });
    const byId = new Map(posts.map((p) => [p.id, p]));
    const data = ordered.map((o) => byId.get(o.id)).filter((p): p is PostWithList => Boolean(p));

    return res.json(formatPaginated(data.map((p) => present(p, user)), total, q));
  }

  const orderBy: Prisma.PostOrderByWithRelationInput[] =
    q.sort === 'published' ? [{ published_at: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]
    : q.sort === 'scheduled' ? [{ scheduled_at: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }]
    : [{ created_at: 'desc' }];

  const [posts, total] = await prisma.$transaction([
    prisma.post.findMany({ where, include: listInclude, orderBy, skip: (q.page - 1) * q.limit, take: q.limit }),
    prisma.post.count({ where }),
  ]);

  res.json(formatPaginated(posts.map((p) => present(p, user)), total, q));
};

// ─── DETAIL ───────────────────────────────────────────────────────────────────

export const getById = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);

  const post = await prisma.post.findUnique({
    where: { id },
    include: {
      ...listInclude,
      documents: {
        include: { uploader: { select: USER_MINIMAL_SELECT } },
        orderBy: { created_at: 'desc' },
      },
      _count: { select: { exchanges: true, metrics: true } },
    },
  });
  if (!post) throw notFound('Không tìm thấy bài đăng.');

  // Lịch sử số liệu đầy đủ đi qua GET /posts/:id/metrics; ở đây chỉ cần bản mới nhất
  res.json({ ...present(post, user), documents: post.documents, _count: post._count });
};

const dedupeIds = (ids: number[]) => [...new Set(ids)];

const assertChannelsExist = async (channelIds: number[]) => {
  if (channelIds.length === 0) return;
  const found = await prisma.channel.findMany({
    where:  { id: { in: channelIds } },
    select: { id: true },
  });
  if (found.length !== channelIds.length) {
    throw notFound('Có kênh không tồn tại.');
  }
};

// ─── THÔNG BÁO QUANH VIỆC DUYỆT BÀI ──────────────────────────────────────────

type Actor = NonNullable<AuthRequest['user']>;

/** Gửi thông báo trong app (lưu DB rồi đẩy socket). Lỗi chỉ ghi log, không làm hỏng thao tác chính. */
const notifyAboutPost = async (
  userIds: number[],
  post: { id: number; title: string },
  actor: Actor,
  msg: { type: string; title: string; content: string }
) => {
  const ids = [...new Set(userIds)].filter((uid) => uid !== actor.id);
  if (ids.length === 0) return;
  try {
    const created = await prisma.notification.createManyAndReturn({
      data: ids.map((uid) => ({
        user_id:     uid,
        type:        msg.type,
        title:       msg.title,
        content:     msg.content,
        author_name: actor.name || null,
        ref_type:    'post',
        ref_id:      post.id,
        ref_title:   post.title,
        is_read:     false,
      })),
    });
    for (const n of created) sendRealtimeNotification(n.user_id, n);
  } catch (err) {
    console.error('Không gửi được thông báo bài đăng:', err);
  }
};

/** Người duyệt được bài: khớp isMediaManager (admin, leader, quyền media.manage). Ban lãnh đạo không duyệt. */
const approverIds = async (): Promise<number[]> => {
  const users = await prisma.user.findMany({
    where:  { approved: true, role: { not: 'viewer' } },
    select: { id: true, role: true, permissions: true },
  });
  return users.filter((u) => isManager(u) || hasPermission(u, 'media.manage')).map((u) => u.id);
};

/** Bài vừa chuyển sang Chờ duyệt: báo cho người duyệt. */
const notifySubmittedForReview = async (post: { id: number; title: string }, actor: Actor) =>
  notifyAboutPost(await approverIds(), post, actor, {
    type:    'review',
    title:   `${actor.name || 'Một đồng nghiệp'} gửi bài chờ duyệt`,
    content: `Bài "${post.title}" đang chờ duyệt.`,
  });

const assertStatusTransitionAllowed = (
  user: AuthRequest['user'] & {},
  nextStatus: string | undefined,
  currentStatus?: string
) => {
  if (!nextStatus) return;
  const canApprove = isMediaManager(user);
  if (canApprove) return;

  if (nextStatus === 'APPROVED') {
    throw new HttpError(403, 'Chỉ quản lý (admin, trưởng nhóm) hoặc người có quyền Quản lý Truyền thông mới được duyệt bài.');
  }
  if (nextStatus === 'SCHEDULED') {
    const allowedFrom = currentStatus === 'APPROVED' || currentStatus === 'SCHEDULED';
    if (!allowedFrom) {
      throw new HttpError(403, 'Bài đăng cần được duyệt (APPROVED) trước khi lên lịch.');
    }
  }
  if (nextStatus === 'PUBLISHED') {
    const allowedFrom = currentStatus === 'APPROVED' || currentStatus === 'SCHEDULED' || currentStatus === 'PUBLISHED';
    if (!allowedFrom) {
      throw new HttpError(403, 'Bài đăng cần được duyệt (APPROVED) trước khi đăng.');
    }
  }
};

// ─── CREATE ───────────────────────────────────────────────────────────────────

export const create = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const data = validBody<CreatePostInput>(req);

  assertStatusTransitionAllowed(user, data.status);
  await assertRefsExist(data);

  const channelIds = data.channel_ids !== undefined
    ? dedupeIds(data.channel_ids)
    : data.channel_id
      ? [data.channel_id]
      : [];
  await assertChannelsExist(channelIds);

  const primaryChannelId = data.channel_ids !== undefined
    ? (channelIds[0] ?? null)
    : (data.channel_id ?? null);

  const tagIds = await resolveTagIds(data.tags ?? []);

  const post = await prisma.post.create({
    data: {
      title:         data.title,
      type:          data.type,
      status:        data.status,
      content:       data.content,
      url:           data.url,
      thumbnail_url: data.thumbnail_url,
      channel_id:    primaryChannelId,
      campaign_id:   data.campaign_id,
      scheduled_at:  toDate(data.scheduled_at),
      published_at:  publishedAtFor(data.status, data.published_at) ?? null,
      review_due_at: toDate(data.review_due_at),
      note:          data.note,
      owner_id:      user.id,
      tags:          { create: tagIds.map((tag_id) => ({ tag_id })) },
      channels:      channelIds.length > 0 ? { create: channelIds.map((channel_id) => ({ channel_id })) } : undefined,
    },
    include: listInclude,
  });

  if (post.status === 'REVIEW') await notifySubmittedForReview(post, user);

  res.status(201).json(present(post, user));
};

// ─── UPDATE ───────────────────────────────────────────────────────────────────

export const update = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditPost(user, id);

  const data = validBody<UpdatePostInput>(req);
  await assertRefsExist(data);

  const current = await prisma.post.findUnique({
    where:  { id },
    select: {
      status: true,
      title: true,
      content: true,
      published_at: true,
      channels: { select: { channel_id: true } },
    },
  });
  if (!current) throw notFound('Không tìm thấy bài đăng.');

  assertStatusTransitionAllowed(user, data.status, current.status);

  let nextChannelIds: number[] | undefined;
  let primaryChannelId = data.channel_id;
  if (data.channel_ids !== undefined) {
    nextChannelIds = dedupeIds(data.channel_ids);
    await assertChannelsExist(nextChannelIds);
    primaryChannelId = nextChannelIds[0] ?? null;
  } else if (data.channel_id !== undefined) {
    nextChannelIds = data.channel_id ? [data.channel_id] : [];
  }

  // Q1: Người không có quyền duyệt sửa tiêu đề/nội dung/kênh của bài APPROVED/SCHEDULED → tự đưa về REVIEW
  let nextStatus = data.status;
  if (!isMediaManager(user) && (current.status === 'APPROVED' || current.status === 'SCHEDULED')) {
    const titleChanged = data.title !== undefined && data.title !== current.title;
    const contentChanged = data.content !== undefined && data.content !== current.content;
    const existingSet = new Set(current.channels.map((c) => c.channel_id));
    const channelsChanged =
      nextChannelIds !== undefined &&
      (nextChannelIds.length !== existingSet.size || nextChannelIds.some((cid) => !existingSet.has(cid)));
    const isEarlierStage =
      nextStatus === 'IDEA' || nextStatus === 'SCRIPTING' || nextStatus === 'PRODUCING' || nextStatus === 'REVIEW' || nextStatus === 'CANCELLED';
    if ((titleChanged || contentChanged || channelsChanged) && !isEarlierStage) {
      nextStatus = 'REVIEW';
    }
  }

  const payload: Prisma.PostUncheckedUpdateInput = {
    title:         data.title,
    type:          data.type,
    status:        nextStatus,
    content:       data.content,
    url:           data.url,
    thumbnail_url: data.thumbnail_url,
    channel_id:    primaryChannelId,
    campaign_id:   data.campaign_id,
    scheduled_at:  toDate(data.scheduled_at),
    published_at:  publishedAtFor(data.status, data.published_at, current.published_at ?? null),
    review_due_at: toDate(data.review_due_at),
    note:          data.note,
  };

  const post = await prisma.$transaction(async (tx) => {
    if (data.tags !== undefined) {
      const tagIds = await resolveTagIds(data.tags);
      await tx.postTag.deleteMany({ where: { post_id: id } });
      await tx.postTag.createMany({ data: tagIds.map((tag_id) => ({ post_id: id, tag_id })) });
    }
    if (nextChannelIds !== undefined) {
      const existingSet = new Set(current.channels.map((c) => c.channel_id));
      const nextSet = new Set(nextChannelIds);
      const toRemove = [...existingSet].filter((cid) => !nextSet.has(cid));
      const toAdd = nextChannelIds.filter((cid) => !existingSet.has(cid));
      if (toRemove.length > 0) {
        await tx.postChannel.deleteMany({ where: { post_id: id, channel_id: { in: toRemove } } });
      }
      if (toAdd.length > 0) {
        await tx.postChannel.createMany({
          data: toAdd.map((channel_id) => ({ post_id: id, channel_id })),
          skipDuplicates: true,
        });
      }
    }
    return tx.post.update({ where: { id }, data: payload, include: listInclude });
  });

  if (post.status === 'REVIEW' && current.status !== 'REVIEW') await notifySubmittedForReview(post, user);

  res.json(present(post, user));
};

// ─── DUYỆT / TRẢ LẠI BÀI ──────────────────────────────────────────────────────

export const review = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  if (!isMediaManager(user)) {
    throw new HttpError(403, 'Chỉ quản lý (admin, trưởng nhóm) hoặc người có quyền Quản lý Truyền thông mới được duyệt bài.');
  }
  const data = validBody<ReviewPostInput>(req);

  const post = await prisma.post.findUnique({
    where:  { id },
    select: { id: true, title: true, owner_id: true, assignees: { select: { user_id: true } } },
  });
  if (!post) throw notFound('Không tìm thấy bài đăng.');

  const approve = data.decision === 'approve';
  const note = approve
    ? `Đã duyệt bài.${data.comment ? ` Góp ý: ${data.comment}` : ''}`
    : `Trả lại để sửa: ${data.comment}`;

  const updated = await prisma.$transaction(async (tx) => {
    // Chỉ đổi khi bài vẫn đang Chờ duyệt: hai người bấm cùng lúc thì người sau nhận 409
    const changed = await tx.post.updateMany({
      where: { id, status: 'REVIEW' },
      data:  { status: approve ? 'APPROVED' : 'PRODUCING' },
    });
    if (changed.count === 0) throw new HttpError(409, 'Bài không còn ở trạng thái Chờ duyệt.');
    await tx.exchange.create({ data: { post_id: id, writer_id: user.id, content: note } });
    return tx.post.findUniqueOrThrow({ where: { id }, include: listInclude });
  });

  const recipients = [post.owner_id, ...post.assignees.map((a) => a.user_id)].filter((uid): uid is number => uid !== null);
  await notifyAboutPost(recipients, post, user, {
    type:    'review',
    title:   approve ? `${user.name || 'Quản lý'} đã duyệt bài` : `${user.name || 'Quản lý'} trả lại bài cần sửa`,
    content: approve ? `Bài "${post.title}" đã được duyệt.${data.comment ? ` Góp ý: ${data.comment}` : ''}` : `Bài "${post.title}": ${data.comment}`,
  });

  res.json(present(updated, user));
};

// ─── CẬP NHẬT LINK & NGÀY ĐĂNG TỪNG KÊNH ─────────────────────────────────────

export const updatePostChannel = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  const channelId = parseId(req.params.channelId);
  if (channelId === null) throw badRequest('ID kênh không hợp lệ.');

  await assertCanEditPost(user, id);
  const data = validBody<UpdatePostChannelInput>(req);

  const existing = await prisma.postChannel.findUnique({
    where: { post_id_channel_id: { post_id: id, channel_id: channelId } },
  });
  if (!existing) throw notFound('Bài đăng không gắn với kênh này.');

  const updatedChannel = await prisma.postChannel.update({
    where: { id: existing.id },
    data: {
      url:          data.url,
      published_at: toDate(data.published_at),
    },
    include: { channel: { select: { id: true, name: true, platform: true } } },
  });

  res.json(updatedChannel);
};

// ─── DELETE ───────────────────────────────────────────────────────────────────

const storagePathOf = (fileUrl: string): string | null => {
  const raw = fileUrl.split(`/${BUCKET}/`)[1]?.split('?')[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

export const remove = async (req: AuthRequest, res: Response) => {
  await deletePostById(req.user!, requireId(req.params.id));
  res.json({ message: 'Đã xoá bài đăng.' });
};

// POST /posts/bulk-delete — từng bài vẫn đi qua đúng kiểm tra quyền của xoá đơn.
export const bulkRemove = async (req: AuthRequest, res: Response) => {
  const { ids } = validBody<BulkIdsInput>(req);
  res.json(await runBulkDelete(ids, (id) => deletePostById(req.user!, id)));
};

const deletePostById = async (user: NonNullable<AuthRequest['user']>, id: number) => {
  await assertCanDeletePost(user, id);

  const documents = await prisma.postDocument.findMany({ where: { post_id: id }, select: { file_url: true } });
  await prisma.post.delete({ where: { id } });

  // Dọn tệp và thông báo sau khi bản ghi đã xoá: lỗi ở đây chỉ để lại rác,
  // không được làm hỏng thao tác xoá chính.
  const paths = documents.map((d) => storagePathOf(d.file_url)).filter((p): p is string => Boolean(p));
  if (paths.length > 0) {
    const { error } = await supabase.storage.from(BUCKET).remove(paths);
    if (error) console.warn('Không xoá được tệp của bài đăng trên Supabase:', error.message);
  }
  try {
    await prisma.notification.deleteMany({ where: { ref_type: 'post', ref_id: id } });
  } catch (err) {
    console.error('Không dọn được thông báo của bài đăng đã xoá:', err);
  }
};

// ─── NGƯỜI THỰC HIỆN ──────────────────────────────────────────────────────────

/**
 * Thay toàn bộ danh sách người thực hiện. Người mới được thêm vào nhận thông
 * báo "assignment"; người vẫn còn trong danh sách thì không bị báo lại.
 */
export const setAssignees = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  const post = await assertCanEditPost(user, id);

  const { assignees } = validBody<SetAssigneesInput>(req);

  // Một người chỉ xuất hiện một lần; trùng thì lấy vai trò cuối cùng
  const byUser = new Map(assignees.map((a) => [a.user_id, a.role]));
  const userIds = [...byUser.keys()];

  const validUsers = await prisma.user.findMany({
    where:  { id: { in: userIds }, approved: true },
    select: { id: true },
  });
  if (validUsers.length !== userIds.length) {
    throw badRequest('Có người thực hiện không tồn tại hoặc chưa được duyệt.');
  }

  const before = new Set(post.assignees.map((a) => a.user_id));

  await prisma.$transaction([
    prisma.postAssignee.deleteMany({ where: { post_id: id } }),
    prisma.postAssignee.createMany({
      data: userIds.map((user_id) => ({ post_id: id, user_id, role: byUser.get(user_id)! })),
    }),
  ]);

  const added = userIds.filter((uid) => !before.has(uid) && uid !== user.id);
  if (added.length > 0) {
    try {
      const created = await prisma.notification.createManyAndReturn({
        data: added.map((uid) => ({
          user_id:     uid,
          type:        'assignment',
          title:       `${user.name || 'Một đồng nghiệp'} giao bài cho bạn`,
          content:     `Bạn được giao thực hiện bài đăng "${post.title}".`,
          author_name: user.name || null,
          ref_type:    'post',
          ref_id:      id,
          ref_title:   post.title,
          is_read:     false,
        })),
      });
      for (const n of created) sendRealtimeNotification(n.user_id, n);
    } catch (err) {
      console.error('Không gửi được thông báo giao bài:', err);
    }
  }

  const updated = await prisma.post.findUniqueOrThrow({ where: { id }, include: listInclude });
  res.json(present(updated, user));
};

// ─── TAG ──────────────────────────────────────────────────────────────────────

export const listTags = async (_req: AuthRequest, res: Response) => {
  const tags = await prisma.tag.findMany({
    include: { _count: { select: { posts: true } } },
    orderBy: { name: 'asc' },
  });
  res.json(tags.map((t) => ({ id: t.id, name: t.name, post_count: t._count.posts })));
};

// ─── TỆP ĐÍNH KÈM ─────────────────────────────────────────────────────────────

export const uploadDocument = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditPost(user, id);

  const file = req.file;
  if (!file) throw badRequest('Không tìm thấy tệp để tải lên.');

  // Multer giải mã tên tệp theo latin1; đổi lại UTF-8 để giữ dấu tiếng Việt
  const decodedFileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const filePath = `posts/${id}/${Date.now()}_${cleanFileNameForStorage(decodedFileName)}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, file.buffer, { contentType: file.mimetype, cacheControl: '3600', upsert: false });

  if (uploadError) {
    console.error('Lỗi upload tệp bài đăng lên Supabase:', uploadError);
    throw new HttpError(502, 'Không thể tải tệp lên Cloud Storage.');
  }

  const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(filePath);

  let document;
  try {
    document = await prisma.postDocument.create({
      data:    { post_id: id, file_name: decodedFileName, file_url: publicUrl, uploaded_by: user.id },
      include: { uploader: { select: USER_MINIMAL_SELECT } },
    });
  } catch (dbErr) {
    await supabase.storage.from(BUCKET).remove([filePath]).catch((cleanErr) => {
      console.warn('Không dọn được tệp tạm trên Supabase:', cleanErr);
    });
    throw dbErr;
  }

  res.status(201).json(document);
};

export const deleteDocument = async (req: AuthRequest, res: Response) => {
  const docId = parseId(req.params.documentId);
  if (docId === null) throw badRequest('ID tệp không hợp lệ.');

  const document = await prisma.postDocument.findUnique({ where: { id: docId } });
  if (!document) throw notFound('Không tìm thấy tệp đính kèm.');

  // Quyền xoá bám theo bài đăng, không theo người đã tải lên
  await assertCanEditPost(req.user!, document.post_id);

  // Xóa bản ghi DB trước để tránh mất file vĩnh viễn nếu DB rollback/lỗi
  await prisma.postDocument.delete({ where: { id: docId } });

  const path = storagePathOf(document.file_url);
  if (path) {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (error) console.warn('Không xoá được tệp trên Supabase:', error.message);
  }
  res.json({ message: 'Đã xoá tệp đính kèm.' });
};
