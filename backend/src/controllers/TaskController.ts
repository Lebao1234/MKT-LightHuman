import { Response } from 'express';
import { Prisma, TaskStatus } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { vnToday } from '../helpers/vnTime';
import { isManager } from '../helpers/permissions';
import { getUserStatus } from '../helpers/userStatusCache';
import { Notification } from '../models/Notification';
import { sendRealtimeNotification } from '../sockets/socketManager';
import type { CreateTaskInput, UpdateTaskInput, ListTasksQuery } from '../schemas/task';

/* ==========================================================================
   CÔNG VIỆC — QUYỀN
   --------------------------------------------------------------------------
   Mỗi việc có người tạo (owner) và người thực hiện (assignee, null = người tạo
   tự làm).
     Xem / sửa : owner, assignee, quản lý (admin, trưởng nhóm)
     Đổi người thực hiện, xoá : owner, quản lý
   "Việc của tôi" = việc giao cho tôi + việc tôi tạo mà không giao cho ai.
   ========================================================================== */

type Actor = { id: number; role: string; name?: string };
type TaskRow = { owner_id: number; assignee_id: number | null };

const canView   = (u: Actor, t: TaskRow) => isManager(u) || t.owner_id === u.id || t.assignee_id === u.id;
const canEdit   = canView;
const canManage = (u: Actor, t: TaskRow) => isManager(u) || t.owner_id === u.id;

/** Việc tôi phải làm */
const mineFilter = (userId: number): Prisma.TaskWhereInput => ({
  OR: [{ assignee_id: userId }, { owner_id: userId, assignee_id: null }],
});

/** Mọi việc tôi được phép nhìn thấy (không phải quản lý) */
const accessFilter = (userId: number): Prisma.TaskWhereInput => ({
  OR: [{ owner_id: userId }, { assignee_id: userId }],
});

const viewFilter = (user: Actor, view: ListTasksQuery['view']): Prisma.TaskWhereInput => {
  switch (view) {
    case 'assigned_by_me':
      return { owner_id: user.id, assignee_id: { not: null }, NOT: { assignee_id: user.id } };
    case 'team':
      // Nhân viên xin view=team thì chỉ nhận lại phần mình được thấy
      return isManager(user) ? {} : accessFilter(user.id);
    default:
      return mineFilter(user.id);
  }
};

const personSelect = { select: { id: true, name: true, avatar_url: true } } as const;

const taskInclude = {
  post:     { select: { id: true, title: true, type: true, status: true } },
  campaign: { select: { id: true, name: true, status: true } },
  owner:    personSelect,
  assignee: personSelect,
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

/** Báo cho người được giao — lỗi thông báo không làm hỏng thao tác chính. */
const notifyAssignee = async (actor: Actor, task: { id: number; title: string; assignee_id: number | null }) => {
  if (!task.assignee_id || task.assignee_id === actor.id) return;
  try {
    const n = await Notification.create({
      user_id:     task.assignee_id,
      type:        'assignment',
      title:       `${actor.name || 'Một đồng nghiệp'} giao việc cho bạn`,
      content:     `Bạn được giao công việc "${task.title}".`,
      author_name: actor.name || null,
      ref_type:    'task',
      ref_id:      task.id,
      ref_title:   task.title,
      is_read:     false,
    });
    sendRealtimeNotification(task.assignee_id, n);
  } catch (err) {
    console.error('Không gửi được thông báo giao việc:', err);
  }
};

const OPEN_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS'];

// Việc có thể gắn giờ (start_at) hoặc chỉ có hạn chót (due_at). Khi lọc theo
// khoảng thời gian phải xét cả hai, nếu không việc chỉ có hạn chót sẽ biến mất
// khỏi lịch.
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
    case 'overdue':
      return {
        status: { in: OPEN_STATUSES },
        OR: [{ due_at: { lt: now } }, { start_at: { lt: now } }],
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
    const missing = (await findMissingTarget(data)) ?? (await invalidAssignee(data.assignee_id));
    if (missing) return res.status(404).json({ error: missing });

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
        remind_before_minutes: data.remind_before_minutes,
        post_id:     data.post_id,
        campaign_id: data.campaign_id,
        owner_id:    user.id,
        // Giao cho chính mình = không giao
        assignee_id: data.assignee_id && data.assignee_id !== user.id ? data.assignee_id : null,
      },
      include: taskInclude,
    });

    await notifyAssignee(user, task);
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
    const existing = await prisma.task.findUnique({ where: { id } });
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

    const missing = (await findMissingTarget(data)) ?? (reassigning ? await invalidAssignee(newAssignee) : null);
    if (missing) return res.status(404).json({ error: missing });

    const payload: Prisma.TaskUpdateInput = {};

    if (sent('title'))       payload.title       = data.title;
    if (sent('description')) payload.description = data.description;
    if (sent('type'))        payload.type        = data.type;
    if (sent('priority'))    payload.priority    = data.priority;
    if (sent('location'))    payload.location    = data.location;
    if (sent('all_day'))     payload.all_day     = data.all_day;
    if (sent('due_at'))      payload.due_at      = data.due_at ? new Date(data.due_at) : null;
    if (sent('end_at'))      payload.end_at      = data.end_at ? new Date(data.end_at) : null;
    if (sent('remind_before_minutes')) payload.remind_before_minutes = data.remind_before_minutes;

    // Dời lịch thì phải cho phép nhắc lại, nếu không lần nhắc cũ đã khoá luôn
    if (sent('start_at')) {
      payload.start_at    = data.start_at ? new Date(data.start_at) : null;
      payload.reminded_at = null;
    }

    if (sent('status')) {
      payload.status = data.status;
      payload.completed_at = data.status === 'DONE' ? new Date() : null;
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

    const task = await prisma.task.update({ where: { id }, data: payload, include: taskInclude });
    if (reassigning) await notifyAssignee(user, task);
    return res.json(present(task, user));
  } catch (err) {
    console.error('Lỗi cập nhật công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi cập nhật công việc.' });
  }
};

// ─── DELETE ──────────────────────────────────────────────────────────────────

export const Delete = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực.' });

  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'ID công việc không hợp lệ.' });

  try {
    const existing = await prisma.task.findUnique({ where: { id } });
    if (!existing || !canView(user, existing)) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    if (!canManage(user, existing)) {
      return res.status(403).json({ error: 'Chỉ người giao việc hoặc quản lý được xoá công việc này.' });
    }

    await prisma.task.delete({ where: { id } });
    return res.json({ message: 'Đã xoá công việc.' });
  } catch (err) {
    console.error('Lỗi xoá công việc:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi xoá công việc.' });
  }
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
        where: { AND: [mine, open, { OR: [{ due_at: { lt: from } }, { start_at: { lt: from } }] }] },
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
