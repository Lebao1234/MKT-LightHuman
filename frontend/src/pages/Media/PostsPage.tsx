import React, { useMemo, useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Columns3, ExternalLink, List, NotebookPen, Plus, Search } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { PostFormModal } from '../../components/Media/PostFormModal';
import { PostKanban } from '../../components/Media/PostKanban';
import { PostCalendar } from '../../components/Media/PostCalendar';
import { Avatar, ChannelOptions, EmptyState, engagementOf, formatCompactNumber } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { pageTitle, primaryButton, toolbarButton, toolbarSearch, toolbarSelect } from '../../constants/ui';
import { Pagination } from '../../components/ui/pagination';
import { EmptyCell, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useCampaigns, useChannels, usePosts, useTags, type PostFilters } from '../../hooks/useMedia';
import { useBulkDelete } from '../../hooks/useBulkDelete';
import { BulkActionBar, SelectAllCheckbox, SelectCheckbox } from '../../components/Table/BulkSelect';
import { useRowSelection } from '../../hooks/useRowSelection';
import { formatDate } from '../../utils/datetime';
import {
  PLATFORM_LABEL,
  POST_STATUSES,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  POST_TYPES,
  POST_TYPE_LABEL,
  type PostStatus,
  type PostType,
} from '../../types/media';

/* ==========================================================================
   DANH SÁCH BÀI ĐĂNG
   --------------------------------------------------------------------------
   Một trang cho mọi loại nội dung (bài viết, video, reel…): lọc loại bằng
   ô "Loại". Bộ lọc nằm trên URL để gửi link cho đồng nghiệp là thấy
   đúng danh sách đang xem.
   ========================================================================== */

type ViewMode = 'table' | 'kanban' | 'calendar';

const VIEW_KEY = 'lh_posts_view';
const isViewMode = (v: string | null): v is ViewMode => v === 'table' || v === 'kanban' || v === 'calendar';
const readView = (): ViewMode => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return isViewMode(v) ? v : 'table';
  } catch {
    return 'table';
  }
};

const PostsPage: React.FC = () => {
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('view');
  const [savedView, setSavedView] = useState<ViewMode>(readView);
  const view: ViewMode = isViewMode(viewParam) ? viewParam : savedView;
  const [creating, setCreating] = useState(false);
  const [createAt, setCreateAt] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(params.get('search') ?? '');

  const { data: channels = [] } = useChannels();
  const { data: campaigns } = useCampaigns({ limit: 200 });
  const { data: tags = [] } = useTags();

  const typeParam = params.get('type') as PostType | null;
  const statusParam = params.get('status') as PostStatus | null;
  const page = Number(params.get('page') ?? 1);

  const filters: PostFilters = {
    page: view === 'kanban' ? 1 : page,
    limit: view === 'kanban' ? 500 : 20,
    type: typeParam ? [typeParam] : undefined,
    status: statusParam ? [statusParam] : undefined,
    channel_id: params.get('channel_id') ? Number(params.get('channel_id')) : '',
    campaign_id: params.get('campaign_id') ? Number(params.get('campaign_id')) : '',
    tag: params.get('tag') ?? undefined,
    mine: params.get('mine') === 'true',
    search: params.get('search') ?? undefined,
    sort: (params.get('sort') as PostFilters['sort']) ?? 'newest',
  };

  // Lịch tự tải theo khoảng ngày đang xem; danh sách phân trang chỉ cần cho bảng/kanban
  const { data, isLoading, isPlaceholderData } = usePosts(filters, { enabled: view !== 'calendar' });
  const posts = useMemo(() => data?.data ?? [], [data]);

  // Chỉ những bài mình được xoá mới chọn được — backend vẫn kiểm tra lại từng bài.
  const deletableIds = useMemo(() => posts.filter((p) => p.can_delete).map((p) => p.id), [posts]);
  const selection = useRowSelection(deletableIds);
  const bulkDelete = useBulkDelete({
    path: '/posts/bulk-delete',
    noun: 'bài đăng',
    invalidate: ['posts', 'campaigns'],
    confirmMessage: 'Tệp đính kèm, số liệu và ghi chú của các bài này cũng bị xoá. Thao tác này không thể hoàn tác.',
  });

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const changeView = (mode: ViewMode) => {
    setSavedView(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      /* chế độ riêng tư: bỏ qua */
    }
    const next = new URLSearchParams(params);
    if (mode === 'calendar') next.set('view', 'calendar');
    else next.delete('view');
    next.delete('page');
    setParams(next, { replace: true });
  };

  const openCreate = (scheduledAt: string | null = null) => {
    setCreateAt(scheduledAt);
    setCreating(true);
  };

  const viewButton = (active: boolean) =>
    `flex cursor-pointer items-center gap-1 rounded-chip px-2.5 text-xs transition ${active ? 'bg-raised font-medium text-fg' : 'text-fg-subtle hover:bg-raised/60 hover:text-fg'}`;

  const hint =
    view === 'calendar' ? 'kéo bài sang ngày khác để dời lịch đăng'
    : view === 'kanban' ? 'kéo thẻ sang cột khác để đổi trạng thái'
    : 'kéo thẻ trên bảng kanban để đổi trạng thái';

  const typeOptions = POST_TYPES;
  const title = view === 'calendar' ? 'Lịch nội dung' : 'Bài đăng';

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>{title}</h1>
            <p className="mt-1 text-sm text-fg-subtle">
              {view === 'calendar' ? 'Bài nằm ở ngày đăng dự kiến, bài đã đăng nằm ở ngày đăng thật' : data ? `${data.total.toLocaleString('vi-VN')} nội dung` : 'Đang tải…'} · {hint}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="flex h-9 rounded-control border border-line bg-surface p-0.5" role="group" aria-label="Kiểu hiển thị">
              <button type="button" onClick={() => changeView('table')} aria-pressed={view === 'table'} className={viewButton(view === 'table')}>
                <List className="h-3.5 w-3.5" /> Bảng
              </button>
              <button type="button" onClick={() => changeView('kanban')} aria-pressed={view === 'kanban'} className={viewButton(view === 'kanban')}>
                <Columns3 className="h-3.5 w-3.5" /> Kanban
              </button>
              <button type="button" onClick={() => changeView('calendar')} aria-pressed={view === 'calendar'} className={viewButton(view === 'calendar')}>
                <CalendarDays className="h-3.5 w-3.5" /> Lịch
              </button>
            </div>
            <Link to="/media/posts/notebook" className={toolbarButton} title="Ghi nhanh các bài đã đăng của từng kênh như viết Word">
              <NotebookPen className="h-3.5 w-3.5" /> Sổ bài đăng
            </Link>
            {!readOnly && (
              <button type="button" className={primaryButton} onClick={() => openCreate()}>
                <Plus className="h-3.5 w-3.5" /> Tạo bài đăng
              </button>
            )}
          </div>
        </div>

        {/* Bộ lọc */}
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="relative w-full sm:w-64"
            onSubmit={(e) => {
              e.preventDefault();
              setParam('search', searchDraft.trim());
            }}
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
            <input className={toolbarSearch} value={searchDraft} onChange={(e) => setSearchDraft(e.target.value)} onBlur={() => setParam('search', searchDraft.trim())} placeholder="Tìm tiêu đề, nội dung…" aria-label="Tìm bài đăng" />
          </form>

          <select className={toolbarSelect} value={typeParam ?? ''} onChange={(e) => setParam('type', e.target.value)} aria-label="Loại nội dung">
            <option value="">Mọi loại</option>
            {typeOptions.map((t) => <option key={t} value={t}>{POST_TYPE_LABEL[t]}</option>)}
          </select>

          {view === 'table' && (
            <select className={toolbarSelect} value={statusParam ?? ''} onChange={(e) => setParam('status', e.target.value)} aria-label="Trạng thái">
              <option value="">Mọi trạng thái</option>
              {POST_STATUSES.map((s) => <option key={s} value={s}>{POST_STATUS_LABEL[s]}</option>)}
            </select>
          )}

          <select className={toolbarSelect} value={params.get('channel_id') ?? ''} onChange={(e) => setParam('channel_id', e.target.value)} aria-label="Kênh">
            <option value="">Mọi kênh</option>
            <ChannelOptions channels={channels} />
          </select>

          <select className={toolbarSelect} value={params.get('campaign_id') ?? ''} onChange={(e) => setParam('campaign_id', e.target.value)} aria-label="Chiến dịch">
            <option value="">Mọi chiến dịch</option>
            {(campaigns?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          {tags.length > 0 && (
            <select className={toolbarSelect} value={params.get('tag') ?? ''} onChange={(e) => setParam('tag', e.target.value)} aria-label="Tag">
              <option value="">Mọi tag</option>
              {tags.map((t) => <option key={t.id} value={t.name}>#{t.name}</option>)}
            </select>
          )}

          {view === 'table' && (
            <select className={toolbarSelect} value={filters.sort} onChange={(e) => setParam('sort', e.target.value)} aria-label="Sắp xếp">
              <option value="newest">Mới tạo</option>
              <option value="published">Mới đăng</option>
              <option value="scheduled">Lịch đăng sắp tới</option>
              <option value="views">Nhiều lượt xem</option>
            </select>
          )}

          <label className={`${toolbarButton} select-none`}>
            <input type="checkbox" className="accent-[var(--color-brand)]" checked={filters.mine ?? false} onChange={(e) => setParam('mine', e.target.checked ? 'true' : '')} />
            Việc của tôi
          </label>
        </div>

        {view === 'calendar' ? (
          <PostCalendar
            filters={{
              type: filters.type,
              channel_id: filters.channel_id,
              campaign_id: filters.campaign_id,
              tag: filters.tag,
              mine: filters.mine,
              search: filters.search,
            }}
            readOnly={readOnly}
            onCreateAt={openCreate}
          />
        ) : isLoading ? (
          <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 w-full" />)}</div>
        ) : posts.length === 0 ? (
          <EmptyState
            title="Chưa có nội dung nào khớp bộ lọc"
            description="Thử bỏ bớt bộ lọc, hoặc tạo bài mới từ một ý tưởng."
            action={readOnly ? undefined : <button type="button" className={primaryButton} onClick={() => openCreate()}><Plus className="h-3.5 w-3.5" /> Tạo nội dung</button>}
          />
        ) : view === 'kanban' ? (
          <div className={isPlaceholderData ? 'opacity-60' : ''}>
            <PostKanban posts={posts} showArchived={statusParam === 'ARCHIVED'} />
          </div>
        ) : (
          <div className={`flex flex-col gap-3 ${isPlaceholderData ? 'opacity-60' : ''}`}>
            <BulkActionBar
              count={selection.selectedIds.length}
              noun="bài đăng"
              busy={bulkDelete.isPending}
              onClear={selection.clear}
              onDelete={async () => { if (await bulkDelete.run(selection.selectedIds)) selection.clear(); }}
            />
            <TableContainer>
              {/* Bảng gọn: ô thấp hơn, chữ 13px, không còn cột Chiến dịch riêng (đưa xuống dòng phụ) */}
              <Table className="[--table-edge:14px] [&_td]:py-2 [&_td]:text-[13px] [&_th]:h-9">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pr-0"><SelectAllCheckbox selection={selection} disabled={deletableIds.length === 0} /></TableHead>
                    <TableHead>Nội dung</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Ngày đăng</TableHead>
                    <TableHead>Kênh</TableHead>
                    <TableHead>Người làm</TableHead>
                    <TableHead>Link</TableHead>
                    <TableHead className="text-right" title="Lượt xem · Tương tác">Xem · T.tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {posts.map((p) => (
                    <TableRow key={p.id} data-state={selection.isSelected(p.id) ? 'selected' : undefined}>
                      <TableCell className="w-10 pr-0">
                        <SelectCheckbox
                          checked={selection.isSelected(p.id)}
                          onChange={() => selection.toggle(p.id)}
                          disabled={!p.can_delete}
                          label={`Chọn "${p.title}"`}
                        />
                      </TableCell>
                      <TableCell className="max-w-[360px]">
                        <Link to={`/media/posts/${p.id}`} className="block truncate font-medium text-fg hover:text-brand-text">{p.title}</Link>
                        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-fg-subtle">
                          <span className="shrink-0">{POST_TYPE_LABEL[p.type]}</span>
                          {p.campaign && (
                            <Link to={`/media/campaigns?id=${p.campaign.id}`} className="min-w-0 truncate hover:text-brand-text" title={`Chiến dịch: ${p.campaign.name}`}>
                              · {p.campaign.name}
                            </Link>
                          )}
                          {p.tags.slice(0, 2).map((t) => <span key={t.id}>#{t.name}</span>)}
                        </div>
                      </TableCell>
                      <TableCell><StatusBadge label={POST_STATUS_LABEL[p.status]} color={POST_STATUS_COLOR[p.status]} /></TableCell>
                      <TableCell className="tnum whitespace-nowrap">
                        {p.published_at ? formatDate(p.published_at) : p.scheduled_at ? <span className="text-fg-subtle">Lịch {formatDate(p.scheduled_at)}</span> : <EmptyCell />}
                      </TableCell>
                      <TableCell className="max-w-[200px]">
                        {p.channel ? (
                          <div className="min-w-0 leading-tight" title={`${p.channel.name} (${PLATFORM_LABEL[p.channel.platform]})`}>
                            <div className="truncate">{p.channel.name}</div>
                            <div className="text-xs text-fg-faint">{PLATFORM_LABEL[p.channel.platform]}</div>
                          </div>
                        ) : <EmptyCell />}
                      </TableCell>
                      <TableCell>
                        <div className="flex -space-x-1.5">
                          {p.owner && <Avatar name={p.owner.name} src={p.owner.avatar_url} />}
                          {p.assignees.slice(0, 3).map((a) => <Avatar key={a.user_id} name={a.user.name} src={a.user.avatar_url} />)}
                        </div>
                      </TableCell>
                      <TableCell>
                        {p.url ? (
                          <a
                            href={p.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={p.url}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-chip border border-line px-2 py-1 text-xs font-medium text-fg-muted transition hover:border-brand hover:text-brand-text"
                          >
                            <ExternalLink className="h-3 w-3" /> Mở bài
                          </a>
                        ) : <EmptyCell />}
                      </TableCell>
                      <TableCell className="tnum whitespace-nowrap text-right">
                        {p.latest_metric ? (
                          <>
                            {p.latest_metric.views != null ? formatCompactNumber(p.latest_metric.views) : '—'}
                            <span className="text-fg-faint"> · </span>
                            <span className="text-fg-muted">{formatCompactNumber(engagementOf(p.latest_metric))}</span>
                          </>
                        ) : <EmptyCell />}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {(data?.totalPages ?? 1) > 1 && (
              <Pagination className="justify-end" page={page} totalPages={data?.totalPages ?? 1} onPageChange={(p) => setParam('page', String(p))} />
            )}
          </div>
        )}
      </div>

      {creating && (
        <PostFormModal
          defaults={{ type: typeParam ?? undefined, scheduled_at: createAt }}
          onClose={() => setCreating(false)}
        />
      )}
    </AppLayout>
  );
};

export default PostsPage;
