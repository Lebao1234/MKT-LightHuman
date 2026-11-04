import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { PostFormModal } from '../../components/Media/PostFormModal';
import { NoteTimeline } from '../../components/Media/NoteTimeline';
import { AssigneesPanel, DocumentsPanel, MetricEntryForm } from '../../components/Media/PostPanels';
import { BarTrend } from '../../components/Media/BarTrend';
import { EmptyState, engagementOf, formatNumber, Modal } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { iconButton, primaryButton, toolbarButton } from '../../components/common/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { useDeletePost, useDeletePostMetric, usePost, usePostMetrics } from '../../hooks/useMedia';
import { useTasks } from '../../hooks/useTasks';
import { formatDate, formatDateTime } from '../../utils/datetime';
import { PLATFORM_LABEL, POST_STATUS_COLOR, POST_STATUS_LABEL, POST_TYPE_LABEL } from '../../types/media';
import { TASK_STATUS_LABEL } from '../../types/task';

const Info: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-xs text-fg-subtle">{label}</span>
    <span className="text-sm text-fg">{children}</span>
  </div>
);

const PostDetailPage: React.FC = () => {
  const { id } = useParams();
  const postId = Number(id) || null;
  const navigate = useNavigate();

  const { data: post, isLoading, error } = usePost(postId);
  const { data: metrics = [] } = usePostMetrics(postId);
  const { tasks: myTasks } = useTasks({ scope: 'all', post_id: postId ?? undefined });
  const deletePost = useDeletePost();
  const deleteMetric = useDeletePostMetric();

  const [editing, setEditing] = useState(false);
  const [addingMetric, setAddingMetric] = useState(false);

  if (isLoading) {
    return (
      <AppLayout>
        <div className="flex flex-col gap-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-24 w-full" />)}</div>
      </AppLayout>
    );
  }

  if (!post) {
    return (
      <AppLayout>
        <EmptyState
          title="Không tìm thấy bài đăng"
          description={error instanceof Error ? error.message : 'Bài có thể đã bị xoá.'}
          action={<Link to="/media/posts" className={toolbarButton}>Về danh sách bài đăng</Link>}
        />
      </AppLayout>
    );
  }

  const latest = post.latest_metric;
  const points = metrics.map((m) => ({
    key: String(m.id),
    label: new Date(m.captured_at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
    title: formatDateTime(m.captured_at),
    value: m.views ?? 0,
    detail: `${formatNumber(m.views)} lượt xem · ${formatNumber(engagementOf(m))} tương tác`,
  }));

  const remove = async () => {
    if (!(await confirmDialog({ title: 'Xoá bài đăng?', message: 'Ghi chú, số liệu và tệp đính kèm của bài cũng bị xoá.', danger: true, confirmLabel: 'Xoá bài' }))) return;
    try {
      await deletePost.mutateAsync(post.id);
      notify.success('Đã xoá bài đăng.');
      navigate('/media/posts');
    } catch (err) {
      notify.error(err, 'Không xoá được bài đăng.');
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        {/* Đầu trang */}
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" onClick={() => navigate(-1)} className={iconButton} aria-label="Quay lại">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
              <span>{POST_TYPE_LABEL[post.type]}</span>
              <StatusBadge label={POST_STATUS_LABEL[post.status]} color={POST_STATUS_COLOR[post.status]} />
              {post.tags.map((t) => (
                <Link key={t.id} to={`/media/posts?tag=${encodeURIComponent(t.name)}`} className="hover:text-fg">#{t.name}</Link>
              ))}
            </div>
            <h1 className="mt-1.5 text-title font-semibold text-fg">{post.title}</h1>
          </div>
          <div className="flex gap-2">
            {post.url && (
              <a href={post.url} target="_blank" rel="noopener noreferrer" className={toolbarButton}>
                <ExternalLink className="h-3.5 w-3.5" /> Mở bài
              </a>
            )}
            {post.can_edit && (
              <button type="button" className={toolbarButton} onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" /> Sửa
              </button>
            )}
            {post.can_delete && (
              <button type="button" className={`${toolbarButton} hover:text-danger`} onClick={remove}>
                <Trash2 className="h-3.5 w-3.5" /> Xoá
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            {/* Số liệu */}
            <Panel
              title="Hiệu quả"
              subtitle={latest ? `Cập nhật ${formatDateTime(latest.captured_at)}` : 'Chưa có số liệu'}
              actions={post.can_edit ? <button type="button" className={primaryButton} onClick={() => setAddingMetric(true)}>Nhập số liệu</button> : null}
            >
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  ['Lượt xem', latest?.views],
                  ['Tương tác', engagementOf(latest)],
                  ['Tiếp cận', latest?.reach],
                  ['Chia sẻ', latest?.shares],
                ].map(([label, value]) => (
                  <div key={label as string} className="flex flex-col">
                    <span className="text-xs text-fg-subtle">{label}</span>
                    <span className="tnum text-kpi font-semibold text-fg">{formatNumber(value as number | null | undefined)}</span>
                  </div>
                ))}
              </div>
              {metrics.length > 1 && (
                <div className="mt-5 border-t border-divider pt-4">
                  <p className="mb-2 text-xs font-medium text-fg-subtle">Lượt xem qua các lần ghi nhận</p>
                  <BarTrend points={points} height={200} />
                </div>
              )}
              {metrics.length > 0 && (
                <details className="mt-4 border-t border-divider pt-3 text-xs">
                  <summary className="cursor-pointer text-fg-subtle hover:text-fg">Xem {metrics.length} lần ghi nhận</summary>
                  <table className="tnum mt-2 w-full text-left">
                    <thead className="text-fg-subtle">
                      <tr>
                        <th className="py-1 font-medium">Thời điểm</th>
                        <th className="py-1 text-right font-medium">Xem</th>
                        <th className="py-1 text-right font-medium">Thích</th>
                        <th className="py-1 text-right font-medium">B.luận</th>
                        <th className="py-1 text-right font-medium">Chia sẻ</th>
                        <th className="py-1 font-medium">Nguồn</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="text-fg-body">
                      {[...metrics].reverse().map((m) => (
                        <tr key={m.id} className="border-t border-divider">
                          <td className="py-1.5">{formatDateTime(m.captured_at)}</td>
                          <td className="py-1.5 text-right">{formatNumber(m.views)}</td>
                          <td className="py-1.5 text-right">{formatNumber(m.likes)}</td>
                          <td className="py-1.5 text-right">{formatNumber(m.comments)}</td>
                          <td className="py-1.5 text-right">{formatNumber(m.shares)}</td>
                          <td className="py-1.5 text-fg-subtle">{m.source === 'CSV' ? 'CSV' : m.source === 'API' ? 'API' : 'Nhập tay'}</td>
                          <td className="py-1.5 text-right">
                            {post.can_edit && (
                              <button
                                type="button"
                                aria-label="Xoá lần ghi nhận"
                                className="text-fg-faint hover:text-danger"
                                onClick={async () => {
                                  if (!(await confirmDialog({ title: 'Xoá lần ghi nhận này?', danger: true, confirmLabel: 'Xoá' }))) return;
                                  try {
                                    await deleteMetric.mutateAsync(m.id);
                                  } catch (err) {
                                    notify.error(err, 'Không xoá được số liệu.');
                                  }
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </Panel>

            {/* Thông tin */}
            <Panel title="Thông tin">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Info label="Kênh">{post.channel ? `${post.channel.name} · ${PLATFORM_LABEL[post.channel.platform]}` : '—'}</Info>
                <Info label="Chiến dịch">
                  {post.campaign ? <Link to={`/media/campaigns?id=${post.campaign.id}`} className="hover:text-brand-text">{post.campaign.name}</Link> : '—'}
                </Info>
                <Info label="Phụ trách">{post.owner?.name ?? '—'}</Info>
                <Info label="Lịch đăng">{post.scheduled_at ? formatDateTime(post.scheduled_at) : '—'}</Info>
                <Info label="Đã đăng">{post.published_at ? formatDateTime(post.published_at) : '—'}</Info>
                <Info label="Tạo lúc">{formatDate(post.created_at)}</Info>
              </div>
              {post.content && (
                <div className="mt-4 border-t border-divider pt-4">
                  <span className="text-xs text-fg-subtle">Nội dung / kịch bản</span>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-fg-body">{post.content}</p>
                </div>
              )}
            </Panel>

            <NoteTimeline target={{ post_id: post.id }} />
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            {post.thumbnail_url && (
              <img src={post.thumbnail_url} alt="" className="w-full rounded-card border border-line object-cover" />
            )}
            <AssigneesPanel post={post} />
            <DocumentsPanel post={post} />
            <Panel
              title="Việc của tôi với bài này"
              subtitle="Công việc là danh sách cá nhân: mỗi người chỉ thấy việc của mình."
              actions={<Link to="/tasks" className={toolbarButton}><CalendarCheck className="h-3.5 w-3.5" /> Mở công việc</Link>}
            >
              {myTasks.length === 0 ? (
                <p className="text-xs text-fg-faint">Chưa có việc nào gắn với bài này.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-divider">
                  {myTasks.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 truncate text-fg">{t.title}</span>
                      <span className="shrink-0 text-xs text-fg-subtle">{TASK_STATUS_LABEL[t.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </div>

      {editing && <PostFormModal post={post} onClose={() => setEditing(false)} />}
      {addingMetric && (
        <Modal title="Nhập số liệu" onClose={() => setAddingMetric(false)} width="lg">
          <MetricEntryForm postId={post.id} onDone={() => setAddingMetric(false)} />
        </Modal>
      )}
    </AppLayout>
  );
};

export default PostDetailPage;
