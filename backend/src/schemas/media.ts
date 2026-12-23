import { z } from 'zod';
import { isRealPeriodString } from '../helpers/kpi/period';
import {
  dateOnly,
  enumListQuery,
  optionalCount,
  optionalHttpUrl,
  optionalId,
  optionalInstant,
  optionalMoney,
  optionalText,
  pageQuery,
  requiredId,
  requiredText,
  searchQuery,
} from './common';

/**
 * Hợp đồng dữ liệu cho module truyền thông: kênh, chiến dịch, bài đăng, số
 * liệu, ghi chú. Giá trị enum phải khớp với schema.prisma.
 */

export const PLATFORMS        = ['FACEBOOK', 'TIKTOK', 'YOUTUBE', 'INSTAGRAM', 'WEBSITE', 'OTHER', 'THREADS', 'LINKEDIN', 'ZALO'] as const;
export const CAMPAIGN_STATUSES = ['PLANNED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED', 'PENDING_REVIEW'] as const;
export const POST_TYPES       = ['ARTICLE', 'VIDEO', 'REEL', 'IMAGE', 'OTHER', 'POSTER', 'JD'] as const;
export const POST_STATUSES    = ['IDEA', 'SCRIPTING', 'PRODUCING', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'CANCELLED'] as const;
export const ASSIGNEE_ROLES   = ['WRITER', 'DESIGNER', 'EDITOR', 'REVIEWER', 'PUBLISHER', 'OTHER'] as const;

// ─── KÊNH ─────────────────────────────────────────────────────────────────────

const channelFields = {
  name:      requiredText(200, 'Tên kênh là bắt buộc.'),
  platform:  z.enum(PLATFORMS, { message: 'Nền tảng không hợp lệ.' }),
  url:       optionalHttpUrl(),
  handle:    optionalText(200),
  // ID Fanpage / mã kênh YouTube để tự lấy số liệu; định dạng theo nền tảng kiểm ở controller
  external_id: optionalText(64),
  is_active: z.boolean().optional(),
  // Chỉ admin được giao kênh cho người khác; controller kiểm tra
  owner_id:  optionalId,
};

export const createChannelSchema = z.object(channelFields).strict();
export const updateChannelSchema = z.object(channelFields).partial().strict();

export const listChannelsQuerySchema = z.object({
  platform:  z.enum(PLATFORMS).optional(),
  is_active: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
  search:    searchQuery,
});

// ─── CHIẾN DỊCH ───────────────────────────────────────────────────────────────

const campaignFields = {
  code:          optionalText(50),
  name:          requiredText(200, 'Tên chiến dịch là bắt buộc.'),
  category:      optionalText(100),
  channels_note: optionalText(500),
  objective:     optionalText(2000),
  doc_url:       optionalHttpUrl(),
  budget:        optionalMoney,
  spent:         optionalMoney,
  start_date:    optionalInstant,
  end_date:      optionalInstant,
  status:        z.enum(CAMPAIGN_STATUSES).optional(),
  owner_id:      optionalId,
};

const endAfterStart = (d: { start_date?: string | null; end_date?: string | null }) =>
  !d.start_date || !d.end_date || Date.parse(d.end_date) >= Date.parse(d.start_date);

const endAfterStartIssue = { message: 'Ngày kết thúc phải sau ngày bắt đầu.', path: ['end_date'] };

export const createCampaignSchema = z.object(campaignFields).strict().refine(endAfterStart, endAfterStartIssue);
export const updateCampaignSchema = z.object(campaignFields).partial().strict().refine(endAfterStart, endAfterStartIssue);

export const listCampaignsQuerySchema = z.object({
  ...pageQuery(50, 200),
  status: enumListQuery(CAMPAIGN_STATUSES),
  search: searchQuery,
});

// ─── BÀI ĐĂNG ─────────────────────────────────────────────────────────────────

const tagNames = z
  .array(z.string().trim().min(1).max(50, 'Tên tag tối đa 50 ký tự.'))
  .max(20, 'Mỗi bài tối đa 20 tag.')
  // Bỏ trùng không phân biệt hoa thường, giữ cách viết đầu tiên
  .transform((names) => {
    const seen = new Set<string>();
    return names.filter((n) => {
      const key = n.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

const postFields = {
  title:         requiredText(300, 'Tiêu đề bài đăng là bắt buộc.'),
  type:          z.enum(POST_TYPES).optional(),
  status:        z.enum(POST_STATUSES).optional(),
  content:       optionalText(20000),
  url:           optionalHttpUrl(),
  thumbnail_url: optionalHttpUrl(),
  channel_id:    optionalId,
  channel_ids:   z.array(requiredId).max(20, 'Mỗi bài tối đa 20 kênh.').optional(),
  campaign_id:   optionalId,
  scheduled_at:  optionalInstant,
  published_at:  optionalInstant,
  review_due_at: optionalInstant,
  note:          optionalText(2000),
  tags:          tagNames.optional(),
};

export const createPostSchema = z.object(postFields).strict();
export const updatePostSchema = z.object(postFields).partial().strict();

// Duyệt bài: trả lại bắt buộc có góp ý để người viết biết cần sửa gì
export const reviewPostSchema = z
  .object({
    decision: z.enum(['approve', 'return']),
    comment:  z.string().trim().max(2000, 'Góp ý tối đa 2000 ký tự.').optional(),
  })
  .strict()
  .refine((d) => d.decision === 'approve' || Boolean(d.comment), {
    message: 'Cần ghi góp ý khi trả lại bài.',
    path: ['comment'],
  });

export const updatePostChannelSchema = z
  .object({
    url:          optionalHttpUrl(),
    published_at: optionalInstant,
  })
  .strict();

export const listPostsQuerySchema = z.object({
  ...pageQuery(20, 500),
  type:        enumListQuery(POST_TYPES),
  status:      enumListQuery(POST_STATUSES),
  channel_id:  z.coerce.number().int().positive().optional(),
  campaign_id: z.coerce.number().int().positive().optional(),
  owner_id:    z.coerce.number().int().positive().optional(),
  // "Việc của tôi": bài mình sở hữu hoặc được giao
  mine:        z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  tag:         z.string().trim().max(50).optional(),
  // Khoảng thời gian lọc theo ngày đăng (published_at)
  from:        optionalInstant,
  to:          optionalInstant,
  // Lịch nội dung: bài có ngày dự kiến, ngày đăng hoặc hạn duyệt rơi vào khoảng
  cal_from:    optionalInstant,
  cal_to:      optionalInstant,
  // Bài chưa có cả ngày dự kiến lẫn ngày đăng (cột "Chưa có ngày đăng" của lịch)
  unscheduled: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  search:      searchQuery,
  sort:        z.enum(['newest', 'published', 'scheduled', 'views']).default('newest'),
});

export const setAssigneesSchema = z
  .object({
    assignees: z
      .array(
        z.object({
          user_id: requiredId,
          role:    z.enum(ASSIGNEE_ROLES).default('OTHER'),
        })
      )
      .max(20, 'Mỗi bài tối đa 20 người thực hiện.'),
  })
  .strict();

// ─── SỐ LIỆU ──────────────────────────────────────────────────────────────────

const metricCounts = {
  views:              optionalCount,
  likes:              optionalCount,
  comments:           optionalCount,
  shares:             optionalCount,
  reach:              optionalCount,
  impressions:        optionalCount,
  watch_time_seconds: optionalCount,
  clicks:             optionalCount,
};

export const createPostMetricSchema = z
  .object({
    post_id:     requiredId,
    // Bỏ trống = thời điểm hiện tại
    captured_at: optionalInstant,
    ...metricCounts,
  })
  .strict();

// Một dòng CSV: nhận diện bài bằng post_id HOẶC đường dẫn bài, vì người nhập
// thường có link bài chứ không biết mã nội bộ.
export const bulkPostMetricRow = z
  .object({
    post_id:     optionalId,
    post_url:    optionalHttpUrl(),
    captured_at: optionalInstant,
    ...metricCounts,
  })
  .refine((r) => r.post_id || r.post_url, { message: 'Mỗi dòng cần post_id hoặc post_url.' });

export const bulkPostMetricsSchema = z.object({
  rows: z.array(bulkPostMetricRow).min(1, 'Danh sách trống.').max(5000, 'Tối đa 5.000 dòng mỗi lần nhập.'),
});

const channelMetricCounts = {
  followers:          optionalCount,
  reach:              optionalCount,
  engagement:         optionalCount,
  views:              optionalCount,
  views_organic:      optionalCount,
  views_paid:         optionalCount,
  viewers:            optionalCount,
  views_3s:           optionalCount,
  impressions:        optionalCount,
  watch_time_seconds: optionalCount,
  new_followers:      optionalCount,
  likes:              optionalCount,
  comments:           optionalCount,
  shares:             optionalCount,
  page_views:         optionalCount,
  unique_visitors:    optionalCount,
  clicks:             optionalCount,
  searches:           optionalCount,
  // Chỉ số riêng { tên: số }, hoặc một nhóm chữ ngắn như change_vs_prev: { impressions: "+29.7%" }
  extra:              z.record(z.string(), z.union([z.number(), z.record(z.string(), z.string().max(50))])).nullable().optional(),
  note:               optionalText(2000),
};

export const createChannelMetricSchema = z
  .object({
    channel_id: requiredId,
    date:       dateOnly,
    ...channelMetricCounts,
  })
  .strict();

export const bulkChannelMetricRow = z
  .object({
    channel_id:   optionalId,
    channel_name: optionalText(200),
    date:         dateOnly,
    ...channelMetricCounts,
  })
  .refine((r) => r.channel_id || r.channel_name, { message: 'Mỗi dòng cần channel_id hoặc channel_name.' });

export const bulkChannelMetricsSchema = z.object({
  rows: z.array(bulkChannelMetricRow).min(1, 'Danh sách trống.').max(5000, 'Tối đa 5.000 dòng mỗi lần nhập.'),
});

export const metricRangeQuerySchema = z.object({
  from: optionalInstant,
  to:   optionalInstant,
});

export const channelMetricAggregateQuerySchema = z.object({
  period: z.enum(['week', 'month']).default('week'),
  from:   optionalInstant,
  to:     optionalInstant,
});

// ─── GHI CHÚ TIMELINE ─────────────────────────────────────────────────────────

const noteContent = requiredText(5000, 'Nội dung ghi chú không được để trống.');

export const createNoteSchema = z
  .object({
    post_id:     optionalId,
    campaign_id: optionalId,
    content:     noteContent,
  })
  .strict()
  // Khớp với CHECK constraint exchanges_target_check trong migration
  .refine((d) => Boolean(d.post_id) !== Boolean(d.campaign_id), {
    message: 'Ghi chú phải gắn với đúng một bài đăng hoặc một chiến dịch.',
  });

export const updateNoteSchema = z.object({ content: noteContent }).strict();

export const listNotesQuerySchema = z
  .object({
    post_id:     z.coerce.number().int().positive().optional(),
    campaign_id: z.coerce.number().int().positive().optional(),
  })
  .refine((d) => Boolean(d.post_id) !== Boolean(d.campaign_id), {
    message: 'Cần đúng một trong hai tham số post_id hoặc campaign_id.',
  });

// ─── BÁO CÁO ──────────────────────────────────────────────────────────────────

export const overviewQuerySchema = z.object({
  range:       z.enum(['7d', '30d', 'month', 'quarter', 'year', 'all']).default('30d'),
  // Báo cáo tháng: một tháng cụ thể (YYYY-MM, giờ VN). Có `month` thì bỏ qua `range`.
  month:       z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Tháng phải có định dạng YYYY-MM.')
    .refine(isRealPeriodString, { message: 'Tháng không hợp lệ.' })
    .optional(),
  channel_id:  z.coerce.number().int().positive().optional(),
  campaign_id: z.coerce.number().int().positive().optional(),
});

export type CreateChannelInput    = z.infer<typeof createChannelSchema>;
export type UpdateChannelInput    = z.infer<typeof updateChannelSchema>;
export type ListChannelsQuery     = z.infer<typeof listChannelsQuerySchema>;
export type CreateCampaignInput   = z.infer<typeof createCampaignSchema>;
export type UpdateCampaignInput   = z.infer<typeof updateCampaignSchema>;
export type ListCampaignsQuery    = z.infer<typeof listCampaignsQuerySchema>;
export type CreatePostInput       = z.infer<typeof createPostSchema>;
export type UpdatePostInput       = z.infer<typeof updatePostSchema>;
export type UpdatePostChannelInput = z.infer<typeof updatePostChannelSchema>;
export type ReviewPostInput       = z.infer<typeof reviewPostSchema>;
export type ListPostsQuery        = z.infer<typeof listPostsQuerySchema>;
export type SetAssigneesInput     = z.infer<typeof setAssigneesSchema>;
export type CreatePostMetricInput = z.infer<typeof createPostMetricSchema>;
export type BulkPostMetricsInput  = z.infer<typeof bulkPostMetricsSchema>;
export type CreateChannelMetricInput = z.infer<typeof createChannelMetricSchema>;
export type BulkChannelMetricsInput  = z.infer<typeof bulkChannelMetricsSchema>;
export type MetricRangeQuery      = z.infer<typeof metricRangeQuerySchema>;
export type ChannelMetricAggregateQuery = z.infer<typeof channelMetricAggregateQuerySchema>;
export type CreateNoteInput       = z.infer<typeof createNoteSchema>;
export type UpdateNoteInput       = z.infer<typeof updateNoteSchema>;
export type ListNotesQuery        = z.infer<typeof listNotesQuerySchema>;
export type OverviewQuery         = z.infer<typeof overviewQuerySchema>;
