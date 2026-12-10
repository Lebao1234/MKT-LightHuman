import { z } from 'zod';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD');

/** Admin tạo mã QR báo cáo team cho một ngày hoặc một tuần (tuần chứa `date`). */
export const createTeamReportSchema = z.object({
  period: z.enum(['DAY', 'WEEK']),
  date: ymd,
});

export const previewTeamReportQuerySchema = z.object({
  period: z.enum(['DAY', 'WEEK']),
  date: ymd,
});

export type CreateTeamReportInput = z.infer<typeof createTeamReportSchema>;
