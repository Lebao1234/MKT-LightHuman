import { prisma } from '../config/db';
import { TASK_TYPE_LABEL } from '../schemas/task';
import { sendRealtimeNotification } from '../sockets/socketManager';
import { acquireJobLock, releaseJobLock } from '../config/redis';
import { runOverdueDigestTick, runOverdueTick } from './taskOverdue';
import { runAuditRetentionTick } from './auditRetention';
import { runSocialSyncTick } from './socialSync';

/**
 * Nhắc trước giờ bắt đầu công việc (buổi quay, giờ đăng bài...).
 *
 * Tái dùng nguyên hạ tầng thông báo đã có: ghi vào PostgreSQL rồi đẩy realtime qua
 * Socket.io, nên chuông thông báo ở frontend nhận được mà không phải sửa gì.
 *
 * CHẠY NHIỀU INSTANCE: bộ đếm nằm trong tiến trình nên mọi instance đều đánh
 * thức cùng lúc. Trước khi làm gì, mỗi lượt phải giành một khoá qua Redis; chỉ
 * instance thắng mới gửi nhắc, số còn lại bỏ qua lượt đó. Chưa cấu hình Redis
 * thì `acquireJobLock` luôn trả về true — một instance thì nó luôn là instance
 * duy nhất, không cần khoá.
 */

const TICK_MS = 60_000;

// Khoá giữ hơi ngắn hơn một lượt: nếu instance đang giữ khoá chết giữa chừng,
// lượt kế tiếp vẫn có người khác nhận được thay vì kẹt cho tới khi khoá hết hạn.
const LOCK_KEY = 'lighthuman:lock:task-reminder';
const LOCK_TTL_MS = TICK_MS - 5_000;

// Chặn trường hợp server tắt vài giờ rồi bật lại và bắn một loạt nhắc đã lỡ
const MAX_LATE_MS = 60 * 60 * 1000;

let timer: NodeJS.Timeout | null = null;
let running = false;

const formatTime = (d: Date) =>
  d.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });

export const runTaskReminderTick = async (now: Date = new Date()): Promise<number> => {
  // Chỉ xét việc còn mở, có mốc bắt đầu, có đặt nhắc, và chưa từng nhắc
  const candidates = await prisma.task.findMany({
    where: {
      status:      { in: ['TODO', 'IN_PROGRESS', 'REVIEW'] },
      reminded_at: null,
      start_at:    { not: null, lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) },
      remind_before_minutes: { not: null },
    },
    include: {
      post:     { select: { id: true, title: true } },
      campaign: { select: { id: true, name: true } },
    },
    take: 200,
  });

  let sent = 0;

  for (const task of candidates) {
    if (!task.start_at || task.remind_before_minutes === null) continue;

    const remindAt = task.start_at.getTime() - task.remind_before_minutes * 60_000;
    const late = now.getTime() - remindAt;

    // Chưa tới giờ nhắc, hoặc đã trôi qua quá lâu (server vừa bật lại)
    if (late < 0) continue;
    if (late > MAX_LATE_MS) {
      await prisma.task.updateMany({ where: { id: task.id, reminded_at: null }, data: { reminded_at: now } });
      continue;
    }

    // Giành quyền nhắc trước khi tạo thông báo để hai lượt song song không nhắc trùng
    const claimed = await prisma.task.updateMany({
      where: { id: task.id, reminded_at: null },
      data: { reminded_at: now },
    });
    if (claimed.count === 0) continue;

    const recipient = task.assignee_id ?? task.owner_id;
    const when  = formatTime(task.start_at);
    const label = TASK_TYPE_LABEL[task.type as keyof typeof TASK_TYPE_LABEL] ?? 'Công việc';
    const about = task.post?.title ?? task.campaign?.name;
    const aboutText = about ? ` (${about})` : '';

    try {
      const notification = await prisma.notification.create({
        data: {
          // Nhắc người thực hiện; việc không giao cho ai thì nhắc người tạo
          user_id:      recipient,
          type:         'reminder',
          title:        `${label} lúc ${when}`,
          content:      `${task.title}${aboutText} bắt đầu lúc ${when}.`,
          note_content: task.location ?? null,
          // Bấm vào thông báo thì mở đối tượng gắn với việc; không gắn gì thì mở chính việc đó
          ref_type:     task.post ? 'post' : task.campaign ? 'campaign' : 'task',
          ref_id:       task.post?.id ?? task.campaign?.id ?? task.id,
          ref_title:    about ?? task.title,
          is_read:      false,
        },
      });

      sendRealtimeNotification(String(recipient), notification);
      sent++;
    } catch (err) {
      await prisma.task.updateMany({ where: { id: task.id, reminded_at: now }, data: { reminded_at: null } }).catch(() => {});
      console.error(`Không gửi được nhắc lịch cho công việc ${task.id}:`, err);
    }
  }

  return sent;
};

export const startTaskReminderJob = () => {
  if (timer) return;

  timer = setInterval(() => {
    if (running) return;
    running = true;
    // Giành khoá trước khi quét: nếu không, chạy hai instance là mỗi cuộc họp
    // bị nhắc hai lần, và người dùng nhận hai thông báo giống hệt nhau.
    acquireJobLock(LOCK_KEY, LOCK_TTL_MS)
      .then(async (acquired) => {
        if (!acquired) return;
        try {
          await runTaskReminderTick().catch((err) => console.error('Lỗi vòng chạy nhắc lịch:', err));
          // Báo việc quá hạn (chuông + email) và mail tóm tắt 8h sáng — xem jobs/taskOverdue.ts
          await runOverdueTick().catch((err) => console.error('Lỗi vòng báo quá hạn:', err));
          await runOverdueDigestTick().catch((err) => console.error('Lỗi mail tóm tắt quá hạn:', err));
          // Dọn nhật ký hoạt động quá hạn lưu (mỗi ngày một lần)
          await runAuditRetentionTick().catch((err) => console.error('Lỗi dọn nhật ký hoạt động:', err));
          // Tự lấy số liệu Facebook / YouTube mỗi sáng 7h (chạy nền) — xem jobs/socialSync.ts
          await runSocialSyncTick().catch((err) => console.error('Lỗi lịch tự lấy số liệu:', err));
        } finally {
          await releaseJobLock(LOCK_KEY);
        }
      })
      .catch((err) => console.error('Lỗi giành khoá job nhắc lịch:', err))
      .finally(() => {
        running = false;
      });
  }, TICK_MS);

  // Không giữ tiến trình sống chỉ vì bộ đếm này
  timer.unref?.();
  console.log('  Nhắc lịch công việc : đang chạy (mỗi 60 giây, kèm báo quá hạn + mail tóm tắt 8h)');
};

export const stopTaskReminderJob = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
};
