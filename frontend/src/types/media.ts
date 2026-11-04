/* ==========================================================================
   MODULE TRUYỀN THÔNG — kênh, chiến dịch, bài đăng, số liệu
   --------------------------------------------------------------------------
   Giá trị enum phải khớp với backend/prisma/schema.prisma và
   backend/src/schemas/media.ts.
   ========================================================================== */

export const PLATFORMS        = ['FACEBOOK', 'TIKTOK', 'YOUTUBE', 'INSTAGRAM', 'WEBSITE', 'OTHER'] as const;
export const CAMPAIGN_STATUSES = ['PLANNED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export const POST_TYPES       = ['ARTICLE', 'VIDEO', 'REEL', 'IMAGE', 'OTHER'] as const;
export const POST_STATUSES    = ['IDEA', 'SCRIPTING', 'PRODUCING', 'REVIEW', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'] as const;
export const ASSIGNEE_ROLES   = ['WRITER', 'DESIGNER', 'EDITOR', 'REVIEWER', 'OTHER'] as const;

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
  name: string;
  objective: string | null;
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
  reach: number | null;
  engagement: number | null;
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
  created_at: string;
  updated_at: string;
  channel: { id: number; name: string; platform: Platform } | null;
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
    reach: KpiValue;
    engagement_rate: number | null;
    followers: number | null;
    follower_growth: number | null;
  };
  pipeline: { status: PostStatus; count: number }[];
  trend: { bucket: string; posts: number; views: number; engagement: number }[];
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
    budget: number | null;
    spent: number;
    budget_used_pct: number | null;
    posts: number;
    views: number;
    engagement: number;
    cost_per_1k_views: number | null;
  }[];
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
  OTHER:     'Khác',
};

export const POST_TYPE_LABEL: Record<PostType, string> = {
  ARTICLE: 'Bài viết',
  VIDEO:   'Video',
  REEL:    'Reel / Short',
  IMAGE:   'Ảnh',
  OTHER:   'Khác',
};

export const POST_STATUS_LABEL: Record<PostStatus, string> = {
  IDEA:      'Ý tưởng',
  SCRIPTING: 'Viết kịch bản',
  PRODUCING: 'Đang sản xuất',
  REVIEW:    'Chờ duyệt',
  SCHEDULED: 'Đã lên lịch',
  PUBLISHED: 'Đã đăng',
  ARCHIVED:  'Lưu trữ',
};

// Màu chỉ nằm ở chấm 6px (xem StatusBadge), đi từ xám -> xanh -> xanh lá theo tiến độ
export const POST_STATUS_COLOR: Record<PostStatus, string> = {
  IDEA:      '#a3a9b3',
  SCRIPTING: '#8a7fd1',
  PRODUCING: '#3a6fc4',
  REVIEW:    '#c98a1a',
  SCHEDULED: '#1f9bb5',
  PUBLISHED: '#12805c',
  ARCHIVED:  '#6b7280',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  PLANNED:   'Kế hoạch',
  ACTIVE:    'Đang chạy',
  PAUSED:    'Tạm dừng',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã huỷ',
};

export const CAMPAIGN_STATUS_COLOR: Record<CampaignStatus, string> = {
  PLANNED:   '#a3a9b3',
  ACTIVE:    '#12805c',
  PAUSED:    '#c98a1a',
  COMPLETED: '#3a6fc4',
  CANCELLED: '#c93a3a',
};

export const ASSIGNEE_ROLE_LABEL: Record<AssigneeRole, string> = {
  WRITER:   'Viết nội dung',
  DESIGNER: 'Thiết kế',
  EDITOR:   'Dựng / biên tập',
  REVIEWER: 'Duyệt',
  OTHER:    'Hỗ trợ',
};

export const VIDEO_TYPES: PostType[] = ['VIDEO', 'REEL'];
