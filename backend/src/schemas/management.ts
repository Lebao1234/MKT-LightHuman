import { z } from 'zod';
import { optionalHttpUrl, optionalId, optionalText, requiredText } from './common';
import { isRealPeriodString } from '../helpers/kpi/period';
import { KPI_VALUE_MAX } from '../helpers/kpi/progress';

export const KPI_SOURCES = ['MANUAL', 'AUTO'] as const;
export const KPI_PERIODS = ['MONTH', 'WEEK'] as const;
export const CHECK_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;
export const ADMIN_TOOL_STATUSES = ['UNCHECKED', 'OK', 'NEEDS_ACTION', 'NO_ACCESS'] as const;

const monthParam = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Tháng phải có định dạng YYYY-MM.')
  .refine(isRealPeriodString, { message: 'Tháng không hợp lệ.' })
  .optional();

// Mục tiêu / thực tế KPI: số ≥ 0, vừa cột Decimal(15,2). '' hoặc null = xoá giá trị.
const optionalKpiValue = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === '' || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  })
  .refine((v) => v == null || Number.isFinite(v), { message: 'Giá trị phải là số hợp lệ.' })
  .refine((v) => v == null || Number.isNaN(v) || v >= 0, { message: 'Giá trị không được âm.' })
  .refine((v) => v == null || Number.isNaN(v) || v <= KPI_VALUE_MAX, { message: 'Giá trị quá lớn.' });

// ─── KPI TUẦN / THÁNG ────────────────────────────────────────────────────────

const periodParam = z
  .string()
  .regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Kỳ phải có định dạng YYYY-MM hoặc YYYY-MM-DD.')
  .refine(isRealPeriodString, { message: 'Ngày / tháng không có thật trên lịch.' });

export const listKpisQuerySchema = z.object({
  period_type: z.enum(KPI_PERIODS).default('MONTH'),
  month:       periodParam.optional(),
  owner_id:    z.coerce.number().int().positive().optional(),
});

// Tách base fields (không .default) để updateKpiSchema không âm thầm ghi đè khi PUT partial
const kpiBaseFields = {
  period_type: z.enum(KPI_PERIODS),
  month:       periodParam,
  name:        requiredText(200, 'Tên hạng mục KPI là bắt buộc.'),
  owner_id:    optionalId,
  target:      optionalKpiValue,
  actual:      optionalKpiValue,
  unit:        optionalText(50),
  source:      z.enum(KPI_SOURCES),
  auto_key:    optionalText(100),
  note:        optionalText(2000),
  sort_order:  z.coerce.number().int().min(0).max(9999),
};

export const createKpiSchema = z
  .object({
    ...kpiBaseFields,
    period_type: kpiBaseFields.period_type.default('MONTH'),
    source:      kpiBaseFields.source.default('MANUAL'),
    sort_order:  kpiBaseFields.sort_order.default(0),
  })
  .strict();
export const updateKpiSchema = z.object(kpiBaseFields).partial().strict();

export const cloneKpiSchema = z.object({
  period_type:   z.enum(KPI_PERIODS).default('MONTH'),
  target_period: periodParam,
  source_period: periodParam.optional(),
  owner_id:      optionalId,
}).strict();

// ─── TRANG QUẢN TRỊ ───────────────────────────────────────────────────────────

export const listAdminToolsQuerySchema = z.object({
  platform:   optionalText(50),
  status:     z.enum(ADMIN_TOOL_STATUSES).optional(),
  checker_id: z.coerce.number().int().positive().optional(),
});

// Tách base fields (không .default) để updateAdminToolSchema không âm thầm ghi đè khi PUT partial
const adminToolBaseFields = {
  platform:        requiredText(50, 'Nền tảng là bắt buộc.'),
  name:            requiredText(200, 'Tên trang/công cụ là bắt buộc.'),
  purpose:         optionalText(500),
  login_url:       optionalHttpUrl(),
  page_url:        optionalHttpUrl(),
  primary_admin:   optionalText(200),
  secondary_admin: optionalText(200),
  checklist:       optionalText(2000),
  frequency:       z.enum(CHECK_FREQUENCIES),
  checker_id:      optionalId,
  status:          z.enum(ADMIN_TOOL_STATUSES),
  note:            optionalText(2000),
  channel_id:      optionalId,
  sort_order:      z.coerce.number().int().min(0).max(9999),
};

export const createAdminToolSchema = z
  .object({
    ...adminToolBaseFields,
    frequency:  adminToolBaseFields.frequency.default('WEEKLY'),
    status:     adminToolBaseFields.status.default('UNCHECKED'),
    sort_order: adminToolBaseFields.sort_order.default(0),
  })
  .strict();
export const updateAdminToolSchema = z.object(adminToolBaseFields).partial().strict();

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
export type CloneKpiInput             = z.infer<typeof cloneKpiSchema>;
export type ListAdminToolsQuery       = z.infer<typeof listAdminToolsQuerySchema>;
export type CreateAdminToolInput      = z.infer<typeof createAdminToolSchema>;
export type UpdateAdminToolInput      = z.infer<typeof updateAdminToolSchema>;
export type CheckAdminToolInput       = z.infer<typeof checkAdminToolSchema>;
export type CreateSupportRequestInput = z.infer<typeof createSupportRequestSchema>;
export type UpdateSupportRequestInput = z.infer<typeof updateSupportRequestSchema>;
export type TasksByDueQuery           = z.infer<typeof tasksByDueQuerySchema>;
export type LeaderWeeklyQuery         = z.infer<typeof leaderWeeklyQuerySchema>;
export type MonthlyOverviewQuery      = z.infer<typeof monthlyOverviewQuerySchema>;

