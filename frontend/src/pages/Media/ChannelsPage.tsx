import React, { useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { isManagerRole } from '../../constants/roles';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { ChannelFormModal } from '../../components/Media/ChannelFormModal';
import { SocialSyncPanel } from '../../components/Media/SocialSyncPanel';
import { EmptyState, formatCompactNumber } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { pageTitle, primaryButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { useAuth } from '../../context/AuthContext';
import { useChannels, useDeleteChannel } from '../../hooks/useMedia';
import { formatDate, formatDateTime } from '../../utils/datetime';
import { PLATFORM_LABEL, type Channel } from '../../types/media';

const ChannelsPage: React.FC = () => {
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const { data: channels = [], isLoading } = useChannels();
  const remove = useDeleteChannel();
  const [editing, setEditing] = useState<Channel | null | 'new'>(null);

  const canEdit = (c: Channel) => isManagerRole(user?.role) || c.owner_id === user?.id;

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Kênh truyền thông</h1>
            <p className="mt-1 text-sm text-fg-subtle">Fanpage, TikTok, YouTube, website… mà LightHuman đang vận hành.</p>
          </div>
          {!readOnly && <button type="button" className={primaryButton} onClick={() => setEditing('new')}><Plus className="h-3.5 w-3.5" /> Thêm kênh</button>}
        </div>

        <SocialSyncPanel />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-36" />)}</div>
        ) : channels.length === 0 ? (
          <EmptyState title="Chưa có kênh nào" description="Thêm kênh trước để gắn bài đăng và nhập số liệu follower." action={readOnly ? undefined : <button className={primaryButton} onClick={() => setEditing('new')}><Plus className="h-3.5 w-3.5" /> Thêm kênh</button>} />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {channels.map((c) => (
              <article key={c.id} className={`flex flex-col rounded-card border border-line bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-line-strong motion-reduce:hover:translate-y-0 ${c.is_active ? '' : 'opacity-60 hover:opacity-90'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-fg-subtle">{PLATFORM_LABEL[c.platform]}</span>
                    <h2 className="truncate text-md font-semibold text-fg">{c.name}</h2>
                    {c.handle && <p className="truncate text-xs text-fg-subtle">{c.handle}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {!c.is_active && <StatusBadge label="Ngừng hoạt động" color="#a3a9b3" />}
                    {c.external_id && (c.sync_error ? (
                      <span title={c.sync_error} className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 text-2xs font-medium text-danger">
                        <AlertTriangle className="h-3 w-3" /> Lỗi tự lấy
                      </span>
                    ) : (
                      <span
                        title={c.last_synced_at ? `Máy tự lấy số liệu · lần gần nhất ${formatDateTime(c.last_synced_at)}` : 'Máy tự lấy số liệu mỗi sáng 7h'}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-2xs font-medium text-brand-text"
                      >
                        <RefreshCw className="h-3 w-3" /> Tự động
                      </span>
                    ))}
                  </div>
                </div>

                <div className="tnum mt-4 grid grid-cols-2 gap-3 border-t border-divider pt-3">
                  <div>
                    <span className="text-xs text-fg-subtle">Người theo dõi</span>
                    <div className="text-lg font-semibold text-fg">{c.latest_followers != null ? formatCompactNumber(c.latest_followers) : '—'}</div>
                    {c.latest_metric_date && <span className="text-2xs text-fg-faint">ngày {formatDate(c.latest_metric_date)}</span>}
                  </div>
                  <div>
                    <span className="text-xs text-fg-subtle">Bài đăng</span>
                    <div className="text-lg font-semibold text-fg">{c._count?.posts ?? 0}</div>
                    <Link to={`/media/posts?channel_id=${c.id}`} className="text-2xs text-fg-faint hover:text-fg">Xem bài →</Link>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-divider pt-3 text-xs">
                  <span className="min-w-0 flex-1 truncate text-fg-subtle">{c.owner?.name ? `Phụ trách: ${c.owner.name}` : 'Chưa có người phụ trách'}</span>
                  {c.url && (
                    <a href={c.url} target="_blank" rel="noopener noreferrer" aria-label="Mở kênh" className="rounded p-2 text-fg-faint hover:bg-raised hover:text-fg"><ExternalLink className="h-4 w-4" /></a>
                  )}
                  {canEdit(c) && (
                    <>
                      <button type="button" aria-label="Sửa kênh" onClick={() => setEditing(c)} className="rounded p-2 text-fg-faint hover:bg-raised hover:text-fg"><Pencil className="h-4 w-4" /></button>
                      <button
                        type="button"
                        aria-label="Xoá kênh"
                        className="rounded p-2 text-fg-faint hover:bg-danger/10 hover:text-danger"
                        onClick={async () => {
                          if (!(await confirmDialog({ title: `Xoá kênh “${c.name}”?`, message: 'Bài đăng được giữ lại nhưng bỏ liên kết kênh; số liệu follower của kênh bị xoá.', danger: true, confirmLabel: 'Xoá' }))) return;
                          try {
                            await remove.mutateAsync(c.id);
                            notify.success('Đã xoá kênh.');
                          } catch (err) {
                            notify.error(err, 'Không xoá được kênh.');
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {editing && <ChannelFormModal channel={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </AppLayout>
  );
};

export default ChannelsPage;
