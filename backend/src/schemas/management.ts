import { z } from 'zod';
import { optionalHttpUrl, optionalId, optionalText, requiredText } from './common';

export const KPI_SOURCES = ['MANUAL', 'AUTO'] as const;
export const CHECK_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;
export const ADMIN_TOOL_STATUSES = ['UNCHECKED', 'OK', 'NEEDS_ACTION', 'NO_ACCESS'] as const;

const monthParam = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Tháng phải có định dạng YYYY-MM.')
  .optional();

const optionalNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === '' || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  })
  .refine((v) => v == null || Number.isFinite(v), { message: 'Giá trị phải là số hợp lệ.' });

// ─── KPI THÁNG ────────────────────────────────────────────────────────────────

export const listKpisQuerySchema = z.object({
  month: monthParam,
});

const kpiFields = {
  month:      z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Tháng phải có định dạng YYYY-MM.'),
  name:       requiredText(200, 'Tên hạng mục KPI là bắt buộc.'),
  owner_id:   optionalId,
  target:     optionalNumber,
  actual:     optionalNumber,
  unit:       optionalText(50),
  source:     z.enum(KPI_SOURCES).default('MANUAL'),
  auto_key:   optionalText(100),
  note:       optionalText(2000),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
};

export const createKpiSchema = z.object(kpiFields).strict();
export const updateKpiSchema = z.object(kpiFields).partial().strict();

// ─── TRANG QUẢN TRỊ ───────────────────────────────────────────────────────────

export const listAdminToolsQuerySchema = z.object({
  platform:   optionalText(50),
  status:     z.enum(ADMIN_TOOL_STATUSES).optional(),
  checker_id: z.coerce.number().int().positive().optional(),
});

const adminToolFields = {
  platform:        requiredText(50, 'Nền tảng là bắt buộc.'),
  name:            requiredText(200, 'Tên trang/công cụ là bắt buộc.'),
  purpose:         optionalText(500),
  login_url:       optionalHttpUrl(),
  page_url:        optionalHttpUrl(),
  primary_admin:   optionalText(200),
  secondary_admin: optionalText(200),
  checklist:       optionalText(2000),
  frequency:       z.enum(CHECK_FREQUENCIES).default('WEEKLY'),
  checker_id:      optionalId,
  status:          z.enum(ADMIN_TOOL_STATUSES).default('UNCHECKED'),
  note:            optionalText(2000),
  channel_id:      optionalId,
  sort_order:      z.coerce.number().int().min(0).max(9999).default(0),
};

export const createAdminToolSchema = z.object(adminToolFields).strict();
export const updateAdminToolSchema = z.object(adminToolFields).partial().strict();

export const checkAdminToolSchema = z
  .object({
    status: z.enum(['OK', 'NEEDS_ACTION', 'NO_ACCESS']).default('OK'),
    note:   optionalText(2000),
  })
  .strict();

// ─── CẦN HỖ TRỢ ───────────────────────────────────────────────────────────────

const supportRequestFields = {
  category: requiredText(100, 'Danh mục là bắt buộc.'),
  request:  requiredText(2000, 'Nội dung yêu cầu là bắt buộc.'),
  status:   optionalText(100),
};

export const createSupportRequestSchema = z.object(supportRequestFields).strict();
export const updateSupportRequestSchema = z.object(supportRequestFields).partial().strict();

// ─── BÁO CÁO GIAI ĐOẠN 4 ──────────────────────────────────────────────────────

export const tasksByDueQuerySchema = z.object({
  user_id: z.coerce.number().int().positive().optional(),
});

export const leaderWeeklyQuerySchema = z.object({
  week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày bắt đầu tuần phải có định dạng YYYY-MM-DD.').optional(),
});

export const monthlyOverviewQuerySchema = z.object({
  month: monthParam,
});

export type ListKpisQuery             = z.infer<typeof listKpisQuerySchema>;
export type CreateKpiInput            = z.infer<typeof createKpiSchema>;
export type UpdateKpiInput            = z.infer<typeof updateKpiSchema>;
export type ListAdminToolsQuery       = z.infer<typeof listAdminToolsQuerySchema>;
export type CreateAdminToolInput      = z.infer<typeof createAdminToolSchema>;
export type UpdateAdminToolInput      = z.infer<typeof updateAdminToolSchema>;
export type CheckAdminToolInput       = z.infer<typeof checkAdminToolSchema>;
export type CreateSupportRequestInput = z.infer<typeof createSupportRequestSchema>;
export type UpdateSupportRequestInput = z.infer<typeof updateSupportRequestSchema>;
export type TasksByDueQuery           = z.infer<typeof tasksByDueQuerySchema>;
export type LeaderWeeklyQuery         = z.infer<typeof leaderWeeklyQuerySchema>;
export type MonthlyOverviewQuery      = z.infer<typeof monthlyOverviewQuerySchema>;

