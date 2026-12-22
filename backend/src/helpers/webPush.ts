import webpush, { WebPushError } from 'web-push';
import { prismaBase } from '../config/db';

/* ==========================================================================
   THÔNG BÁO ĐẨY (Web Push)
   --------------------------------------------------------------------------
   Mọi thông báo trong app đi qua sockets/socketManager.sendRealtimeNotification;
   hàm đó gọi pushToUser() để thông báo hiện cả khi người dùng đã đóng web /
   app (Android, máy tính; iPhone khi đã cài app ra màn hình chính).

   - Thiếu VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: tự tắt, ghi log một lần.
   - Push service trả 404 / 410 (thiết bị đã huỷ đăng ký, gỡ app…): xoá dòng.
   - Không bao giờ ném lỗi ra ngoài: thông báo đẩy hỏng không được làm hỏng
     thao tác chính (giao việc, duyệt bài…).
   - Dùng prismaBase: bảng kỹ thuật, không ghi nhật ký hoạt động.
   ========================================================================== */

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY?.trim() || '';
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY?.trim() || '';
// Web Push yêu cầu một địa chỉ liên hệ (mailto: hoặc https:) để push service báo khi có sự cố
const SUBJECT = process.env.VAPID_SUBJECT?.trim() || process.env.APP_URL?.trim() || 'https://mkt-lighthuman.vercel.app';
const TIMEOUT_MS = 8_000;
const TTL_SECONDS = 24 * 3600; // thiết bị tắt máy quá 1 ngày thì bỏ, thông báo cũ không còn giá trị

let enabled = false;
if (PUBLIC_KEY && PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(SUBJECT.startsWith('http') || SUBJECT.startsWith('mailto:') ? SUBJECT : `mailto:${SUBJECT}`, PUBLIC_KEY, PRIVATE_KEY);
    enabled = true;
  } catch (err) {
    console.warn('[push] Khoá VAPID không hợp lệ — tắt thông báo đẩy:', (err as Error).message);
  }
} else {
  console.info('[push] Chưa cấu hình VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY — thông báo đẩy đang tắt.');
}

export const pushEnabled = () => enabled;
export const vapidPublicKey = () => (enabled ? PUBLIC_KEY : null);

export interface PushPayload {
  title: string;
  body: string;
  /** Đường dẫn mở khi bấm vào thông báo */
  url: string;
  /** Gom thông báo cùng loại trên máy (thông báo mới thay cái cũ cùng tag) */
  tag?: string;
}

/** Đường dẫn mở đối tượng của thông báo — khớp frontend/src/lib/notificationLink.ts. */
const linkFor = (refType: unknown, refId: unknown): string => {
  if (refType === 'post' && typeof refId === 'number') return `/media/posts/${refId}`;
  if (refType === 'campaign' && typeof refId === 'number') return `/media/campaigns?id=${refId}`;
  if (refType === 'task') return '/tasks';
  return '/';
};

/** Chuyển bản ghi Notification (Prisma) thành nội dung thông báo đẩy. */
export const payloadFromNotification = (n: unknown): PushPayload | null => {
  if (!n || typeof n !== 'object') return null;
  const r = n as Record<string, unknown>;
  if (typeof r.title !== 'string') return null;
  const body = typeof r.content === 'string' ? r.content : '';
  return {
    title: r.title,
    body: body.length > 180 ? `${body.slice(0, 177)}…` : body,
    url: linkFor(r.ref_type, r.ref_id),
    tag: typeof r.id === 'number' ? `lh-${r.id}` : undefined,
  };
};

/** Gửi tới mọi thiết bị của một người. Trả số thiết bị nhận thành công. */
export const pushToUser = async (userId: number, payload: PushPayload): Promise<number> => {
  if (!enabled) return 0;
  let delivered = 0;
  try {
    const subs = await prismaBase.pushSubscription.findMany({ where: { user_id: userId } });
    const body = JSON.stringify(payload);
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            body,
            { TTL: TTL_SECONDS, timeout: TIMEOUT_MS, urgency: 'normal' }
          );
          delivered++;
          await prismaBase.pushSubscription.update({ where: { id: s.id }, data: { last_used_at: new Date() } }).catch(() => undefined);
        } catch (err) {
          if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
            await prismaBase.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          } else {
            console.warn(`[push] Gửi tới thiết bị ${s.id} của người dùng ${userId} lỗi:`, (err as Error).message);
          }
        }
      })
    );
  } catch (err) {
    console.error('[push] Không gửi được thông báo đẩy:', err);
  }
  return delivered;
};
