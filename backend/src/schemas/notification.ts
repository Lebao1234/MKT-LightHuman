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
