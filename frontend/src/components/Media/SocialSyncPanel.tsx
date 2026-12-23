import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { toolbarButton } from '../../constants/ui';
import { hasPermission, isViewerRole } from '../../constants/roles';
import { useAuth } from '../../context/AuthContext';
import { notify } from '../../lib/notify';
import { useRunSocialSync, useSocialSyncStatus, type SyncSummary } from '../../hooks/useSocialSync';
import { formatDate, formatDateTime } from '../../utils/datetime';
import { PLATFORM_LABEL } from '../../types/media';

/* ==========================================================================
   KHỐI "TỰ LẤY SỐ LIỆU" Ở TRANG KÊNH
   --------------------------------------------------------------------------
   Kênh nào đang tự lấy, lần lấy gần nhất, lỗi, token Fanpage sắp hết hạn, và
   nút "Lấy số liệu ngay" cho quản lý (khớp isMediaManager ở backend).
   ========================================================================== */

const WARN_DAYS = 14;

type Alert = { level: 'danger' | 'warn' | 'info'; text: string };

const summaryText = (s: SyncSummary) => {
  const ok = s.results.filter((r) => r.ok);
  const days = ok.reduce((n, r) => n + r.days, 0);
  const posts = ok.reduce((n, r) => n + r.posts, 0);
  return `Đã lấy ${days} ngày số liệu kênh và cập nhật ${posts} bài (${ok.length}/${s.results.length} kênh).`;
};

export const SocialSyncPanel: React.FC = () => {
  const { user } = useAuth();
  const canRun = hasPermission(user, 'media.manage') && !isViewerRole(user?.role);
  // Mốc so hạn token = lúc tải trạng thái (không gọi Date.now() trong lúc render)
  const { data, isLoading, dataUpdatedAt } = useSocialSyncStatus();
  const run = useRunSocialSync();

  if (isLoading || !data) return null;
  // Chưa cấu hình gì: chỉ quản lý cần biết để đi cấu hình
  if (!data.configured && data.channels.length === 0 && !canRun) return null;

  const now = dataUpdatedAt;
  const tokenAlerts = data.facebook_pages.flatMap((p): Alert[] => {
    const name = p.name ?? `Fanpage ${p.page_id}`;
    if (p.token_valid === false) return [{ level: 'danger', text: `Token của “${name}” không còn dùng được — cần tạo lại token rồi cập nhật trên máy chủ.` }];
    if (p.renew_before && Date.parse(p.renew_before) - now < WARN_DAYS * 86_400_000) {
      return [{ level: 'warn', text: `Token của “${name}” cần làm mới trước ${formatDate(p.renew_before)}.` }];
    }
    if (!p.channel) return [{ level: 'info', text: `Fanpage “${name}” đã có token nhưng chưa gắn kênh nào — sửa kênh và chọn ở ô “ID trên nền tảng”.` }];
    return [];
  });

  const handleRun = async () => {
    try {
      const s = await run.mutateAsync();
      const failed = s.results.filter((r) => !r.ok);
      if (failed.length) notify.error(`${summaryText(s)} Lỗi: ${failed.map((r) => `${r.channel_name} — ${r.error}`).join('; ')}`);
      else notify.success(summaryText(s));
    } catch (err) {
      notify.error(err, 'Không lấy được số liệu.');
    }
  };

  return (
    <section className="rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
            <RefreshCw className="h-4 w-4 text-brand" /> Tự lấy số liệu
          </h2>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Facebook & YouTube · máy tự lấy mỗi sáng 7h, số nhập tay luôn được giữ nguyên.
          </p>
        </div>
        {canRun && data.configured && (
          <button type="button" className={toolbarButton} onClick={handleRun} disabled={run.isPending || data.running}>
            {run.isPending || data.running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {run.isPending || data.running ? 'Đang lấy…' : 'Lấy số liệu ngay'}
          </button>
        )}
      </div>

      {!data.configured ? (
        <p className="mt-3 flex items-start gap-2 text-xs text-fg-subtle">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Máy chủ chưa cấu hình khoá Facebook / YouTube — số liệu vẫn nhập tay hoặc nhập file như cũ.
        </p>
      ) : data.channels.length === 0 ? (
        <p className="mt-3 flex items-start gap-2 text-xs text-fg-subtle">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Chưa kênh nào bật tự lấy. Sửa kênh Facebook / YouTube và điền ô “ID trên nền tảng”.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-divider">
          {data.channels.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-medium text-fg">
                {c.name} <span className="font-normal text-fg-faint">· {PLATFORM_LABEL[c.platform]}{!c.is_active && ' · đang tắt'}</span>
              </span>
              {c.sync_error ? (
                <span className="flex min-w-0 items-start gap-1 text-danger"><XCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {c.sync_error}</span>
              ) : c.last_synced_at ? (
                <span className="flex items-center gap-1 text-fg-subtle"><CheckCircle2 className="h-3.5 w-3.5 text-ok" /> Lấy lúc {formatDateTime(c.last_synced_at)}</span>
              ) : (
                <span className="text-fg-faint">Chưa lấy lần nào</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.configured && !data.youtube.configured && data.channels.some((c) => c.platform === 'YOUTUBE') && (
        <p className="mt-2 flex items-start gap-2 text-xs text-warn"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Máy chủ chưa có khoá YouTube API — kênh YouTube chưa tự lấy được.</p>
      )}
      {tokenAlerts.map((a) => (
        <p key={a.text} className={`mt-2 flex items-start gap-2 text-xs ${a.level === 'danger' ? 'text-danger' : a.level === 'warn' ? 'text-warn' : 'text-fg-subtle'}`}>
          {a.level === 'info' ? <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          {a.text}
        </p>
      ))}
    </section>
  );
};
