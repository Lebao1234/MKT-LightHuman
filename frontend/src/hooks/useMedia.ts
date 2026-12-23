import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { withErrorMessage } from '../lib/errors';
import { useAuth } from '../context/AuthContext';
import { hasAnyPermission } from '../constants/roles';
import type {
  Campaign,
  CampaignStatus,
  Channel,
  ChannelMetric,
  KpiItem,
  KpiPeriod,
  MediaOverview,
  MonthlyOverview,
  OverviewRange,
  Paginated,
  Post,
  PostDocument,
  PostMetric,
  PostStatus,
  PostType,
  SupportRequestItem,
  Tag,
  TimelineNote,
} from '../types/media';

/* ==========================================================================
   DỮ LIỆU MODULE TRUYỀN THÔNG
   --------------------------------------------------------------------------
   Mọi lời gọi API của kênh / chiến dịch / bài đăng / số liệu nằm ở đây, để
   các trang chỉ còn lo hiển thị. Lỗi ném ra đã là câu tiếng Việt đọc được
   (withErrorMessage), component chỉ việc đưa vào notify.error.
   ========================================================================== */

const qs = (params: Record<string, string | number | boolean | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) search.append(k, String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
};

// Sau mỗi lần ghi, những gì có thể đã đổi theo. Dashboard luôn nằm trong danh
// sách vì gần như mọi thay đổi đều ảnh hưởng tới con số tổng.
const useInvalidate = () => {
  const qc = useQueryClient();
  return (...keys: string[]) =>
    Promise.all([...keys, 'mediaOverview', 'mediaOptions'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
};

// ─── KÊNH ─────────────────────────────────────────────────────────────────────

export const useChannels = () =>
  useQuery({
    queryKey: ['channels'],
    queryFn: () => withErrorMessage(async () => (await api.get<Channel[]>('/channels')).data, 'Không tải được danh sách kênh.'),
  });

export type ChannelInput = Partial<Pick<Channel, 'name' | 'platform' | 'url' | 'handle' | 'external_id' | 'is_active' | 'owner_id'>>;

export const useSaveChannel = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...data }: ChannelInput & { id?: number }) =>
      withErrorMessage(
        async () => (id ? await api.put<Channel>(`/channels/${id}`, data) : await api.post<Channel>('/channels', data)).data,
        'Không lưu được kênh.'
      ),
    onSuccess: () => invalidate('channels', 'socialSyncStatus'),
  });
};

export const useDeleteChannel = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/channels/${id}`), 'Không xoá được kênh.'),
    onSuccess: () => invalidate('channels', 'posts'),
  });
};

export const useChannelMetrics = (channelId: number | null) =>
  useQuery({
    queryKey: ['channelMetrics', channelId],
    enabled: Boolean(channelId),
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<ChannelMetric[]>(`/channels/${channelId}/metrics`)).data,
        'Không tải được số liệu kênh.'
      ),
  });

/** Số liệu của nhiều kênh trong một khoảng ngày — để so với file trước khi nhập. */
export const useChannelMetricsInRange = (channelIds: number[], from: string, to: string) =>
  useQueries({
    queries: channelIds.map((id) => ({
      queryKey: ['channelMetrics', id, from, to],
      queryFn: () =>
        withErrorMessage(
          async () => (await api.get<ChannelMetric[]>(`/channels/${id}/metrics${qs({ from, to })}`)).data,
          'Không tải được số liệu kênh.'
        ),
    })),
    combine: (results) => ({
      byChannel: new Map(channelIds.map((id, i) => [id, results[i]?.data ?? []])),
      isLoading: results.some((r) => r.isLoading),
    }),
  });

// ─── CHIẾN DỊCH ───────────────────────────────────────────────────────────────

export interface CampaignFilters {
  page?: number;
  limit?: number;
  status?: CampaignStatus | '';
  search?: string;
}

export const useCampaigns = (filters: CampaignFilters = {}) =>
  useQuery({
    queryKey: ['campaigns', filters],
    placeholderData: keepPreviousData,
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<Paginated<Campaign>>(`/campaigns${qs({ limit: 50, ...filters })}`)).data,
        'Không tải được danh sách chiến dịch.'
      ),
  });

export const useCampaign = (id: number | null) =>
  useQuery({
    queryKey: ['campaign', id],
    enabled: Boolean(id),
    queryFn: () =>
      withErrorMessage(async () => (await api.get<Campaign>(`/campaigns/${id}`)).data, 'Không tải được chiến dịch.'),
  });

export type CampaignInput = {
  code?: string | null;
  name?: string;
  category?: string | null;
  channels_note?: string | null;
  objective?: string | null;
  doc_url?: string | null;
  budget?: number | string | null;
  spent?: number | string | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: CampaignStatus;
};

export const useSaveCampaign = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...data }: CampaignInput & { id?: number }) =>
      withErrorMessage(
        async () =>
          (id ? await api.put<Campaign>(`/campaigns/${id}`, data) : await api.post<Campaign>('/campaigns', data)).data,
        'Không lưu được chiến dịch.'
      ),
    onSuccess: () => invalidate('campaigns', 'campaign'),
  });
};

export const useDeleteCampaign = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/campaigns/${id}`), 'Không xoá được chiến dịch.'),
    onSuccess: () => invalidate('campaigns', 'posts'),
  });
};

// ─── BÀI ĐĂNG ─────────────────────────────────────────────────────────────────

export interface PostFilters {
  page?: number;
  limit?: number;
  type?: PostType[];
  status?: PostStatus[];
  channel_id?: number | '';
  campaign_id?: number | '';
  tag?: string;
  mine?: boolean;
  from?: string;
  to?: string;
  /** Lịch nội dung: ngày dự kiến / ngày đăng / hạn duyệt nằm trong khoảng */
  cal_from?: string;
  cal_to?: string;
  /** Chỉ bài chưa có ngày dự kiến lẫn ngày đăng */
  unscheduled?: boolean;
  search?: string;
  sort?: 'newest' | 'published' | 'scheduled' | 'views';
}

export const usePosts = (filters: PostFilters, options: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: ['posts', filters],
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
    queryFn: () =>
      withErrorMessage(async () => {
        const { type, status, ...rest } = filters;
        const query = qs({ ...rest, type: type?.join(','), status: status?.join(',') });
        return (await api.get<Paginated<Post>>(`/posts${query}`)).data;
      }, 'Không tải được danh sách bài đăng.'),
  });

export const usePost = (id: number | null) =>
  useQuery({
    queryKey: ['post', id],
    enabled: Boolean(id),
    queryFn: () => withErrorMessage(async () => (await api.get<Post>(`/posts/${id}`)).data, 'Không tải được bài đăng.'),
  });

export type PostInput = {
  title?: string;
  type?: PostType;
  status?: PostStatus;
  content?: string | null;
  url?: string | null;
  thumbnail_url?: string | null;
  channel_id?: number | null;
  channel_ids?: number[];
  campaign_id?: number | null;
  scheduled_at?: string | null;
  published_at?: string | null;
  review_due_at?: string | null;
  note?: string | null;
  tags?: string[];
};

export const useSavePost = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...data }: PostInput & { id?: number }) =>
      withErrorMessage(
        async () => (id ? await api.put<Post>(`/posts/${id}`, data) : await api.post<Post>('/posts', data)).data,
        'Không lưu được bài đăng.'
      ),
    onSuccess: () => invalidate('posts', 'post', 'tags', 'campaigns'),
  });
};

export type ReviewDecision = 'approve' | 'return';

/** Duyệt / trả lại bài đang Chờ duyệt (POST /posts/:id/review). Ghi chú duyệt hiện ở timeline nên làm mới cả 'notes'. */
export const useReviewPost = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, decision, comment }: { id: number; decision: ReviewDecision; comment?: string }) =>
      withErrorMessage(
        async () => (await api.post<Post>(`/posts/${id}/review`, { decision, ...(comment ? { comment } : {}) })).data,
        'Không gửi được kết quả duyệt.'
      ),
    onSuccess: () => invalidate('posts', 'post', 'notes'),
  });
};

export const useDeletePost = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/posts/${id}`), 'Không xoá được bài đăng.'),
    onSuccess: () => invalidate('posts', 'campaigns'),
  });
};

export const useSetAssignees = (postId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (assignees: { user_id: number; role: string }[]) =>
      withErrorMessage(
        async () => (await api.put<Post>(`/posts/${postId}/assignees`, { assignees })).data,
        'Không cập nhật được người thực hiện.'
      ),
    onSuccess: () => invalidate('posts', 'post'),
  });
};

export const useTags = () =>
  useQuery({
    queryKey: ['tags'],
    queryFn: () => withErrorMessage(async () => (await api.get<Tag[]>('/tags')).data, 'Không tải được danh sách tag.'),
  });

export const useUploadPostDocument = (postId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (file: File) =>
      withErrorMessage(async () => {
        const form = new FormData();
        form.append('file', file);
        return (
          await api.post<PostDocument>(`/posts/${postId}/documents`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
        ).data;
      }, 'Không tải được tệp lên.'),
    onSuccess: () => invalidate('post'),
  });
};

export const useDeletePostDocument = (postId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (documentId: number) =>
      withErrorMessage(() => api.delete(`/posts/${postId}/documents/${documentId}`), 'Không xoá được tệp.'),
    onSuccess: () => invalidate('post'),
  });
};

// ─── SỐ LIỆU ──────────────────────────────────────────────────────────────────

export const usePostMetrics = (postId: number | null) =>
  useQuery({
    queryKey: ['postMetrics', postId],
    enabled: Boolean(postId),
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<PostMetric[]>(`/posts/${postId}/metrics`)).data,
        'Không tải được lịch sử số liệu.'
      ),
  });

export type MetricCounts = Partial<
  Record<'views' | 'likes' | 'comments' | 'shares' | 'reach' | 'impressions' | 'watch_time_seconds' | 'clicks', number | string | null>
>;

export interface BulkResult {
  saved: number;
  skipped: { row: number; reason: string }[];
}

export const useSavePostMetric = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (data: MetricCounts & { post_id: number; captured_at?: string | null }) =>
      withErrorMessage(async () => (await api.post<PostMetric>('/metrics/posts', data)).data, 'Không lưu được số liệu.'),
    onSuccess: () => invalidate('postMetrics', 'posts', 'post', 'campaigns'),
  });
};

export const useDeletePostMetric = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (metricId: number) =>
      withErrorMessage(() => api.delete(`/metrics/posts/${metricId}`), 'Không xoá được số liệu.'),
    onSuccess: () => invalidate('postMetrics', 'posts', 'post', 'campaigns'),
  });
};

export const useBulkPostMetrics = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (rows: Record<string, unknown>[]) =>
      withErrorMessage(
        async () => (await api.post<BulkResult>('/metrics/posts/bulk', { rows })).data,
        'Không nhập được số liệu bài đăng.'
      ),
    onSuccess: () => invalidate('postMetrics', 'posts', 'post', 'campaigns'),
  });
};

export type ChannelMetricInput = {
  channel_id: number;
  date: string;
  followers?: number | string | null;
  new_followers?: number | string | null;
  reach?: number | string | null;
  engagement?: number | string | null;
  views?: number | string | null;
  views_organic?: number | string | null;
  views_paid?: number | string | null;
  viewers?: number | string | null;
  views_3s?: number | string | null;
  impressions?: number | string | null;
  watch_time_seconds?: number | string | null;
  likes?: number | string | null;
  comments?: number | string | null;
  shares?: number | string | null;
  page_views?: number | string | null;
  unique_visitors?: number | string | null;
  clicks?: number | string | null;
  searches?: number | string | null;
  extra?: Record<string, number | Record<string, string>> | null;
  note?: string | null;
};

export interface ChannelSummaryRow {
  period_start: string;
  channel_id: number;
  channel_name: string;
  platform: string;
  followers: number | null;
  new_followers: number;
  views: number;
  engagement: number;
  reach: number;
  impressions: number;
  watch_time_seconds: number;
}

export const useChannelSummary = (period: 'week' | 'month') =>
  useQuery({
    queryKey: ['channelSummary', period],
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<ChannelSummaryRow[]>(`/metrics/channels/summary?period=${period}`)).data,
        'Không tải được bảng tổng hợp số liệu kênh.'
      ),
  });

export const useSaveChannelMetric = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (data: ChannelMetricInput) =>
      withErrorMessage(async () => (await api.post<ChannelMetric>('/metrics/channels', data)).data, 'Không lưu được số liệu kênh.'),
    onSuccess: () => invalidate('channelMetrics', 'channelSummary', 'channels'),
  });
};

export const useBulkChannelMetrics = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (rows: Record<string, unknown>[]) =>
      withErrorMessage(
        async () => (await api.post<BulkResult>('/metrics/channels/bulk', { rows })).data,
        'Không nhập được số liệu kênh.'
      ),
    onSuccess: () => invalidate('channelMetrics', 'channelSummary', 'channels'),
  });
};

// ─── GHI CHÚ TIMELINE ─────────────────────────────────────────────────────────

export type NoteTarget = { post_id: number } | { campaign_id: number };

export const useTimelineNotes = (target: NoteTarget) =>
  useQuery({
    queryKey: ['notes', target],
    queryFn: () =>
      withErrorMessage(async () => (await api.get<TimelineNote[]>(`/notes${qs(target)}`)).data, 'Không tải được ghi chú.'),
  });

export const useSaveTimelineNote = (target: NoteTarget) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, content }: { id?: number; content: string }) =>
      withErrorMessage(
        async () =>
          (id
            ? await api.put<TimelineNote>(`/notes/${id}`, { content })
            : await api.post<TimelineNote>('/notes', { ...target, content })
          ).data,
        'Không lưu được ghi chú.'
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notes', target] }),
  });
};

export const useDeleteTimelineNote = (target: NoteTarget) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/notes/${id}`), 'Không xoá được ghi chú.'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notes', target] }),
  });
};

// ─── DASHBOARD ────────────────────────────────────────────────────────────────

export const useMediaOverview = (params: { range: OverviewRange; month?: string; channel_id?: number | ''; campaign_id?: number | '' }) =>
  useQuery({
    queryKey: ['mediaOverview', params],
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<MediaOverview>(`/reports/overview${qs(params)}`)).data,
        'Không tải được số liệu tổng quan.'
      ),
  });

/** Tổng hợp tháng (công việc, KPI, tiến độ từng người, cảnh báo). `month` = YYYY-MM, bỏ trống = tháng này. */
export const useMonthlyOverview = (enabled = true, month?: string) =>
  useQuery({
    queryKey: ['monthlyOverview', month ?? 'current'],
    enabled,
    staleTime: 30_000,
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<MonthlyOverview>(`/reports/monthly-overview${qs({ month })}`)).data,
        'Không tải được số liệu tổng quan hoạt động.'
      ),
  });

// ─── LỰA CHỌN ĐỂ GẮN (task, ghi chú cá nhân, tài nguyên) ──────────────────────

export interface MediaOptions {
  posts: { id: number; title: string; type: PostType }[];
  campaigns: { id: number; name: string }[];
}

/** Danh sách gọn bài đăng + chiến dịch gần đây để chọn trong các ô "Gắn với". */
// Ô "Gắn với" xuất hiện cả ở Ghi chú và Công việc — những trang mà nhân viên
// không có quyền Truyền thông vẫn vào được. Khi đó không gọi API (backend sẽ
// trả 403), ô chọn chỉ còn lựa chọn "Không gắn".
export const useMediaOptions = () => {
  const { user } = useAuth();
  const canViewMedia = hasAnyPermission(user, ['media.view', 'media.manage']);
  return useQuery({
    queryKey: ['mediaOptions'],
    enabled: canViewMedia,
    staleTime: 5 * 60 * 1000,
    queryFn: () =>
      withErrorMessage(async (): Promise<MediaOptions> => {
        const [posts, campaigns] = await Promise.all([
          api.get<Paginated<Post>>('/posts?limit=200&sort=newest'),
          api.get<Paginated<Campaign>>('/campaigns?limit=200'),
        ]);
        return {
          posts: posts.data.data.map((p) => ({ id: p.id, title: p.title, type: p.type })),
          campaigns: campaigns.data.data.map((c) => ({ id: c.id, name: c.name })),
        };
      }, 'Không tải được danh sách bài đăng và chiến dịch.'),
  });
};

// ─── KPI TUẦN / THÁNG ────────────────────────────────────────────────────────

export const useKpis = (params: { period_type?: KpiPeriod; month?: string; owner_id?: number } = {}) =>
  useQuery({
    queryKey: ['kpis', params.period_type ?? 'MONTH', params.month ?? '', params.owner_id ?? ''],
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<{ period_type: KpiPeriod; month: string; items: KpiItem[] }>(`/kpis${qs(params)}`)).data,
        'Không tải được danh sách KPI.'
      ),
  });

export const useSaveKpi = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<KpiItem> & { id?: number; month?: string; period_type?: KpiPeriod }) =>
      withErrorMessage(
        async () => (id ? await api.put<KpiItem>(`/kpis/${id}`, data) : await api.post<KpiItem>('/kpis', data)).data,
        'Không lưu được KPI.'
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kpis'] }),
  });
};

export const useCloneKpis = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { period_type: KpiPeriod; target_period: string; source_period?: string; owner_id?: number }) =>
      withErrorMessage(
        async () =>
          (await api.post<{ created_count: number; skipped_count: number; source_period: string; target_period: string }>('/kpis/clone', payload)).data,
        'Không sao chép được KPI từ kỳ trước.'
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kpis'] }),
  });
};

export const useDeleteKpi = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/kpis/${id}`), 'Không xoá được KPI.'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kpis'] }),
  });
};

// ─── CẦN HỖ TRỢ ───────────────────────────────────────────────────────────────

export const useSupportRequests = () =>
  useQuery({
    queryKey: ['supportRequests'],
    queryFn: () =>
      withErrorMessage(async () => (await api.get<SupportRequestItem[]>('/support-requests')).data, 'Không tải được mục cần hỗ trợ.'),
  });

export const useSaveSupportRequest = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<SupportRequestItem> & { id?: number }) =>
      withErrorMessage(
        async () =>
          (id
            ? await api.put<SupportRequestItem>(`/support-requests/${id}`, data)
            : await api.post<SupportRequestItem>('/support-requests', data)
          ).data,
        'Không lưu được yêu cầu hỗ trợ.'
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['supportRequests'] }),
  });
};

export const useDeleteSupportRequest = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/support-requests/${id}`), 'Không xoá được yêu cầu hỗ trợ.'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['supportRequests'] }),
  });
};

// ─── MÃ QR KẾ HOẠCH CHIẾN DỊCH ──────────────────────────────────────────────

export interface CampaignPlanShare {
  id: number;
  campaign_id: number;
  created_at: string;
  created_by: string | null;
  revoked: boolean;
  qr: string | null;
}

export const useCampaignPlanShares = (campaignId: number) =>
  useQuery({
    queryKey: ['campaignPlanShares', campaignId],
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<CampaignPlanShare[]>(`/campaigns/${campaignId}/plan-shares`)).data,
        'Không tải được danh sách mã QR.'
      ),
  });

export const useCreateCampaignPlanShare = (campaignId: number) => {
  const qc = useQueryClient();
  const key = ['campaignPlanShares', campaignId];
  return useMutation({
    mutationFn: () =>
      withErrorMessage(
        async () => (await api.post<CampaignPlanShare>(`/campaigns/${campaignId}/plan-shares`)).data,
        'Không tạo được mã QR.'
      ),
    onSuccess: (s) => {
      qc.setQueryData<CampaignPlanShare[]>(key, (old) => [s, ...(old ?? [])]);
    },
  });
};

export const useRevokeCampaignPlanShare = (campaignId: number) => {
  const qc = useQueryClient();
  const key = ['campaignPlanShares', campaignId];
  return useMutation({
    mutationFn: (id: number) =>
      withErrorMessage(
        async () => (await api.delete<CampaignPlanShare>(`/campaign-plan-shares/${id}`)).data,
        'Không thu hồi được mã QR.'
      ),
    onSuccess: (s) => {
      qc.setQueryData<CampaignPlanShare[]>(key, (old) => old?.map((x) => (x.id === s.id ? s : x)));
    },
  });
};
