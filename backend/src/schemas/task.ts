import { z } from 'zod';

/**
 * Hợp đồng dữ liệu cho công việc (công đoạn sản xuất nội dung) và lịch làm việc.
 * Chỉ phụ thuộc zod, không kéo theo Prisma, để sau này tách được thành gói dùng chung với frontend.
 */

// Công đoạn sản xuất nội dung — khớp enum TaskType trong schema.prisma
export const TASK_TYPES      = ['IDEA', 'CONTENT', 'DESIGN', 'SHOOTING', 'EDITING', 'PUBLISHING', 'REPORTING', 'OTHER'] as const;

export const TASK_TYPE_LABEL: Record<(typeof TASK_TYPES)[number], string> = {
  IDEA:       'Lên ý tưởng',
  CONTENT:    'Viết nội dung',
  DESIGN:     'Thiết kế',
  SHOOTING:   'Quay chụp',
  EDITING:    'Dựng / Hậu kỳ',
  PUBLISHING: 'Đăng bài',
  REPORTING:  'Đo lường số liệu',
  OTHER:      'Công việc',
};
export const TASK_STATUSES   = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE', 'CANCELLED'] as const;
export const TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
// Chu kỳ việc lặp lại — khớp enum TaskRepeat trong schema.prisma
export const TASK_REPEATS    = ['DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY'] as const;

const blank = (v: unknown) => v === '' || v == null || v === undefined;

const optionalText = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v).trim()))
    .refine((v) => v == null || v.length <= max, { message: `Nội dung vượt quá ${max} ký tự.` });

// Thời điểm luôn đi qua đây dưới dạng ISO (UTC). Frontend chịu trách nhiệm
// quy đổi từ giờ địa phương — xem utils/datetime.ts.
const optionalInstant = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v)))
  .refine((v) => v == null || !Number.isNaN(Date.parse(v)), {
    message: 'Thời điểm không đúng định dạng.',
  });

const optionalId = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (blank(v)) return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  });

const taskCoreFields = {
  title:       z.string().trim().min(1, 'Tiêu đề công việc là bắt buộc.').max(300),
  description: optionalText(5000),
  type:        z.enum(TASK_TYPES).optional(),
  status:      z.enum(TASK_STATUSES).optional(),
  priority:    z.enum(TASK_PRIORITIES).optional(),

  start_at:    optionalInstant,
  end_at:      optionalInstant,
  due_at:      optionalInstant,
  all_day:     z.boolean().optional(),

  location:    optionalText(500),
  note:        optionalText(2000),
  remind_before_minutes: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (blank(v)) return null;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= 10080 ? n : null;
    }),

  post_id:     optionalId,
  campaign_id: optionalId,
  // Người thực hiện. null / bỏ trống = người tạo tự làm
  assignee_id:      optionalId,
  collaborator_ids: z.array(z.number().int().positive()).max(20, 'Mỗi việc tối đa 20 người phối hợp.').optional(),

  // Việc lặp lại: null = không lặp. repeat_until = lặp tới hết ngày đó (giờ VN).
  repeat_rule:  z.enum(TASK_REPEATS).nullable().optional(),
  repeat_until: optionalInstant,
};

// Kết thúc phải sau bắt đầu — kiểm ở đây để controller khỏi phải nhớ.
const endAfterStart = (data: { start_at?: string | null; end_at?: string | null }) =>
  !data.start_at || !data.end_at || Date.parse(data.end_at) >= Date.parse(data.start_at);

// Việc lặp phải có mốc để dời (bắt đầu hoặc hạn chót). Bản sửa (partial) được
// kiểm lại trong controller trên trạng thái sau khi gộp với bản ghi cũ.
const repeatHasAnchor = (data: { repeat_rule?: string | null; start_at?: string | null; due_at?: string | null }) =>
  !data.repeat_rule || Boolean(data.start_at || data.due_at);
export const REPEAT_NEEDS_DATE = 'Việc lặp lại cần có thời điểm bắt đầu hoặc hạn chót.';

export const createTaskSchema = z
  .object(taskCoreFields)
  .strict()
  .refine(endAfterStart, {
    message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.',
    path: ['end_at'],
  })
  .refine(repeatHasAnchor, { message: REPEAT_NEEDS_DATE, path: ['repeat_rule'] });

export const updateTaskSchema = z
  .object(taskCoreFields)
  .partial()
  .strict()
  .refine(endAfterStart, {
    message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.',
    path: ['end_at'],
  });

export const listTasksQuerySchema = z.object({
  page:        z.coerce.number().int().min(1).default(1),
  limit:       z.coerce.number().int().min(1).max(500).default(50),
  status:      z.enum(TASK_STATUSES).optional(),
  type:        z.enum(TASK_TYPES).optional(),
  post_id:     z.coerce.number().int().positive().optional(),
  campaign_id: z.coerce.number().int().positive().optional(),
  // Khoảng thời gian dùng cho khung lịch: lấy việc giao với [from, to]
  from:        z.string().optional(),
  to:          z.string().optional(),
  // Lối tắt cho khối "Hôm nay" và danh sách việc quá hạn
  scope:       z.enum(['today', 'upcoming', 'next_month', 'overdue', 'all']).default('all'),
  // Góc nhìn: việc tôi phải làm / việc tôi giao cho người khác / cả team (chỉ quản lý)
  view:        z.enum(['mine', 'assigned_by_me', 'team']).default('mine'),
  // Lọc theo người thực hiện — dùng với view=team
  assignee_id: z.coerce.number().int().positive().optional(),
});

export type CreateTaskInput   = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput   = z.infer<typeof updateTaskSchema>;
export type ListTasksQuery    = z.infer<typeof listTasksQuerySchema>;
