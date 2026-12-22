import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { vnMidnight, vnParts, vnToday } from '../helpers/vnTime';
import { hasPermission, isViewer } from '../helpers/permissions';
import { getUserStatus } from '../helpers/userStatusCache';
import { sendRealtimeNotification } from '../sockets/socketManager';
import type { CreateTaskInput, UpdateTaskInput, ListTasksQuery } from '../schemas/task';
import type { BulkIdsInput } from '../schemas/common';
import { forbidden, HttpError, notFound } from '../helpers/http';
import { runBulkDelete } from '../helpers/bulk';
import { OPEN_TASK_STATUSES, overdueAt, taskDeadline } from '../helpers/taskDeadline';
import { emailUsers, formatVnDateTime, type EmailRow } from '../helpers/mailer';
import { REPEAT_NEEDS_DATE, TASK_TYPE_LABEL } from '../schemas/task';
import { nextOccurrence } from '../helpers/taskRepeat';

/* ==========================================================================
   CÔNG VIỆC — QUYỀN
   --------------------------------------------------------------------------
   Mỗi việc có người tạo (owner), người thực hiện (assignee, null = người tạo
   tự làm), và người phối hợp (collaborators).
     Xem       : owner, assignee, người phối hợp, quản lý (admin, leader, tasks.team)
     Sửa       : owner, assignee, quản lý
     Đổi người thực hiện, xoá : owner, quản lý
   "Việc của tôi" = việc giao cho tôi + việc tôi tạo mà không giao cho ai.
   ========================================================================== */

type Actor = { id: number; role: string; permissions?: string[]; name?: string };
type TaskRow = { owner_id: number; assignee_id: number | null; collaborators?: Array<{ user_id: number }> };

const isTaskManager = (u: Actor) => hasPermission(u, 'tasks.team');
const canView   = (u: Actor, t: TaskRow) =>
  isTaskManager(u) || t.owner_id === u.id || t.assignee_id === u.id || (t.collaborators?.some((c) => c.user_id === u.id) ?? false);
// Ban lãnh đạo xem được việc cả team (tasks.team) nhưng không sửa/xoá gì
const canEdit   = (u: Actor, t: TaskRow) => !isViewer(u) && (isTaskManager(u) || t.owner_id === u.id || t.assignee_id === u.id);
const canManage = (u: Actor, t: TaskRow) => !isViewer(u) && (isTaskManager(u) || t.owner_id === u.id);

/** Việc tôi phải làm */
const mineFilter = (userId: number): Prisma.TaskWhereInput => ({
  OR: [{ assignee_id: userId }, { owner_id: userId, assignee_id: null }],
});

/** Mọi việc tôi được phép nhìn thấy (không phải quản lý) */
const accessFilter = (userId: number): Prisma.TaskWhereInput => ({
  OR: [{ owner_id: userId }, { assignee_id: userId }, { collaborators: { some: { user_id: userId } } }],
});

const viewFilter = (user: Actor, view: ListTasksQuery['view']): Prisma.TaskWhereInput => {
  switch (view) {
    case 'assigned_by_me':
      return { owner_id: user.id, assignee_id: { not: null }, NOT: { assignee_id: user.id } };
    case 'team':
      // Nhân viên xin view=team thì chỉ nhận lại phần mình được thấy
      return isTaskManager(user) ? {} : accessFilter(user.id);
    default:
      return mineFilter(user.id);
  }
};

const personSelect = { select: { id: true, name: true, avatar_url: true } } as const;

const taskInclude = {
  post:          { select: { id: true, title: true, type: true, status: true } },
  campaign:      { select: { id: true, name: true, status: true } },
  owner:         personSelect,
  assignee:      personSelect,
  collaborators: { select: { user_id: true, user: personSelect } },
};

/** Gắn cờ quyền để giao diện ẩn / hiện nút cho đúng. */
const present = <T extends TaskRow>(task: T, user: Actor) => ({
  ...task,
  can_edit:     canEdit(user, task),
  can_delete:   canManage(user, task),
  can_reassign: canManage(user, task),
});

// Bài đăng và chiến dịch là dữ liệu chung, mọi user đã duyệt đều xem được, nên
// gắn việc vào chúng chỉ cần kiểm tra đối tượng có tồn tại.
const findMissingTarget = async (data: {
  post_id?: number | null;
  campaign_id?: number | null;
}): Promise<string | null> => {
  if (data.post_id) {
    const post = await prisma.post.findUnique({ where: { id: data.post_id }, select: { id: true } });
    if (!post) return 'Không tìm thấy bài đăng.';
  }
  if (data.campaign_id) {
    const campaign = await prisma.campaign.findUnique({ where: { id: data.campaign_id }, select: { id: true } });
    if (!campaign) return 'Không tìm thấy chiến dịch.';
  }
  return null;
};

/** Người thực hiện phải tồn tại và đã được duyệt (admin luôn hợp lệ). */
const invalidAssignee = async (assigneeId: number | null | undefined): Promise<string | null> => {
  if (!assigneeId) return null;
  const status = await getUserStatus(assigneeId);
  if (!status || (status.role !== 'admin' && !status.approved)) {
    return 'Người thực hiện không tồn tại hoặc chưa được duyệt.';
  }
  return null;
};

/** Thông tin việc đủ để dựng email (bản ghi trả về từ create/update có sẵn hết). */
type TaskForMail = {
  id: number;
  title: string;
  description?: string | null;
  type: string;
  priority?: string;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
  all_day: boolean;
  location?: string | null;
  assignee_id: number | null;
  campaign?: { name: string } | null;
  post?: { title: string } | null;
};

const PRIORITY_LABEL: Record<string, string> = { LOW: 'Thấp', NORMAL: 'Bình thường', HIGH: 'Cao' };

const taskMailRows = (task: TaskForMail, actorName?: string): EmailRow[] => {
  const rows: EmailRow[] = [];
  rows.push({ label: 'Loại', value: TASK_TYPE_LABEL[task.type as keyof typeof TASK_TYPE_LABEL] ?? 'Công việc' });
  const due = task.due_at ?? task.end_at;
  if (task.start_at) rows.push({ label: 'Bắt đầu', value: formatVnDateTime(task.start_at, task.all_day) });
  if (due) rows.push({ label: 'Hạn', value: formatVnDateTime(due, task.all_day) });
  else if (!task.start_at) rows.push({ label: 'Hạn', value: 'Chưa đặt' });
  if (task.priority && task.priority !== 'NORMAL') rows.push({ label: 'Ưu tiên', value: PRIORITY_LABEL[task.priority] ?? task.priority, danger: task.priority === 'HIGH' });
  if (task.location) rows.push({ label: 'Địa điểm', value: task.location });
  if (task.campaign) rows.push({ label: 'Chiến dịch', value: task.campaign.name });
  else if (task.post) rows.push({ label: 'Bài đăng', value: task.post.title });
  if (actorName) rows.push({ label: 'Người giao', value: actorName });
  if (task.description) rows.push({ label: 'Mô tả', value: task.description.length > 300 ? `${task.description.slice(0, 300)}…` : task.description });
  return rows;
};

/** Báo cho người được giao (chuông + email) — lỗi thông báo không làm hỏng thao tác chính. */
const notifyAssignee = async (actor: Actor, task: TaskForMail) => {
  if (!task.assignee_id || task.assignee_id === actor.id) return;
  const actorName = actor.name || 'Một đồng nghiệp';
  // Email chạy nền, không chặn phản hồi
  void emailUsers([task.assignee_id], 'task_assigned', () => ({
    subject: `[LightHuman] ${actorName} giao việc cho bạn: ${task.title}`,
    template: {
      tag: 'Giao việc',
      heading: 'Bạn được giao một công việc mới',
      highlight: task.title,
      intro: `${actorName} vừa giao cho bạn công việc dưới đây.`,
      rows: taskMailRows(task, actorName),
      cta: { label: 'Mở công việc', path: '/tasks/my-tasks' },
    },
  }));
  try {
    const n = await prisma.notification.create({
      data: {
        user_id:     task.assignee_id,
        type:        'assignment',
        title:       `${actor.name || 'Một đồng nghiệp'} giao việc cho bạn`,
        content:     `Bạn được giao công việc "${task.title}".`,
        author_name: actor.name || null,
        ref_type:    'task',
        ref_id:      task.id,
        ref_title:   task.title,
        is_read:     false,
      },
    });
    sendRealtimeNotification(task.assignee_id, n);
  } catch (err) {
    console.error('Không gửi được thông báo giao việc:', err);
  }
};

const notifyCollaborators = async (
  actor: Actor,
  task: TaskForMail,
  userIds: number[]
) => {
  const targets = userIds.filter((uid) => uid !== actor.id);
  if (targets.length === 0) return;
  const actorName = actor.name || 'Một đồng nghiệp';
  void emailUsers(targets, 'task_assigned', () => ({
    subject: `[LightHuman] ${actorName} thêm bạn phối hợp: ${task.title}`,
    template: {
      tag: 'Phối hợp',
      heading: 'Bạn được thêm làm người phối hợp',
      highlight: task.title,
      intro: `${actorName} vừa thêm bạn phối hợp cho công việc dưới đây.`,
      rows: taskMailRows(task, actorName),
      cta: { label: 'Mở công việc', path: '/tasks/my-tasks' },
    },
  }));
  try {
    const created = await prisma.notification.createManyAndReturn({
      data: targets.map((uid) => ({
        user_id:     uid,
        type:        'assignment',
        title:       `${actor.name || 'Một đồng nghiệp'} thêm bạn phối hợp`,
        content:     `Bạn được thêm làm người phối hợp cho công việc "${task.title}".`,
        author_name: actor.name || null,
        ref_type:    'task',
        ref_id:      task.id,
        ref_title:   task.title,
        is_read:     false,
      })),
    });
    for (const n of created) sendRealtimeNotification(n.user_id, n);
  } catch (err) {
    console.error('Không gửi được thông báo người phối hợp:', err);
  }
};

const invalidCollaborators = async (ids: number[] | undefined): Promise<string | null> => {
  if (!ids || ids.length === 0) return null;
  const unique = [...new Set(ids)];
  const users = await prisma.user.findMany({
    where:  { id: { in: unique }, approved: true },
    select: { id: true },
  });
  if (users.length !== unique.length) {
    return 'Có người phối hợp không tồn tại hoặc chưa được duyệt.';
  }
  return null;
};

const OPEN_STATUSES = OPEN_TASK_STATUSES;

// Việc có thể gắn giờ (start_at) hoặc chỉ có hạn chót (due_at). Khi lọc theo
// khoảng thời gian phải xét cả hai, nếu không việc chỉ có hạn chót sẽ biến mất
// khỏi lịch. Quy tắc "trễ hạn" (overdueAt) nằm ở helpers/taskDeadline.ts, dùng
// chung với job email quá hạn.

const withinRange = (from: Date, to: Date): Prisma.TaskWhereInput => ({
  OR: [
    { start_at: { gte: from, lte: to } },
    { due_at:   { gte: from, lte: to } },
    // Việc kéo dài vắt qua khoảng đang xem
    { AND: [{ start_at: { lte: from } }, { end_at: { gte: from } }] },
  ],
});

const buildScopeFilter = (scope: ListTasksQuery['scope']): Prisma.TaskWhereInput => {
  const now = new Date();

  switch (scope) {
    case 'today': {
      // Theo giờ VN, không theo giờ máy chủ (Render chạy UTC)
      const { start, end } = vnToday(now);
      return { AND: [{ status: { in: OPEN_STATUSES } }, withinRange(start, new Date(end.getTime() - 1))] };
    }
    case 'upcoming': {
      const to = new Date(now);
      to.setDate(to.getDate() + 7);
      return {
        status: { in: OPEN_STATUSES },
        OR: [
          { start_at: { gte: now, lte: to } },
          { due_at:   { gte: now, lte: to } },
          { AND: [{ start_at: { lte: now } }, { end_at: { gte: now } }] },
          // Việc chưa xếp lịch cụ thể
          { AND: [{ start_at: null }, { due_at: null }] },
        ],
      };
    }
    case 'next_month': {
      const { y, m } = vnParts(now);
      const from = vnMidnight(y, m + 1, 1);
      const to = new Date(vnMidnight(y, m + 2, 1).getTime() - 1);
      return { AND: [{ status: { in: OPEN_STATUSES } }, withinRange(from, to)] };
    }
    case 'overdue':
      return {
        status: { in: OPEN_STATUSES },
        ...overdueAt(now),
      };
    default:
      return {};
  }
};

// ─── LIST ────────────────────────────────────────────────────────────────────

export const GetAll = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const { page, limit, status, type, post_id, campaign_id, from, to, scope, view, assignee_id } =
    validQuery<ListTasksQuery>(req);

  try {
    const rangeFilter =
      from && to && !Number.isNaN(Date.parse(from)) && !Number.isNaN(Date.parse(to))
        ? withinRange(new Date(from), new Date(to))
        : {};

    // Gộp bằng AND: các bộ lọc đều có thể mang `OR` riêng. Bản cũ trải chúng
    // vào cùng một object nên `OR` sau đè `OR` trước — lọc "7 ngày tới" trên
    // lịch tháng âm thầm mất điều kiện khoảng ngày.
    const where: Prisma.TaskWhereInput = {
      AND: [
        viewFilter(user, view),
        status ? { status } : {},
        type ? { type } : {},
        post_id ? { post_id } : {},
        campaign_id ? { campaign_id } : {},
        // Việc của một người = giao cho họ + việc họ tự tạo mà không giao ai
        assignee_id && view === 'team' ? mineFilter(assignee_id) : {},
        buildScopeFilter(scope),
        rangeFilter,
      ],
    };

    const [tasks, total] = await prisma.$transaction([
      prisma.task.findMany({
        where,
        include: taskInclude,
        // Việc có giờ lên trước, rồi tới việc chỉ có hạn chót, cuối cùng là
        // việc chưa đặt thời gian nào
        orderBy: [
          { start_at: { sort: 'asc', nulls: 'last' } },
          { due_at:   { sort: 'asc', nulls: 'last' } },
          { created_at: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.task.count({ where }),
    ]);

    return res.json({
      data: tasks.map((t) => present(t, user)),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    console.error('Lỗi lấy danh sách công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi lấy danh sách công việc.' });
  }
};

// ─── CREATE ──────────────────────────────────────────────────────────────────

export const Create = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const data = validBody<CreateTaskInput>(req);

  try {
    const missing =
      (await findMissingTarget(data)) ??
      (await invalidAssignee(data.assignee_id)) ??
      (await invalidCollaborators(data.collaborator_ids));
    if (missing) return res.status(404).json({ error: missing });

    const collaboratorIds = [...new Set(data.collaborator_ids ?? [])];
    const assigneeId = data.assignee_id && data.assignee_id !== user.id ? data.assignee_id : null;

    const task = await prisma.task.create({
      data: {
        title:       data.title,
        description: data.description,
        type:        data.type,
        status:      data.status,
        priority:    data.priority,
        start_at:    data.start_at ? new Date(data.start_at) : null,
        end_at:      data.end_at ? new Date(data.end_at) : null,
        due_at:      data.due_at ? new Date(data.due_at) : null,
        all_day:     data.all_day ?? false,
        location:    data.location,
        note:        data.note,
        remind_before_minutes: data.remind_before_minutes,
        repeat_rule:  data.repeat_rule ?? null,
        repeat_until: data.repeat_until ? new Date(data.repeat_until) : null,
        post_id:     data.post_id,
        campaign_id: data.campaign_id,
        owner_id:    user.id,
        // Giao cho chính mình = không giao
        assignee_id: assigneeId,
        collaborators: collaboratorIds.length > 0
          ? { create: collaboratorIds.map((user_id) => ({ user_id })) }
          : undefined,
      },
      include: taskInclude,
    });

    await notifyAssignee(user, task);
    await notifyCollaborators(user, task, collaboratorIds.filter((uid) => uid !== assigneeId));
    return res.status(201).json(present(task, user));
  } catch (err) {
    console.error('Lỗi tạo công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi tạo công việc.' });
  }
};

// ─── UPDATE ──────────────────────────────────────────────────────────────────

export const Update = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'ID công việc không hợp lệ.' });

  const data = validBody<UpdateTaskInput>(req);
  const sent = (key: keyof UpdateTaskInput) => key in data;

  try {
    const existing = await prisma.task.findUnique({
      where:   { id },
      include: { collaborators: { select: { user_id: true } } },
    });
    // Không lộ sự tồn tại của việc mình không được xem
    if (!existing || !canView(user, existing)) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    if (!canEdit(user, existing)) {
      return res.status(403).json({ error: 'Bạn không có quyền sửa công việc này.' });
    }

    const newAssignee = sent('assignee_id')
      ? (data.assignee_id && data.assignee_id !== existing.owner_id ? data.assignee_id : null)
      : undefined;
    const reassigning = newAssignee !== undefined && newAssignee !== existing.assignee_id;
    if (reassigning && !canManage(user, existing)) {
      return res.status(403).json({ error: 'Chỉ người giao việc hoặc quản lý được đổi người thực hiện.' });
    }

    const missing =
      (await findMissingTarget(data)) ??
      (reassigning ? await invalidAssignee(newAssignee) : null) ??
      (sent('collaborator_ids') ? await invalidCollaborators(data.collaborator_ids) : null);
    if (missing) return res.status(404).json({ error: missing });

    const payload: Prisma.TaskUpdateInput = {};

    if (sent('title'))       payload.title       = data.title;
    if (sent('description')) payload.description = data.description;
    if (sent('type'))        payload.type        = data.type;
    if (sent('priority'))    payload.priority    = data.priority;
    if (sent('location'))    payload.location    = data.location;
    if (sent('note'))        payload.note        = data.note;
    if (sent('all_day'))     payload.all_day     = data.all_day;
    if (sent('due_at'))      payload.due_at      = data.due_at ? new Date(data.due_at) : null;
    if (sent('end_at'))      payload.end_at      = data.end_at ? new Date(data.end_at) : null;
    if (sent('remind_before_minutes')) payload.remind_before_minutes = data.remind_before_minutes;
    if (sent('repeat_rule'))  payload.repeat_rule  = data.repeat_rule ?? null;
    if (sent('repeat_until')) payload.repeat_until = data.repeat_until ? new Date(data.repeat_until) : null;

    // Việc lặp phải còn mốc để dời sau khi gộp bản sửa với bản ghi cũ
    const finalRule = sent('repeat_rule') ? data.repeat_rule ?? null : existing.repeat_rule;
    const finalStart = sent('start_at') ? data.start_at : existing.start_at;
    const finalDue = sent('due_at') ? data.due_at : existing.due_at;
    if (finalRule && !finalStart && !finalDue) return res.status(400).json({ error: REPEAT_NEEDS_DATE });

    // Dời lịch thì phải cho phép nhắc lại, nếu không lần nhắc cũ đã khoá luôn
    if (sent('start_at')) {
      payload.start_at    = data.start_at ? new Date(data.start_at) : null;
      payload.reminded_at = null;
    }

    if (sent('status')) {
      payload.status = data.status;
      payload.completed_at = data.status === 'DONE' ? new Date() : null;
    }

    // Báo quá hạn lại từ đầu khi hạn THẬT SỰ đổi hoặc việc được mở lại. Form sửa
    // gửi đủ mọi trường mỗi lần lưu, nên phải so giá trị chứ không xét "có gửi".
    const pick = <K extends 'due_at' | 'end_at' | 'start_at'>(k: K): Date | null =>
      sent(k) ? (data[k] ? new Date(data[k] as string) : null) : existing[k];
    const oldDeadline = taskDeadline(existing)?.getTime() ?? null;
    const newDeadline = taskDeadline({
      due_at: pick('due_at'),
      end_at: pick('end_at'),
      start_at: pick('start_at'),
      all_day: sent('all_day') ? Boolean(data.all_day) : existing.all_day,
    })?.getTime() ?? null;
    const reopened = sent('status') && data.status !== undefined
      && OPEN_TASK_STATUSES.includes(data.status) && !OPEN_TASK_STATUSES.includes(existing.status);
    if (existing.overdue_notified_at && (oldDeadline !== newDeadline || reopened)) {
      payload.overdue_notified_at = null;
    }

    if (sent('post_id')) {
      payload.post = data.post_id ? { connect: { id: data.post_id } } : { disconnect: true };
    }

    if (sent('campaign_id')) {
      payload.campaign = data.campaign_id ? { connect: { id: data.campaign_id } } : { disconnect: true };
    }

    if (reassigning) {
      payload.assignee = newAssignee ? { connect: { id: newAssignee } } : { disconnect: true };
      // Người mới cũng cần được nhắc
      payload.reminded_at = null;
    }

    const beforeCollaborators = new Set(existing.collaborators.map((c) => c.user_id));
    const nextCollaborators = sent('collaborator_ids') ? [...new Set(data.collaborator_ids ?? [])] : undefined;

    const task = await prisma.$transaction(async (tx) => {
      if (nextCollaborators !== undefined) {
        await tx.taskCollaborator.deleteMany({ where: { task_id: id } });
        if (nextCollaborators.length > 0) {
          await tx.taskCollaborator.createMany({
            data: nextCollaborators.map((user_id) => ({ task_id: id, user_id })),
          });
        }
      }
      return tx.task.update({ where: { id }, data: payload, include: taskInclude });
    });

    if (reassigning) await notifyAssignee(user, task);
    if (nextCollaborators !== undefined) {
      const addedCollaborators = nextCollaborators.filter(
        (uid) => !beforeCollaborators.has(uid) && uid !== task.assignee_id
      );
      await notifyCollaborators(user, task, addedCollaborators);
    }

    const justDone = sent('status') && data.status === 'DONE' && existing.status !== 'DONE';
    const next = justDone ? await spawnNextOccurrence(task) : null;

    return res.json({ ...present(task, user), next_occurrence: next });
  } catch (err) {
    console.error('Lỗi cập nhật công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi cập nhật công việc.' });
  }
};

// ─── VIỆC LẶP LẠI ────────────────────────────────────────────────────────────

type SpawnSource = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

/**
 * Việc lặp vừa được đánh Xong: tạo lần kế tiếp (cùng nội dung, người làm, người
 * phối hợp; ngày dời theo chu kỳ). repeat_parent_id là UNIQUE nên đánh Xong –
 * mở lại – đánh Xong lần nữa, hay hai request cùng lúc, vẫn chỉ ra MỘT lần kế
 * tiếp: lần tạo thứ hai vấp P2002 và được bỏ qua. Lỗi ở đây không làm hỏng việc
 * cập nhật chính (việc đã Xong vẫn Xong), chỉ ghi log.
 */
const spawnNextOccurrence = async (task: SpawnSource): Promise<{ id: number; start_at: Date | null; due_at: Date | null } | null> => {
  const dates = nextOccurrence(task);
  if (!dates) return null;
  try {
    const created = await prisma.task.create({
      data: {
        title:       task.title,
        description: task.description,
        type:        task.type,
        priority:    task.priority,
        status:      'TODO',
        all_day:     task.all_day,
        location:    task.location,
        remind_before_minutes: task.remind_before_minutes,
        ...dates,
        repeat_rule:      task.repeat_rule,
        repeat_until:     task.repeat_until,
        repeat_parent_id: task.id,
        post_id:     task.post_id,
        campaign_id: task.campaign_id,
        owner_id:    task.owner_id,
        assignee_id: task.assignee_id,
        collaborators: task.collaborators.length > 0
          ? { create: task.collaborators.map((c) => ({ user_id: c.user_id })) }
          : undefined,
      },
      select: { id: true, start_at: true, due_at: true },
    });
    return created;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      // Lần kế tiếp đã có từ trước (đánh Xong lại) — trả về chính nó cho giao diện
      return prisma.task.findUnique({ where: { repeat_parent_id: task.id }, select: { id: true, start_at: true, due_at: true } });
    }
    console.error('Không tạo được lần lặp kế tiếp của công việc', task.id, err);
    return null;
  }
};

// ─── DELETE ──────────────────────────────────────────────────────────────────

export const Delete = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'ID công việc không hợp lệ.' });

  try {
    await deleteTaskById(user, id);
    return res.json({ message: 'Đã xoá công việc.' });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error('Lỗi xoá công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi xoá công việc.' });
  }
};

// POST /tasks/bulk-delete — từng việc vẫn đi qua đúng kiểm tra quyền của xoá đơn
// (việc là dữ liệu cá nhân: việc người khác không thấy được thì báo "không tìm thấy").
export const BulkDelete = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const { ids } = validBody<BulkIdsInput>(req);
  try {
    return res.json(await runBulkDelete(ids, (id) => deleteTaskById(user, id)));
  } catch (err) {
    console.error('Lỗi xoá hàng loạt công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi xoá công việc.' });
  }
};

const deleteTaskById = async (user: Actor, id: number) => {
  const existing = await prisma.task.findUnique({
    where:   { id },
    include: { collaborators: { select: { user_id: true } } },
  });
  if (!existing || !canView(user, existing)) throw notFound('Không tìm thấy công việc.');
  if (!canManage(user, existing)) throw forbidden('Chỉ người giao việc hoặc quản lý được xoá công việc này.');

  await prisma.task.delete({ where: { id } });
};

// ─── TỔNG QUAN CHO TRANG CHỦ ─────────────────────────────────────────────────

export const Summary = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  try {
    const { start: from, end } = vnToday();
    const to = new Date(end.getTime() - 1);
    const mine = mineFilter(user.id);
    const open = { status: { in: OPEN_STATUSES } };

    const [today, overdue, openCount] = await prisma.$transaction([
      prisma.task.findMany({
        where: { AND: [mine, open, withinRange(from, to)] },
        include: taskInclude,
        orderBy: [{ start_at: { sort: 'asc', nulls: 'last' } }, { due_at: 'asc' }],
        take: 20,
      }),
      prisma.task.count({
        where: { AND: [mine, open, overdueAt(from)] },
      }),
      prisma.task.count({ where: { AND: [mine, open] } }),
    ]);

    return res.json({
      today: today.map((t) => present(t, user)),
      overdueCount: overdue,
      openCount,
      // Việc đăng bài trong hôm nay — hiện ở khối "Hôm nay" trang chủ
      publishingToday: today.filter((t) => t.type === 'PUBLISHING').length,
    });
  } catch (err) {
    console.error('Lỗi lấy tổng quan công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi lấy tổng quan công việc.' });
  }
};
