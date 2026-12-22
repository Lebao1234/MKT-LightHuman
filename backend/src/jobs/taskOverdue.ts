import { Prisma } from '@prisma/client';
import { prisma } from '../config/db';
import { sendRealtimeNotification } from '../sockets/socketManager';
import { OPEN_TASK_STATUSES, overdueAt, taskDeadline } from '../helpers/taskDeadline';
import { emailUsers, formatVnDateTime, type EmailListItem } from '../helpers/mailer';
import { VN_OFFSET_MS, vnParts } from '../helpers/vnTime';

/* ==========================================================================
   BÁO VIỆC QUÁ HẠN (chuông + email)
   --------------------------------------------------------------------------
   Chạy chung vòng 60 giây với job nhắc lịch (đã giành khoá Redis ở đó).

   1. Báo NGAY khi trễ: mỗi việc báo MỘT lần (cột overdue_notified_at) cho
      người thực hiện, kèm người giao việc nếu là người khác. Việc đã trễ quá
      24 giờ lúc job mới thấy (vd. lần đầu triển khai, server tắt lâu) thì chỉ
      đóng dấu, không gửi — mail tóm tắt sáng hôm sau sẽ liệt kê.
   2. Tóm tắt 8h sáng (giờ VN): mỗi người nhận danh sách việc quá hạn của mình;
      quản lý (admin, leader) nhận MỘT mail tổng hợp cả team thay cho mail cá
      nhân. Bảng job_runs chốt mỗi ngày chạy đúng một lần dù nhiều instance
      hay khởi động lại. Server bật sau 9h thì bỏ qua ngày đó.
   ========================================================================== */

const MAX_INSTANT_LATE_MS = 24 * 3600_000;
const DIGEST_JOB = 'overdue-digest';
const DIGEST_HOUR = 8.5;
const DIGEST_LAST_HOUR = 9.5;
const DIGEST_MAX_ITEMS = 40;

const personSelect = { select: { id: true, name: true } } as const;
const overdueInclude = {
  owner: personSelect,
  assignee: personSelect,
  campaign: { select: { name: true } },
} as const;

type OverdueTask = Prisma.TaskGetPayload<{ include: typeof overdueInclude }>;

export const lateLabel = (ms: number) => {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) 
    return `trễ ${min} phút`;
  const h = Math.floor(min / 60);
  if (h < 24) 
    return `trễ ${h} giờ`;
  return `trễ ${Math.floor(h / 24)} ngày`;
};

const loadOverdue = async (now: Date, extra: Prisma.TaskWhereInput = {}) => {
  const rows = await prisma.task.findMany({
    where: { AND: [{ status: { in: OPEN_TASK_STATUSES } }, overdueAt(now), extra] },
    include: overdueInclude,
    take: 500,
  });
  // overdueAt không xét "cả ngày"; lọc lại theo hạn thật
  return rows
    .map((t) => ({ task: t, deadline: taskDeadline(t) }))
    .filter((x): x is { task: OverdueTask; deadline: Date } => !!x.deadline && x.deadline.getTime() < now.getTime());
};

const deadlineText = (t: OverdueTask, deadline: Date) =>
  formatVnDateTime(t.due_at ?? t.end_at ?? t.start_at ?? deadline, t.all_day);

/* ─── 1. Báo ngay khi trễ ─────────────────────────────────────────────── */

export const runOverdueTick = async (now: Date = new Date()): Promise<number> => {
  const items = await loadOverdue(now, { overdue_notified_at: null });
  let sent = 0;

  for (const { task, deadline } of items) {
    // Giành quyền báo việc này (an toàn khi hai lượt chạy chồng nhau)
    const claimed = await prisma.task.updateMany({
      where: { id: task.id, overdue_notified_at: null },
      data: { overdue_notified_at: now },
    });
    if (claimed.count === 0) continue;

    const late = now.getTime() - deadline.getTime();
    if (late > MAX_INSTANT_LATE_MS) continue;

    const responsible = task.assignee_id ?? task.owner_id;
    const recipients = [...new Set([responsible, task.owner_id])];
    const due = deadlineText(task, deadline);
    const doerName = task.assignee?.name ?? task.owner?.name ?? 'người thực hiện';

    try {
      const created = await prisma.notification.createManyAndReturn({
        data: recipients.map((uid) => ({
          user_id: uid,
          type: 'reminder',
          title: 'Công việc đã quá hạn',
          content:
            uid === responsible
              ? `"${task.title}" đã quá hạn (${due}).`
              : `Việc "${task.title}" giao cho ${doerName} đã quá hạn (${due}).`,
          ref_type: 'task',
          ref_id: task.id,
          ref_title: task.title,
          is_read: false,
        })),
      });
      for (const n of created) sendRealtimeNotification(n.user_id, n);
    } catch (err) {
      console.error(`Không tạo được thông báo quá hạn cho công việc ${task.id}:`, err);
    }

    await emailUsers(recipients, 'task_overdue', (u) => ({
      subject: `[LightHuman] Quá hạn: ${task.title}`,
      template: {
        tone: 'danger',
        tag: 'Quá hạn',
        heading: 'Công việc đã quá hạn',
        highlight: task.title,
        intro:
          u.id === responsible
            ? 'Công việc dưới đây đã qua hạn mà chưa hoàn thành. Bạn cập nhật trạng thái hoặc dời hạn giúp nhé.'
            : `Công việc bạn giao cho ${doerName} đã qua hạn mà chưa hoàn thành.`,
        rows: [
          { label: 'Hạn', value: `${due} (${lateLabel(late)})`, danger: true },
          { label: 'Người làm', value: doerName },
          ...(task.campaign ? [{ label: 'Chiến dịch', value: task.campaign.name }] : []),
          ...(task.location ? [{ label: 'Địa điểm', value: task.location }] : []),
        ],
        cta: { label: 'Mở công việc', path: '/tasks/my-tasks' },
      },
    }));
    sent++;
  }
  return sent;
};

/* ─── 2. Tóm tắt 8h sáng ──────────────────────────────────────────────── */

const toListItem = (now: Date, withDoer: boolean) => ({ task, deadline }: { task: OverdueTask; deadline: Date }): EmailListItem => ({
  title: task.title,
  meta: [
    withDoer ? `Người làm: ${task.assignee?.name ?? task.owner?.name ?? '—'}` : null,
    `Hạn ${deadlineText(task, deadline)}`,
    lateLabel(now.getTime() - deadline.getTime()),
  ].filter(Boolean).join(' · '),
  danger: true,
});

const capList = (items: EmailListItem[]) =>
  items.length > DIGEST_MAX_ITEMS
    ? [...items.slice(0, DIGEST_MAX_ITEMS), { title: `… và ${items.length - DIGEST_MAX_ITEMS} việc khác`, meta: 'Xem đủ trong mục Công việc' }]
    : items;

export const runOverdueDigestTick = async (now: Date = new Date(), force = false): Promise<number> => {
  const hour = new Date(now.getTime() + VN_OFFSET_MS).getUTCHours() + new Date(now.getTime() + VN_OFFSET_MS).getUTCMinutes() / 60;
  if (!force && (hour < DIGEST_HOUR || hour >= DIGEST_LAST_HOUR)) return 0;

  const { y, m, d } = vnParts(now);
  const runKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!force) {
    try {
      await prisma.jobRun.create({ data: { job: DIGEST_JOB, run_key: runKey } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 0; // hôm nay đã chạy
      throw err;
    }
  }

  const items = (await loadOverdue(now)).sort((a, b) => a.deadline.getTime() - b.deadline.getTime());
  if (items.length === 0) return 0;

  const managers = await prisma.user.findMany({
    where: { approved: true, role: { in: ['admin', 'leader'] } },
    select: { id: true },
  });
  const managerIds = new Set(managers.map((u) => u.id));

  let sent = 0;
  const dateLabel = `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}`;

  // Quản lý: một mail tổng hợp cả team
  if (managerIds.size > 0) {
    const list = capList(items.map(toListItem(now, true)));
    sent += await emailUsers([...managerIds], 'overdue_digest', () => ({
      subject: `[LightHuman] Team có ${items.length} việc quá hạn (${dateLabel})`,
      template: {
        tone: 'danger',
        tag: 'Tóm tắt 8h',
        heading: `${items.length} việc quá hạn của team`,
        intro: 'Tổng hợp các công việc đã qua hạn mà chưa hoàn thành, tính đến sáng nay.',
        list,
        cta: { label: 'Xem công việc của team', path: '/tasks' },
      },
    }));
  }

  // Từng người (trừ quản lý — đã có mail tổng hợp)
  const byPerson = new Map<number, typeof items>();
  for (const it of items) {
    const uid = it.task.assignee_id ?? it.task.owner_id;
    if (managerIds.has(uid)) continue;
    byPerson.set(uid, [...(byPerson.get(uid) ?? []), it]);
  }
  for (const [uid, mine] of byPerson) {
    sent += await emailUsers([uid], 'overdue_digest', () => ({
      subject: `[LightHuman] Bạn có ${mine.length} việc quá hạn (${dateLabel})`,
      template: {
        tone: 'danger',
        tag: 'Tóm tắt 8h',
        heading: `Bạn có ${mine.length} việc quá hạn`,
        intro: 'Các công việc dưới đây đã qua hạn mà chưa hoàn thành. Bạn cập nhật trạng thái hoặc dời hạn giúp nhé.',
        list: capList(mine.map(toListItem(now, false))),
        cta: { label: 'Mở công việc của tôi', path: '/tasks/my-tasks' },
      },
    }));
  }

  return sent;
};
