import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { NotebookWorkspace } from '../../components/Media/notebook/NotebookWorkspace';
import { iconButton, pageTitle, toolbarButton } from '../../constants/ui';
import { useChannels } from '../../hooks/useMedia';
import { useChannelDocument, useChannelDocuments } from '../../hooks/usePostNotebook';
import { PLATFORM_LABEL, type Channel, type Platform } from '../../types/media';

/* ==========================================================================
   SỔ BÀI ĐĂNG
   --------------------------------------------------------------------------
   Mỗi kênh một trang văn bản cho mỗi tháng — ghi nhanh các bài đã đăng như
   viết Word, app tự nhận ra từng bài và đồng bộ sang danh sách Bài đăng.
   Kênh và tháng nằm trên URL để gửi link là mở đúng trang.
   ========================================================================== */

const PLATFORM_ORDER: Platform[] = ['FACEBOOK', 'LINKEDIN', 'YOUTUBE', 'TIKTOK', 'INSTAGRAM', 'THREADS', 'ZALO', 'WEBSITE', 'OTHER'];

const PLATFORM_DOT: Partial<Record<Platform, string>> = {
  FACEBOOK: 'bg-[#1877f2]',
  LINKEDIN: 'bg-[#0a66c2]',
  YOUTUBE: 'bg-[#ff0033]',
  TIKTOK: 'bg-fg',
  INSTAGRAM: 'bg-[#e1306c]',
  THREADS: 'bg-fg-muted',
  ZALO: 'bg-[#0068ff]',
};

const LAST_CHANNEL_KEY = 'lh_notebook_channel';

const parseMonth = (raw: string | null) => {
  const m = raw?.match(/^(\d{4})-(\d{1,2})$/);
  const now = new Date();
  if (!m) return { year: now.getFullYear(), month: now.getMonth() + 1 };
  const month = Math.min(12, Math.max(1, Number(m[2])));
  return { year: Number(m[1]), month };
};

const shift = ({ year, month }: { year: number; month: number }, delta: number) => {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
};

const PostNotebookPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const { year, month } = parseMonth(params.get('month'));
  const [reloadKey, setReloadKey] = useState(0);

  const { data: allChannels = [], isLoading: channelsLoading } = useChannels();
  const channels = useMemo(
    () =>
      allChannels
        .filter((c) => c.is_active)
        .sort((a, b) => PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(b.platform) || a.name.localeCompare(b.name, 'vi')),
    [allChannels],
  );
  const { data: docs = [] } = useChannelDocuments(year, month);
  const countByChannel = useMemo(() => new Map(docs.map((d) => [d.channel_id, d.post_count])), [docs]);

  const requested = Number(params.get('channel')) || Number(localStorage.getItem(LAST_CHANNEL_KEY)) || null;
  const channel: Channel | undefined =
    channels.find((c) => c.id === requested) ?? channels.find((c) => countByChannel.has(c.id)) ?? channels[0];

  useEffect(() => {
    if (channel) {
      try {
        localStorage.setItem(LAST_CHANNEL_KEY, String(channel.id));
      } catch {
        /* chế độ riêng tư: bỏ qua */
      }
    }
  }, [channel]);

  const docQuery = useChannelDocument(channel?.id ?? null, year, month);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };
  const goMonth = (m: { year: number; month: number }) => setParam({ month: `${m.year}-${String(m.month).padStart(2, '0')}` });

  const now = new Date();
  const isCurrent = now.getFullYear() === year && now.getMonth() + 1 === month;

  const reload = () => {
    if (!channel) return;
    void docQuery.refetch().then(() => setReloadKey((k) => k + 1));
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link to="/media/posts" className="mb-1 inline-flex items-center gap-1 text-[12px] text-fg-subtle transition hover:text-fg">
              <ArrowLeft className="h-3.5 w-3.5" /> Danh sách bài đăng
            </Link>
            <h1 className={pageTitle}>Sổ bài đăng</h1>
            <p className="mt-1 text-sm text-fg-subtle">Ghi bài đã đăng như viết Word — app tự nhận ra từng bài và đồng bộ sang Bài đăng.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={iconButton} aria-label="Tháng trước" onClick={() => goMonth(shift({ year, month }, -1))}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tnum min-w-[8.5rem] text-center text-md font-semibold text-fg">Tháng {month}/{year}</span>
            <button type="button" className={iconButton} aria-label="Tháng sau" disabled={isCurrent} onClick={() => goMonth(shift({ year, month }, 1))}>
              <ChevronRight className="h-4 w-4" />
            </button>
            {!isCurrent && (
              <button type="button" className={`${toolbarButton} ml-1`} onClick={() => goMonth({ year: now.getFullYear(), month: now.getMonth() + 1 })}>
                Về tháng này
              </button>
            )}
          </div>
        </div>

        {/* Tab kênh */}
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Kênh">
          {channels.map((c) => {
            const selected = c.id === channel?.id;
            const count = countByChannel.get(c.id);
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setParam({ channel: String(c.id) })}
                title={`${PLATFORM_LABEL[c.platform]} · ${c.name}`}
                className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] transition ${
                  selected
                    ? 'border-brand bg-brand font-medium text-white shadow-sm'
                    : 'border-line bg-surface text-fg-body hover:border-line-strong hover:text-fg'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${PLATFORM_DOT[c.platform] ?? 'bg-fg-faint'} ${selected ? 'ring-2 ring-white/70' : ''}`} />
                <span className="max-w-[16rem] truncate">{c.name}</span>
                <span className={`text-[11px] ${selected ? 'text-white/75' : 'text-fg-faint'}`}>{PLATFORM_LABEL[c.platform]}</span>
                {count !== undefined && (
                  <span className={`tnum rounded-full px-1.5 text-[11px] ${selected ? 'bg-white/20 text-white' : 'bg-surface-alt text-fg-muted'}`}>{count}</span>
                )}
              </button>
            );
          })}
        </div>

        {channelsLoading || (channel && docQuery.isLoading) ? (
          <div className="flex h-64 items-center justify-center text-fg-subtle">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !channel ? (
          <div className="rounded-2xl border border-dashed border-line px-6 py-16 text-center text-sm text-fg-subtle">
            Chưa có kênh nào đang hoạt động. Thêm kênh ở trang{' '}
            <Link to="/media/channels" className="font-medium text-brand-text hover:underline">Kênh truyền thông</Link>.
          </div>
        ) : docQuery.isError || !docQuery.data ? (
          <div className="rounded-2xl border border-danger/30 bg-danger/5 px-6 py-10 text-center text-sm text-danger">
            {docQuery.error?.message ?? 'Không tải được văn bản.'}{' '}
            <button type="button" className="font-medium underline" onClick={() => void docQuery.refetch()}>Thử lại</button>
          </div>
        ) : (
          <NotebookWorkspace
            key={`${channel.id}-${year}-${month}-${reloadKey}`}
            channel={channel}
            year={year}
            month={month}
            doc={docQuery.data}
            onReload={reload}
          />
        )}
      </div>
    </AppLayout>
  );
};

export default PostNotebookPage;
