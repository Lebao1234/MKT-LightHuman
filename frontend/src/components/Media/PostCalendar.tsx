import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Modal } from './MediaUi';
import { notify } from '../../lib/notify';
import { usePosts, useSavePost, type PostFilters } from '../../hooks/useMedia';
import { addDays, endOfDay, formatTime, startOfDay } from '../../utils/datetime';
import {
  PLATFORM_LABEL,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  type Post,
  type PostStatus,
} from '../../types/media';

/* ==========================================================================
   LỊCH NỘI DUNG
   --------------------------------------------------------------------------
   Bài nằm ở ngày đăng thật nếu đã đăng, còn lại ở ngày dự kiến
   (scheduled_at). Kéo thẻ sang ngày khác để dời lịch: giữ nguyên giờ, chỉ
   đổi scheduled_at qua PUT /posts/:id, nên quyền vẫn do backend
   (assertCanEditPost) quyết định. Cột "Chưa có ngày đăng" là nơi kéo bài
   vào lịch, và thả ngược về đó để bỏ ngày dự kiến.
   Thời gian hiển thị theo giờ máy người dùng (đội ở Việt Nam), giống các
   màn hình khác đi qua utils/datetime.
   ========================================================================== */

type CalendarMode = 'month' | 'week';
type BaseFilters = Omit<PostFilters, 'page' | 'limit' | 'sort' | 'status' | 'from' | 'to'>;

const MODE_KEY = 'lh_posts_cal_mode';
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MAX_PER_CELL = 3;
const DEFAULT_HOUR = 9;
const LIST_LIMIT = 500;

// Bài còn đang làm: cột "Chưa có ngày đăng" chỉ liệt kê những bài này
const OPEN_STATUSES: PostStatus[] = ['IDEA', 'SCRIPTING', 'PRODUCING', 'REVIEW', 'APPROVED', 'SCHEDULED'];
const isClosed = (p: Post) => p.status === 'PUBLISHED' || p.status === 'ARCHIVED' || p.status === 'CANCELLED';

const readMode = (): CalendarMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'week' ? 'week' : 'month';
  } catch {
    return 'month';
  }
};

const mondayOf = (d: Date): Date => {
  const s = startOfDay(d);
  return addDays(s, -((s.getDay() + 6) % 7));
};

// Tháng: lưới 6 tuần từ thứ Hai để chiều cao không nhảy khi chuyển tháng
const buildDays = (anchor: Date, mode: CalendarMode): Date[] => {
  const start = mode === 'week' ? mondayOf(anchor) : mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  return Array.from({ length: mode === 'week' ? 7 : 42 }, (_, i) => addDays(start, i));
};

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);
// Tự ghép "dd/mm": toLocaleDateString('vi-VN') ra "25-12" trên Chrome
const pad2 = (n: number) => String(n).padStart(2, '0');
const shortDate = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

/** Ngày bài nằm trên lịch: ngày đăng thật nếu đã đăng, không thì ngày dự kiến. */
const calendarDateOf = (p: Post): string | null =>
  p.status === 'PUBLISHED' && p.published_at ? p.published_at : (p.scheduled_at ?? p.published_at);

const platformOf = (p: Post) => p.channel?.platform ?? p.channels?.[0]?.channel.platform ?? null;

const rangeLabel = (days: Date[], mode: CalendarMode, anchor: Date) => {
  if (mode === 'month') {
    const s = anchor.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const first = days[0];
  const last = days[days.length - 1];
  return `${shortDate(first)} – ${shortDate(last)}/${last.getFullYear()}`;
};

const PostChip: React.FC<{
  post: Post;
  draggable: boolean;
  /** row: một dòng cho ô tháng / cột bên phải; stacked: giờ + nền tảng ở trên, tên bài ở dưới (tuần, hộp xem ngày) */
  layout?: 'row' | 'stacked';
  /** Ô tháng hẹp: bỏ tên nền tảng để tên bài không bị cắt cụt (vẫn có trong tooltip) */
  compact?: boolean;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
}> = ({ post, draggable, layout = 'row', compact = false, onDragStart, onDragEnd }) => {
  const platform = platformOf(post);
  const when = calendarDateOf(post);
  const muted = post.status === 'CANCELLED' || post.status === 'ARCHIVED';
  const dot = <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: POST_STATUS_COLOR[post.status] }} />;
  const titleClass = muted ? 'text-fg-faint line-through' : 'text-fg-body';

  return (
    <Link
      to={`/media/posts/${post.id}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(post.id));
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(post.id);
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => e.stopPropagation()}
      title={`${post.title} · ${POST_STATUS_LABEL[post.status]}${platform ? ` · ${PLATFORM_LABEL[platform]}` : ''}${
        draggable ? ' · kéo sang ngày khác để dời lịch' : ''
      }`}
      className={`min-w-0 rounded px-1 py-0.5 text-left text-xs transition hover:bg-raised ${
        layout === 'stacked' ? 'flex flex-col gap-0.5 border border-line bg-surface py-1' : 'flex items-center gap-1.5'
      } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      {layout === 'stacked' ? (
        <>
          <span className="flex min-w-0 items-center gap-1 text-[10px] text-fg-faint">
            {dot}
            {when && <span className="tnum">{formatTime(when)}</span>}
            {platform && <span className="truncate">· {PLATFORM_LABEL[platform]}</span>}
          </span>
          <span className={`line-clamp-2 break-words leading-snug ${titleClass}`}>{post.title}</span>
        </>
      ) : (
        <>
          {dot}
          <span className={`truncate ${titleClass}`}>{post.title}</span>
          {platform && !compact && <span className="ml-auto shrink-0 text-[10px] text-fg-faint">{PLATFORM_LABEL[platform]}</span>}
        </>
      )}
    </Link>
  );
};

interface Props {
  filters: BaseFilters;
  readOnly: boolean;
  onCreateAt: (iso: string) => void;
}

export const PostCalendar: React.FC<Props> = ({ filters, readOnly, onCreateAt }) => {
  const [mode, setMode] = useState<CalendarMode>(readMode);
  const [anchor, setAnchor] = useState(() => new Date());
  const [dragId, setDragId] = useState<number | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<Date | null>(null);
  const save = useSavePost();

  const days = useMemo(() => buildDays(anchor, mode), [anchor, mode]);

  const { data, isFetching } = usePosts({
    ...filters,
    cal_from: startOfDay(days[0]).toISOString(),
    cal_to: endOfDay(days[days.length - 1]).toISOString(),
    sort: 'scheduled',
    limit: LIST_LIMIT,
  });
  const { data: unscheduledData } = usePosts({
    ...filters,
    unscheduled: true,
    status: OPEN_STATUSES,
    sort: 'newest',
    limit: 100,
  });

  const posts = useMemo(() => data?.data ?? [], [data]);
  const unscheduled = useMemo(() => unscheduledData?.data ?? [], [unscheduledData]);

  // Gom theo ngày một lần thay vì lọc lại cho từng ô
  const { byDay, reviewByDay } = useMemo(() => {
    const byDay = new Map<string, Post[]>();
    const reviewByDay = new Map<string, Post[]>();
    const push = (map: Map<string, Post[]>, k: string, p: Post) => {
      const list = map.get(k);
      if (list) list.push(p);
      else map.set(k, [p]);
    };
    posts.forEach((p) => {
      const when = calendarDateOf(p);
      if (when) push(byDay, dayKey(new Date(when)), p);
      if (p.review_due_at && !isClosed(p)) push(reviewByDay, dayKey(new Date(p.review_due_at)), p);
    });
    const at = (p: Post) => new Date(calendarDateOf(p) ?? 0).getTime();
    byDay.forEach((list) => list.sort((a, b) => at(a) - at(b)));
    return { byDay, reviewByDay };
  }, [posts]);

  const canDrag = (p: Post) => !readOnly && p.can_edit && p.status !== 'PUBLISHED';

  const changeMode = (next: CalendarMode) => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* chế độ riêng tư: bỏ qua */
    }
  };

  const shift = (delta: number) =>
    setAnchor((a) =>
      mode === 'week' ? addDays(a, delta * 7) : new Date(a.getFullYear(), a.getMonth() + delta, 1)
    );

  const endDrag = () => {
    setDragId(null);
    setOverKey(null);
  };

  const findDragged = () => posts.find((p) => p.id === dragId) ?? unscheduled.find((p) => p.id === dragId) ?? null;

  const reschedule = async (post: Post, scheduledAt: string | null, message: string) => {
    try {
      await save.mutateAsync({ id: post.id, scheduled_at: scheduledAt });
      notify.success(message);
    } catch (err) {
      notify.error(err, 'Không dời được lịch đăng.');
    }
  };

  const dropOnDay = (day: Date) => {
    const post = findDragged();
    endDrag();
    if (!post || !canDrag(post)) return;

    const current = post.scheduled_at ? new Date(post.scheduled_at) : null;
    if (current && sameDay(current, day)) return;

    // Giữ nguyên giờ đăng; bài chưa có lịch thì mặc định 9:00
    const next = new Date(day);
    if (current) next.setHours(current.getHours(), current.getMinutes(), 0, 0);
    else next.setHours(DEFAULT_HOUR, 0, 0, 0);

    reschedule(post, next.toISOString(), `Đã dời “${post.title}” sang ${shortDate(day)}.`);
  };

  const dropOnBacklog = () => {
    const post = findDragged();
    endDrag();
    if (!post || !canDrag(post) || !post.scheduled_at) return;
    reschedule(post, null, `Đã bỏ ngày đăng dự kiến của “${post.title}”.`);
  };

  const createAt = (day: Date) => {
    const d = new Date(day);
    d.setHours(DEFAULT_HOUR, 0, 0, 0);
    onCreateAt(d.toISOString());
  };

  const today = new Date();
  const total = data?.total ?? 0;
  const dragging = dragId !== null;

  const navButton =
    'flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-line bg-surface transition hover:border-line-strong hover:bg-raised';
  const modeButton = (active: boolean) =>
    `flex cursor-pointer items-center rounded-chip px-2.5 text-xs transition ${
      active ? 'bg-raised font-medium text-fg' : 'text-fg-subtle hover:bg-raised/60 hover:text-fg'
    }`;

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface">
        {/* Điều khiển */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-2.5">
          <span className="text-[13px] font-semibold">{rangeLabel(days, mode, anchor)}</span>
          {isFetching && <span className="text-xs text-fg-faint">đang tải…</span>}

          <div className="ml-auto flex items-center gap-1.5">
            <div className="flex h-8 rounded-control border border-line bg-surface p-0.5" role="group" aria-label="Kiểu lịch">
              <button type="button" className={modeButton(mode === 'month')} aria-pressed={mode === 'month'} onClick={() => changeMode('month')}>
                Tháng
              </button>
              <button type="button" className={modeButton(mode === 'week')} aria-pressed={mode === 'week'} onClick={() => changeMode('week')}>
                Tuần
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAnchor(new Date())}
              className="h-8 cursor-pointer rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted transition hover:border-line-strong hover:bg-raised hover:text-fg"
            >
              Hôm nay
            </button>
            <button type="button" className={navButton} onClick={() => shift(-1)} aria-label={mode === 'week' ? 'Tuần trước' : 'Tháng trước'} title={mode === 'week' ? 'Tuần trước' : 'Tháng trước'}>
              <ChevronLeft className="h-4 w-4 text-fg-muted" />
            </button>
            <button type="button" className={navButton} onClick={() => shift(1)} aria-label={mode === 'week' ? 'Tuần sau' : 'Tháng sau'} title={mode === 'week' ? 'Tuần sau' : 'Tháng sau'}>
              <ChevronRight className="h-4 w-4 text-fg-muted" />
            </button>
          </div>
        </div>

        {total > LIST_LIMIT && (
          <p className="border-b border-line bg-canvas px-4 py-1.5 text-xs text-fg-subtle">
            Đang hiện {LIST_LIMIT.toLocaleString('vi-VN')}/{total.toLocaleString('vi-VN')} bài trong khoảng này. Lọc theo kênh hoặc chiến dịch để xem đủ.
          </p>
        )}

        {/* Lưới cuộn ngang trên màn hình hẹp, trang không bị tràn */}
        <div className="custom-scrollbar overflow-x-auto">
          <div className="min-w-[640px]">
            <div className="grid grid-cols-7 border-b border-line bg-canvas">
              {WEEKDAYS.map((w, i) => (
                <div key={w} className="px-2 py-1.5 text-center text-xs font-medium text-fg-subtle">
                  {w}
                  {mode === 'week' && <span className="tnum ml-1 text-fg-faint">{shortDate(days[i])}</span>}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {days.map((day) => {
                const k = dayKey(day);
                const inRange = mode === 'week' || day.getMonth() === anchor.getMonth();
                const items = byDay.get(k) ?? [];
                const reviews = reviewByDay.get(k) ?? [];
                const visible = mode === 'week' ? items : items.slice(0, MAX_PER_CELL);
                const hidden = items.length - visible.length;

                return (
                  <div
                    key={k}
                    onDragOver={(e) => {
                      if (!dragging) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (overKey !== k) setOverKey(k);
                    }}
                    onDragLeave={() => setOverKey((cur) => (cur === k ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOnDay(day);
                    }}
                    className={`group/day flex min-w-0 flex-col gap-0.5 border-b border-r border-divider p-1.5 transition-colors ${
                      mode === 'week' ? 'min-h-[320px]' : 'min-h-[112px]'
                    } ${inRange ? '' : 'bg-canvas'} ${overKey === k ? 'bg-brand/10 outline-2 -outline-offset-2 outline-brand' : ''}`}
                  >
                    <div className="mb-0.5 flex items-center gap-1">
                      <span
                        className={`tnum flex h-5 min-w-5 items-center justify-center rounded px-0.5 text-xs ${
                          sameDay(day, today) ? 'bg-brand font-semibold text-white' : inRange ? 'text-fg-muted' : 'text-fg-empty'
                        }`}
                      >
                        {day.getDate()}
                      </span>
                      {reviews.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded bg-[#c98a1a]/12 px-1 text-[10px] font-medium text-[#a16207] dark:text-[#e8b04a]"
                          title={`Hạn nộp duyệt: ${reviews.map((p) => p.title).join(', ')}`}
                        >
                          <CalendarClock className="h-3 w-3" />
                          {reviews.length}
                        </span>
                      )}
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => createAt(day)}
                          aria-label={`Tạo bài đăng ngày ${shortDate(day)}`}
                          title="Tạo bài đăng vào ngày này"
                          className="ml-auto flex h-5 w-5 cursor-pointer items-center justify-center rounded text-fg-faint opacity-0 transition hover:bg-raised hover:text-fg focus-visible:opacity-100 group-hover/day:opacity-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {visible.map((p) => (
                      <PostChip key={p.id} post={p} draggable={canDrag(p)} layout={mode === 'week' ? 'stacked' : 'row'} compact={mode === 'month'} onDragStart={setDragId} onDragEnd={endDrag} />
                    ))}

                    {hidden > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpenDay(day)}
                        className="cursor-pointer self-start rounded px-1 text-xs font-medium text-fg-subtle transition hover:bg-raised hover:text-fg"
                      >
                        +{hidden} bài nữa
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bài chưa có ngày đăng: kéo vào lịch, hoặc thả ngược về để bỏ lịch */}
      <aside
        onDragOver={(e) => {
          if (!dragging) return;
          e.preventDefault();
          if (overKey !== 'backlog') setOverKey('backlog');
        }}
        onDragLeave={() => setOverKey((cur) => (cur === 'backlog' ? null : cur))}
        onDrop={(e) => {
          e.preventDefault();
          dropOnBacklog();
        }}
        className={`flex w-full shrink-0 flex-col rounded-lg border bg-surface-alt lg:w-64 ${
          overKey === 'backlog' ? 'border-brand' : 'border-line'
        }`}
      >
        <header className="flex items-center gap-2 px-3 py-2.5">
          <span className="text-xs font-semibold text-fg">Chưa có ngày đăng</span>
          <span className="tnum ml-auto text-xs text-fg-faint">{unscheduledData?.total ?? 0}</span>
        </header>
        <div className="custom-scrollbar flex max-h-[520px] flex-col gap-0.5 overflow-y-auto px-2 pb-2">
          {unscheduled.length === 0 ? (
            <p className="px-1 py-2 text-xs text-fg-faint">Mọi bài đang làm đều đã có lịch.</p>
          ) : (
            unscheduled.map((p) => (
              <PostChip key={p.id} post={p} draggable={canDrag(p)} onDragStart={setDragId} onDragEnd={endDrag} />
            ))
          )}
          {!readOnly && dragging && (
            <p className="px-1 pt-1 text-[11px] text-fg-faint">Thả vào đây để bỏ ngày đăng dự kiến.</p>
          )}
        </div>
      </aside>

      {openDay && (
        <Modal title={`Bài đăng ngày ${openDay.toLocaleDateString('vi-VN')}`} onClose={() => setOpenDay(null)}>
          <div className="flex flex-col gap-0.5">
            {(byDay.get(dayKey(openDay)) ?? []).map((p) => (
              <PostChip key={p.id} post={p} draggable={false} layout="stacked" onDragStart={setDragId} onDragEnd={endDrag} />
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
};
