import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { withErrorMessage } from '../lib/errors';
import type { Platform } from '../types/media';

/* ==========================================================================
   TỰ LẤY SỐ LIỆU FACEBOOK / YOUTUBE
   --------------------------------------------------------------------------
   Máy chủ tự lấy mỗi sáng 7h; quản lý bấm "Lấy số liệu ngay" khi cần. API
   không bao giờ trả token / khoá — chỉ ID trang, tên, tình trạng và hạn.
   ========================================================================== */

export interface ChannelSyncResult {
  channel_id: number;
  channel_name: string;
  platform: Platform;
  ok: boolean;
  days: number;
  posts: number;
  unmatched: number;
  error?: string;
  note?: string;
}

export interface SyncSummary {
  started_at: string;
  finished_at: string;
  trigger: 'job' | 'manual';
  results: ChannelSyncResult[];
}

export interface FacebookPageStatus {
  page_id: string;
  name: string | null;
  /** null = chưa kiểm tra được lúc này */
  token_valid: boolean | null;
  token_error: string | null;
  expires_at: string | null;
  data_access_expires_at: string | null;
  /** Mốc phải tạo lại token sớm nhất */
  renew_before: string | null;
  channel: { id: number; name: string } | null;
}

export interface SocialSyncStatus {
  configured: boolean;
  running: boolean;
  last_run: SyncSummary | null;
  youtube: { configured: boolean };
  facebook_pages: FacebookPageStatus[];
  facebook_pages_configured: number;
  channels: Array<{
    id: number;
    name: string;
    platform: Platform;
    external_id: string;
    is_active: boolean;
    last_synced_at: string | null;
    sync_error: string | null;
  }>;
}

export const useSocialSyncStatus = (enabled = true) =>
  useQuery({
    queryKey: ['socialSyncStatus'],
    enabled,
    staleTime: 60_000,
    queryFn: () =>
      withErrorMessage(async () => (await api.get<SocialSyncStatus>('/social-sync/status')).data, 'Không tải được trạng thái tự lấy số liệu.'),
  });

export const useRunSocialSync = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      withErrorMessage(async () => (await api.post<SyncSummary>('/social-sync/run')).data, 'Không lấy được số liệu.'),
    // Số mới đổ vào số liệu kênh, số liệu bài và mọi báo cáo
    onSettled: () =>
      Promise.all(
        ['socialSyncStatus', 'channels', 'channelMetrics', 'channelSummary', 'postMetrics', 'posts', 'mediaOverview', 'monthlyOverview', 'kpis']
          .map((k) => qc.invalidateQueries({ queryKey: [k] })),
      ),
  });
};
