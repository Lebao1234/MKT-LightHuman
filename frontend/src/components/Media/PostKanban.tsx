import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Eye } from 'lucide-react';
import { Avatar, formatCompactNumber } from './MediaUi';
import { notify } from '../../lib/notify';
import { useSavePost } from '../../hooks/useMedia';
import {
  PLATFORM_LABEL,
  POST_STATUSES,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  POST_TYPE_LABEL,
  type Post,
  type PostStatus,
} from '../../types/media';

/* ==========================================================================
   KANBAN THEO TRẠNG THÁI
   --------------------------------------------------------------------------
   Kéo thả thẻ sang cột khác để đổi trạng thái (HTML5 drag & drop, không thêm
   thư viện). Thẻ của bài mình không được sửa thì không kéo được. Cột "Lưu
   trữ" ẩn mặc định cho đỡ rối, trừ khi đang lọc đúng trạng thái đó.
   ========================================================================== */

const formatShortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) : null;

const KanbanCard: React.FC<{ post: Post; onDragStart: (id: number) => void }> = ({ post, onDragStart }) => {
  const date = post.published_at ?? post.scheduled_at;
  return (
    <Link
      to={`/media/posts/${post.id}`}
      draggable={post.can_edit}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(post.id));
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(post.id);
      }}
      className={`block rounded-control border border-line bg-surface p-3 text-xs shadow-card transition hover:border-line-strong ${
        post.can_edit ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-2xs text-fg-subtle">
        <span>{POST_TYPE_LABEL[post.type]}</span>
        {post.channel && <span>· {PLATFORM_LABEL[post.channel.platform]}</span>}
      </div>
      <p className="line-clamp-3 text-sm font-medium leading-snug text-fg">{post.title}</p>
      {post.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {post.tags.slice(0, 3).map((t) => (
            <span key={t.id} className="rounded-chip bg-raised px-1.5 py-0.5 text-2xs text-fg-subtle">#{t.name}</span>
          ))}
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-2xs text-fg-faint">
        <div className="flex -space-x-1.5">
          {post.owner && <Avatar name={post.owner.name} src={post.owner.avatar_url} size={20} />}
          {post.assignees.slice(0, 3).map((a) => <Avatar key={a.user_id} name={a.user.name} src={a.user.avatar_url} size={20} />)}
        </div>
        <div className="flex items-center gap-2">
          {post.url && (
            // Thẻ là <Link> nên không lồng <a> được: mở tab mới bằng window.open
            <button
              type="button"
              title={`Mở bài trên ${post.channel ? PLATFORM_LABEL[post.channel.platform] : 'nền tảng'}`}
              aria-label="Mở bài trên nền tảng"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (post.url) window.open(post.url, '_blank', 'noopener,noreferrer');
              }}
              className="-m-1 inline-flex items-center gap-0.5 rounded p-1 text-fg-subtle transition hover:bg-raised hover:text-brand-text"
            >
              <ExternalLink className="h-3 w-3" /> Mở
            </button>
          )}
          {post.latest_metric?.views != null && (
            <span className="tnum inline-flex items-center gap-0.5"><Eye className="h-3 w-3" />{formatCompactNumber(post.latest_metric.views)}</span>
          )}
          {date && <span className="tnum">{formatShortDate(date)}</span>}
        </div>
      </div>
    </Link>
  );
};

export const PostKanban: React.FC<{ posts: Post[]; showArchived?: boolean }> = ({ posts, showArchived = false }) => {
  const save = useSavePost();
  const [dragId, setDragId] = useState<number | null>(null);
  const [overStatus, setOverStatus] = useState<PostStatus | null>(null);

  const statuses = POST_STATUSES.filter((s) => showArchived || s !== 'ARCHIVED');

  const drop = async (status: PostStatus) => {
    const post = posts.find((p) => p.id === dragId);
    setDragId(null);
    setOverStatus(null);
    if (!post || post.status === status) return;
    try {
      await save.mutateAsync({ id: post.id, status });
      notify.success(`Đã chuyển “${post.title}” sang ${POST_STATUS_LABEL[status]}.`);
    } catch (err) {
      notify.error(err, 'Không đổi được trạng thái.');
    }
  };

  return (
    <div className="custom-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
      {statuses.map((status) => {
        const items = posts.filter((p) => p.status === status);
        return (
          <section
            key={status}
            onDragOver={(e) => {
              if (dragId === null) return;
              e.preventDefault();
              setOverStatus(status);
            }}
            onDragLeave={() => setOverStatus((s) => (s === status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              drop(status);
            }}
            className={`flex w-[264px] shrink-0 flex-col rounded-card border bg-surface-alt transition ${
              overStatus === status ? 'border-brand' : 'border-line'
            }`}
          >
            <header className="flex items-center gap-2 px-3 py-2.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: POST_STATUS_COLOR[status] }} />
              <span className="text-xs font-semibold text-fg">{POST_STATUS_LABEL[status]}</span>
              <span className="tnum ml-auto text-xs text-fg-faint">{items.length}</span>
            </header>
            <div className="flex min-h-[120px] flex-col gap-2 px-2 pb-2">
              {items.map((p) => <KanbanCard key={p.id} post={p} onDragStart={setDragId} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
};
