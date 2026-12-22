import { z } from 'zod';

/** Các loại email hệ thống gửi; người dùng tắt được từng loại (Cài đặt → Thông báo). */
export const EMAIL_KINDS = ['task_assigned', 'task_overdue', 'overdue_digest', 'campaign_new'] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

// PUT /notifications/email-preferences — gửi danh sách loại email muốn TẮT
export const emailPreferencesSchema = z
  .object({
    opt_out: z.array(z.enum(EMAIL_KINDS)).max(EMAIL_KINDS.length),
  })
  .strict();
export type EmailPreferencesInput = z.infer<typeof emailPreferencesSchema>;

// ─── THÔNG BÁO ĐẨY ────────────────────────────────────────────────────────────
// Server sẽ gửi request tới endpoint này → chỉ nhận HTTPS tới push service chính
// thức của trình duyệt (chặn SSRF: không cho khai địa chỉ nội bộ / tuỳ ý).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,            // Chrome, Edge mới, Android
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /(^|\.)push\.apple\.com$/,            // Safari macOS / iOS (web.push.apple.com)
  /(^|\.)notify\.windows\.com$/,        // Edge cũ (WNS)
];
const pushEndpoint = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
    } catch {
      return false;
    }
  }, { message: 'Địa chỉ nhận thông báo không hợp lệ.' });
// Khoá do trình duyệt sinh, mã hoá base64url
const b64url = (max: number) => z.string().trim().min(8).max(max).regex(/^[A-Za-z0-9_-]+=*$/, 'Khoá không hợp lệ.');

export const pushSubscribeSchema = z
  .object({
    endpoint: pushEndpoint,
    keys: z.object({ p256dh: b64url(200), auth: b64url(100) }).strict(),
  })
  .strict();
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().trim().max(2048) }).strict();
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;
