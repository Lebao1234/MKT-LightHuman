import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, HttpError, notFound } from '../helpers/http';
import { canEditPostRecord, isMediaManager } from '../helpers/permissions';
import { USER_MINIMAL_SELECT } from '../helpers/userSelect';
import type {
  ChannelDocumentListQuery,
  SaveChannelDocumentInput,
  SyncChannelDocumentInput,
} from '../schemas/channelDocument';

/* ==========================================================================
   SỔ BÀI ĐĂNG
   --------------------------------------------------------------------------
   Mỗi kênh có một văn bản cho mỗi tháng (soạn bằng Tiptap ở frontend). Văn
   bản là nơi đội ghi nhanh "Ngày đăng / Nội dung / Link" của từng bài; lệnh
   đồng bộ biến các bài đó thành bản ghi posts, khớp theo LINK để chạy lại
   nhiều lần không sinh bài trùng. Đồng bộ một chiều: văn bản → posts.
   ========================================================================== */

const parsePeriod = (req: AuthRequest) => {
  const channelId = parseId(req.params.id);
  const year = Number(req.params.year);
  const month = Number(req.params.month);
  if (channelId === null) throw badRequest('ID kênh không hợp lệ.');
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw badRequest('Tháng không hợp lệ.');
  }
  return { channelId, year, month };
};

const assertChannel = async (channelId: number) => {
  const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { id: true } });
  if (!channel) throw notFound('Không tìm thấy kênh.');
};

const documentSelect = {
  channel_id: true,
  year:       true,
  month:      true,
  post_count: true,
  version:    true,
  updated_at: true,
  updated_by: { select: USER_MINIMAL_SELECT },
} as const;

// GET /channel-documents?year&month — thông tin tóm tắt (không kèm nội dung)
// của mọi kênh trong tháng, để hiện số bài trên các tab kênh.
export const list = async (req: AuthRequest, res: Response) => {
  const { year, month } = validQuery<ChannelDocumentListQuery>(req);
  const rows = await prisma.channelDocument.findMany({ where: { year, month }, select: documentSelect });
  res.json(rows);
};

// GET /channels/:id/documents/:year/:month — văn bản chưa có thì trả content null, version 0.
export const get = async (req: AuthRequest, res: Response) => {
  const { channelId, year, month } = parsePeriod(req);
  await assertChannel(channelId);
  const doc = await prisma.channelDocument.findUnique({
    where:  { channel_id_year_month: { channel_id: channelId, year, month } },
    select: { ...documentSelect, content: true },
  });
  res.json(doc ?? { channel_id: channelId, year, month, post_count: 0, version: 0, updated_at: null, updated_by: null, content: null });
};

const conflict = () =>
  new HttpError(409, 'Văn bản vừa được người khác sửa. Hãy tải lại để xem bản mới nhất rồi sửa tiếp.');

// PUT /channels/:id/documents/:year/:month — lưu có kiểm tra phiên bản: chỉ ghi
// khi `base_version` còn là bản mới nhất, nếu không trả 409.
export const save = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { channelId, year, month } = parsePeriod(req);
  const { content, post_count, base_version } = validBody<SaveChannelDocumentInput>(req);
  await assertChannel(channelId);

  const key = { channel_id: channelId, year, month };
  const json = content as Prisma.InputJsonValue;

  if (base_version === 0) {
    try {
      const doc = await prisma.channelDocument.create({
        data:   { ...key, content: json, post_count, updated_by_id: user.id },
        select: documentSelect,
      });
      return res.json(doc);
    } catch (err) {
      // Người khác vừa tạo văn bản của đúng kênh × tháng này.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict();
      throw err;
    }
  }

  const { count } = await prisma.channelDocument.updateMany({
    where: { ...key, version: base_version },
    data:  { content: json, post_count, updated_by_id: user.id, version: { increment: 1 } },
  });
  if (count === 0) throw conflict();

  const doc = await prisma.channelDocument.findUnique({
    where:  { channel_id_year_month: key },
    select: documentSelect,
  });
  res.json(doc);
};

// ─── ĐỒNG BỘ SANG BÀI ĐĂNG ────────────────────────────────────────────────────

/** Chuẩn hoá link để so khớp: bỏ giao thức, www/m., dấu / cuối. */
const normUrl = (raw: string): string => {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase().replace(/^(www|m|web|mobile)\./, '');
    return `${host}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, '');
  }
};

/** Tiêu đề bài mới: dòng đầu của nội dung, cắt ở " - " nếu phần trước đủ dài. */
const deriveTitle = (content: string): string => {
  const first = content.split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  let title = first;
  const dash = title.search(/\s[-–—]\s/);
  if (dash >= 12) title = title.slice(0, dash);
  if (title.length > 160) title = `${title.slice(0, 157).trimEnd()}…`;
  return title || 'Bài đăng chưa có nội dung';
};

type SyncStatus = 'create' | 'update' | 'same' | 'forbidden' | 'duplicate';

// POST /channels/:id/documents/:year/:month/sync — `dry_run` chỉ trả về bài nào
// sẽ được tạo / cập nhật / giữ nguyên để giao diện tô màu, không ghi gì.
export const sync = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { channelId } = parsePeriod(req);
  const { items, dry_run } = validBody<SyncChannelDocumentInput>(req);
  await assertChannel(channelId);

  const canPublish = isMediaManager(user);

  const existing = await prisma.post.findMany({
    where: { OR: [{ channel_id: channelId }, { channels: { some: { channel_id: channelId } } }] },
    select: {
      id: true, content: true, url: true, type: true, status: true, published_at: true, owner_id: true,
      assignees: { select: { user_id: true } },
      channels:  { where: { channel_id: channelId }, select: { url: true, published_at: true } },
    },
  });
  type Existing = (typeof existing)[number];

  const byUrl = new Map<string, Existing>();
  for (const post of existing) {
    for (const url of [post.url, post.channels[0]?.url]) {
      if (url) byUrl.set(normUrl(url), post);
    }
  }

  const seen = new Set<string>();
  const plan = items.map((item) => {
    const norm = normUrl(item.url);
    const publishedAt = item.published_at ? new Date(item.published_at) : null;
    if (seen.has(norm)) return { item, status: 'duplicate' as SyncStatus, post: null, publishedAt };
    seen.add(norm);

    const post = byUrl.get(norm) ?? null;
    if (!post) return { item, status: 'create' as SyncStatus, post, publishedAt };

    const link = post.channels[0];
    const changed =
      (post.content ?? '') !== item.content ||
      (publishedAt !== null && post.published_at?.getTime() !== publishedAt.getTime()) ||
      (item.type !== undefined && item.type !== post.type) ||
      !post.url ||
      !link || !link.url || normUrl(link.url) !== norm ||
      (publishedAt !== null && link.published_at?.getTime() !== publishedAt.getTime()) ||
      (canPublish && !['PUBLISHED', 'ARCHIVED'].includes(post.status));
    if (!changed) return { item, status: 'same' as SyncStatus, post, publishedAt };
    if (!canEditPostRecord(user, post)) return { item, status: 'forbidden' as SyncStatus, post, publishedAt };
    return { item, status: 'update' as SyncStatus, post, publishedAt };
  });

  const ids = new Map<string, number>();
  for (const p of plan) if (p.post) ids.set(p.item.key, p.post.id);

  if (!dry_run) {
    await prisma.$transaction(async (tx) => {
      for (const { item, status, post, publishedAt } of plan) {
        if (status === 'create') {
          const created = await tx.post.create({
            data: {
              title:        deriveTitle(item.content),
              type:         item.type ?? 'ARTICLE',
              // Người thường không được tự đánh dấu "Đã đăng" (cần duyệt) —
              // bài của họ vào "Chờ duyệt" để quản lý xác nhận.
              status:       canPublish ? 'PUBLISHED' : 'REVIEW',
              content:      item.content,
              url:          item.url,
              channel_id:   channelId,
              owner_id:     user.id,
              published_at: publishedAt,
              channels:     { create: [{ channel_id: channelId, url: item.url, published_at: publishedAt }] },
            },
            select: { id: true },
          });
          ids.set(item.key, created.id);
        } else if (status === 'update' && post) {
          await tx.post.update({
            where: { id: post.id },
            data: {
              content:      item.content,
              url:          post.url ?? item.url,
              type:         item.type,
              published_at: publishedAt ?? undefined,
              status:       canPublish && !['PUBLISHED', 'ARCHIVED'].includes(post.status) ? 'PUBLISHED' : undefined,
            },
          });
          await tx.postChannel.upsert({
            where:  { post_id_channel_id: { post_id: post.id, channel_id: channelId } },
            create: { post_id: post.id, channel_id: channelId, url: item.url, published_at: publishedAt },
            update: { url: item.url, published_at: publishedAt ?? undefined },
          });
        }
      }
    }, { timeout: 30_000 });
  }

  const count = (s: SyncStatus) => plan.filter((p) => p.status === s).length;
  res.json({
    dry_run,
    created:   dry_run ? 0 : count('create'),
    updated:   dry_run ? 0 : count('update'),
    results:   plan.map((p) => ({ key: p.item.key, status: p.status, post_id: ids.get(p.item.key) ?? null })),
  });
};
