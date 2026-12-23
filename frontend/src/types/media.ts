/* ==========================================================================
   MODULE TRUYỀN THÔNG — kênh, chiến dịch, bài đăng, số liệu
   --------------------------------------------------------------------------
   Giá trị enum phải khớp với backend/prisma/schema.prisma và
   backend/src/schemas/media.ts.
   ========================================================================== */

export const PLATFORMS        = ['FACEBOOK', 'TIKTOK', 'YOUTUBE', 'INSTAGRAM', 'WEBSITE', 'THREADS', 'LINKEDIN', 'ZALO', 'OTHER'] as const;
export const CAMPAIGN_STATUSES = ['PLANNED', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export const POST_TYPES       = ['ARTICLE', 'VIDEO', 'REEL', 'IMAGE', 'POSTER', 'JD', 'OTHER'] as const;
export const POST_STATUSES    = ['IDEA', 'SCRIPTING', 'PRODUCING', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'CANCELLED'] as const;
export const ASSIGNEE_ROLES   = ['WRITER', 'DESIGNER', 'EDITOR', 'REVIEWER', 'PUBLISHER', 'OTHER'] as const;

export type Platform       = (typeof PLATFORMS)[number];
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export type PostType       = (typeof POST_TYPES)[number];
export type PostStatus     = (typeof POST_STATUSES)[number];
export type AssigneeRole   = (typeof ASSIGNEE_ROLES)[number];

export interface UserSummary {
  id: number;
  name: string | null;
  email?: string;
  avatar_url?: string | null;
}

export interface Channel {
  id: number;
  name: string;
  platform: Platform;
  url: string | null;
  handle: string | null;
  /** ID Fanpage / mã kênh YouTube để tự lấy số liệu (null = nhập tay) */
  external_id: string | null;
  last_synced_at: string | null;
  /** Lỗi của lần tự lấy gần nhất (null = ổn) */
  sync_error: string | null;
  is_active: boolean;
  owner_id: number | null;
  owner: UserSummary | null;
  created_at: string;
  _count?: { posts: number };
  latest_followers?: number | null;
  latest_metric_date?: string | null;
}

export interface Campaign {
  id: number;
  code: string | null;
  name: string;
  category: string | null;
  channels_note: string | null;
  objective: string | null;
  doc_url: string | null;
  budget: string | number | null;
  spent: string | number;
  start_date: string | null;
  end_date: string | null;
  status: CampaignStatus;
  owner_id: number | null;
  owner: UserSummary | null;
  created_at: string;
  _count?: { posts: number };
  total_views?: number;
  cost_per_1k_views?: number | null;
  can_edit?: boolean;
}

export interface PostMetric {
  id: number;
  post_id: number;
  captured_at: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  impressions: number | null;
  watch_time_seconds: number | null;
  clicks: number | null;
  source: 'MANUAL' | 'CSV' | 'API';
}

export interface ChannelMetric {
  id: number;
  channel_id: number;
  date: string;
  followers: number | null;
  new_followers?: number | null;
  reach: number | null;
  engagement: number | null;
  views?: number | null;
  views_organic?: number | null;
  views_paid?: number | null;
  viewers?: number | null;
  views_3s?: number | null;
  impressions?: number | null;
  watch_time_seconds?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  page_views?: number | null;
  unique_visitors?: number | null;
  clicks?: number | null;
  searches?: number | null;
  extra?: Record<string, number | Record<string, string>> | null;
  note?: string | null;
  /** API = máy tự lấy; MANUAL / CSV = người nhập */
  source?: 'MANUAL' | 'CSV' | 'API';
}

export interface PostChannelItem {
  id: number;
  channel_id: number;
  url: string | null;
  published_at: string | null;
  channel: { id: number; name: string; platform: Platform };
}

export interface PostAssignee {
  user_id: number;
  role: AssigneeRole;
  user: UserSummary;
}

export interface PostDocument {
  id: number;
  post_id: number;
  file_name: string | null;
  file_url: string;
  created_at: string;
  uploader: { id: number; name: string | null } | null;
}

export interface Tag {
  id: number;
  name: string;
  post_count?: number;
}

export interface Post {
  id: number;
  title: string;
  type: PostType;
  status: PostStatus;
  content: string | null;
  url: string | null;
  thumbnail_url: string | null;
  channel_id: number | null;
  campaign_id: number | null;
  owner_id: number | null;
  scheduled_at: string | null;
  published_at: string | null;
  review_due_at?: string | null;
  note?: string | null;
  created_at: string;
  updated_at: string;
  channel: { id: number; name: string; platform: Platform } | null;
  channels?: PostChannelItem[];
  campaign: { id: number; name: string } | null;
  owner: UserSummary | null;
  assignees: PostAssignee[];
  tags: Tag[];
  latest_metric: PostMetric | null;
  can_edit: boolean;
  can_delete: boolean;
  documents?: PostDocument[];
  _count?: { exchanges: number; metrics: number };
}

export interface TimelineNote {
  id: number;
  post_id: number | null;
  campaign_id: number | null;
  writer_id: number | null;
  content: string;
  created_at: string;
  updated_at: string;
  writer: { id: number; name: string | null } | null;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─── Dashboard ───────────────────────────────────────────────────────────────

export type OverviewRange = '7d' | '30d' | 'month' | 'quarter' | 'year' | 'all';

export interface KpiValue {
  value: number;
  change_pct: number | null;
}

export interface MediaOverview {
  range: OverviewRange;
  period: { start: string; end: string; unit: 'day' | 'month' | 'year'; previous_start: string | null };
  kpis: {
    posts_published: KpiValue;
    views: KpiValue;
    engagement: KpiValue;
    previous_engagement?: number | null;
    reach: KpiValue;
    engagement_rate: number | null;
    followers: number | null;
    follower_growth: number | null;
  };
  /** Cần chú ý — toàn hệ thống, không phụ thuộc kỳ / bộ lọc đang xem. */
  alerts?: {
    /** Bài có ngày đăng dự kiến ≤ hôm nay mà chưa đăng / huỷ. */
    posts_due: number;
    posts_review: number;
    campaigns_overdue: number;
    campaigns_review: number;
  };
  pipeline: { status: PostStatus; count: number }[];
  trend: { bucket: string; posts: number; views: number; engagement: number }[];
  previous_trend?: { bucket: string; posts: number; views: number; engagement: number }[];
  channels: {
    id: number;
    name: string;
    platform: Platform;
    posts: number;
    views: number;
    engagement: number;
    followers: number | null;
    follower_growth: number | null;
  }[];
  campaigns: {
    id: number;
    name: string;
    status: CampaignStatus;
    start_date: string | null;
    end_date: string | null;
    budget: number | null;
    spent: number;
    budget_used_pct: number | null;
    posts: number;
    views: number;
    engagement: number;
    cost_per_1k_views: number | null;
  }[];
  upcoming_campaigns?: Campaign[];
  top_posts: {
    id: number;
    title: string;
    type: PostType;
    url: string | null;
    published_at: string | null;
    channel_name: string | null;
    platform: Platform | null;
    views: number;
    engagement: number;
  }[];
}

// ─── Nhãn hiển thị ───────────────────────────────────────────────────────────

export const PLATFORM_LABEL: Record<Platform, string> = {
  FACEBOOK:  'Facebook',
  TIKTOK:    'TikTok',
  YOUTUBE:   'YouTube',
  INSTAGRAM: 'Instagram',
  WEBSITE:   'Website',
  THREADS:   'Threads',
  LINKEDIN:  'LinkedIn',
  ZALO:      'Zalo',
  OTHER:     'Khác',
};

export const POST_TYPE_LABEL: Record<PostType, string> = {
  ARTICLE: 'Bài viết',
  VIDEO:   'Video',
  REEL:    'Reel / Short',
  IMAGE:   'Ảnh',
  POSTER:  'Poster / Thiết kế',
  JD:      'Tuyển dụng (JD)',
  OTHER:   'Khác',
};

export const POST_STATUS_LABEL: Record<PostStatus, string> = {
  IDEA:      'Ý tưởng',
  SCRIPTING: 'Viết kịch bản',
  PRODUCING: 'Đang sản xuất',
  REVIEW:    'Chờ duyệt',
  APPROVED:  'Đã duyệt',
  SCHEDULED: 'Đã lên lịch',
  PUBLISHED: 'Đã đăng',
  ARCHIVED:  'Lưu trữ',
  CANCELLED: 'Đã huỷ',
};

// Màu chỉ nằm ở chấm 6px (xem StatusBadge), đi từ xám -> xanh -> xanh lá theo tiến độ
export const POST_STATUS_COLOR: Record<PostStatus, string> = {
  IDEA:      '#a3a9b3',
  SCRIPTING: '#8a7fd1',
  PRODUCING: '#3a6fc4',
  REVIEW:    '#c98a1a',
  APPROVED:  '#0ea5e9',
  SCHEDULED: '#1f9bb5',
  PUBLISHED: '#12805c',
  ARCHIVED:  '#6b7280',
  CANCELLED: '#c93a3a',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  PLANNED:        'Kế hoạch',
  PENDING_REVIEW: 'Chờ duyệt',
  ACTIVE:         'Đang chạy',
  PAUSED:         'Tạm dừng',
  COMPLETED:      'Hoàn thành',
  CANCELLED:      'Đã huỷ',
};

export const CAMPAIGN_STATUS_COLOR: Record<CampaignStatus, string> = {
  PLANNED:        '#a3a9b3',
  PENDING_REVIEW: '#c98a1a',
  ACTIVE:         '#12805c',
  PAUSED:         '#d97706',
  COMPLETED:      '#3a6fc4',
  CANCELLED:      '#c93a3a',
};

export const ASSIGNEE_ROLE_LABEL: Record<AssigneeRole, string> = {
  WRITER:    'Viết nội dung',
  DESIGNER:  'Thiết kế',
  EDITOR:    'Dựng / biên tập',
  REVIEWER:  'Duyệt',
  PUBLISHER: 'Đăng bài',
  OTHER:     'Hỗ trợ',
};

export const VIDEO_TYPES: PostType[] = ['VIDEO', 'REEL'];

// ─── KPI, Trang quản trị, Cần hỗ trợ ──────────────────────────────────────────

export type KpiSource = 'MANUAL' | 'AUTO';
export type KpiPeriod = 'MONTH' | 'WEEK';
export type CheckFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type AdminToolStatus = 'UNCHECKED' | 'OK' | 'NEEDS_ACTION' | 'NO_ACCESS';

export const ADMIN_TOOL_STATUS_LABEL: Record<AdminToolStatus, string> = {
  UNCHECKED:    'Chưa kiểm tra',
  OK:           'Ổn định',
  NEEDS_ACTION: 'Cần xử lý',
  NO_ACCESS:    'Chưa có quyền',
};

export const ADMIN_TOOL_STATUS_COLOR: Record<AdminToolStatus, string> = {
  UNCHECKED:    '#a3a9b3',
  OK:           '#12805c',
  NEEDS_ACTION: '#c98a1a',
  NO_ACCESS:    '#c93a3a',
};

export const CHECK_FREQUENCY_LABEL: Record<CheckFrequency, string> = {
  DAILY:   'Hàng ngày',
  WEEKLY:  'Hàng tuần',
  MONTHLY: 'Hàng tháng',
};

/** Trang chủ (dashboard tổng): công việc + cảnh báo + KPI tháng. Chỉ admin / trưởng nhóm nhận được. */
export interface MonthlyOverview {
  month: string;
  kpis: KpiItem[];
  tasks: {
    total: number;
    done: number;
    in_progress: number;
    todo: number;
    review: number;
    /** Việc còn mở mà hạn đã qua (mọi tháng). */
    overdue: number;
    completion_rate: number | null;
  };
  alerts: {
    tasks_overdue: number;
    tasks_review: number;
    posts_due: number;
    posts_review: number;
    campaigns_overdue: number;
    campaigns_review: number;
  };
  member_progress: {
    user: UserSummary;
    total_tasks: number;
    done_tasks: number;
    review_tasks: number;
    in_progress_tasks: number;
    overdue_tasks: number;
    completion_rate: number | null;
    posts_published: number;
  }[];
  due_unpublished_posts: Pick<Post, 'id' | 'title' | 'type' | 'status' | 'scheduled_at' | 'channel' | 'owner' | 'campaign'>[];
}

export interface KpiItem {
  id: number;
  period_type?: KpiPeriod;
  month: string;
  name: string;
  owner_id: number | null;
  owner: UserSummary | null;
  target: number | null;
  actual: number | null;
  progress_pct?: number | null;
  unit: string | null;
  source: KpiSource;
  auto_key: string | null;
  note: string | null;
  sort_order: number;
}

export interface AdminToolItem {
  id: number;
  platform: string;
  name: string;
  purpose: string | null;
  login_url: string | null;
  page_url: string | null;
  primary_admin: string | null;
  secondary_admin: string | null;
  checklist: string | null;
  frequency: CheckFrequency;
  checker_id: number | null;
  checker: UserSummary | null;
  last_checked_at: string | null;
  status: AdminToolStatus;
  note: string | null;
  channel_id: number | null;
  channel: { id: number; name: string; platform: Platform } | null;
  sort_order: number;
  can_edit?: boolean;
  can_check?: boolean;
}

export interface SupportRequestItem {
  id: number;
  category: string;
  request: string;
  status: string | null;
  created_at: string;
  updated_at: string;
}
