import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, ArrowUpRight, CalendarClock, GripVertical, ListChecks, X } from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { hasAnyPermission } from '../../constants/roles';
import { useTaskSummary } from '../../hooks/useTasks';
import { TASK_STATUS_LABEL, type Task } from '../../types/task';

/* ==========================================================================
   NÚT NỔI CÔNG VIỆC
   --------------------------------------------------------------------------
   Thay cho dải "Cần chú ý" ở đầu trang: một viên nhỏ góc phải dưới, luôn
   cho biết số việc trễ hạn và việc hôm nay. Bấm vào mở bảng gọn liệt kê
   việc trễ, việc hôm nay và việc sắp tới (7 ngày) — chỉ việc của chính mình.
   Kéo được tới bất kỳ đâu trên màn hình (chuột hoặc cảm ứng); vị trí lưu ở
   localStorage. Nhấp đúp vào tay cầm để đưa về góc phải dưới.
   ========================================================================== */

const DAY_MS = 86_400_000;

// ─── Vị trí kéo thả ─────────────────────────────────────────────────────────

const POS_KEY = 'lh_task_dock_pos';
const EDGE = 12;          // khoảng cách tối thiểu tới mép màn hình
const DRAG_THRESHOLD = 4; // dịch dưới ngưỡng này vẫn tính là bấm, không phải kéo

type Pos = { x: number; y: number };

const loadPos = (): Pos | null => {
  try {
    const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x, y: v.y } : null;
  } catch {
    return null;
  }
};

/** Giữ nút nằm trọn trong màn hình. */
const clampPos = (p: Pos, w: number, h: number): Pos => ({
  x: Math.min(Math.max(EDGE, p.x), Math.max(EDGE, window.innerWidth - w - EDGE)),
  y: Math.min(Math.max(EDGE, p.y), Math.max(EDGE, window.innerHeight - h - EDGE)),
});

const whenOf = (t: Task) => t.due_at ?? t.start_at ?? t.end_at ?? null;

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

const lateLabel = (iso: string, now: number) => {
  const days = Math.floor((now - new Date(iso).getTime()) / DAY_MS);
  return days >= 1 ? `Trễ ${days} ngày` : `Trễ từ ${timeLabel(iso)}`;
};

/** Truy vấn danh sách chỉ khi bảng đang mở; dùng chung khoá 'tasks' để tự làm mới khi sửa việc. */
const useScopedTasks = (scope: 'overdue' | 'upcoming', enabled: boolean) =>
  useQuery({
    queryKey: ['tasks', { scope, limit: 8, dock: true }],
    queryFn: async () => ((await api.get(`/tasks?scope=${scope}&limit=8`)).data?.data ?? []) as Task[],
    enabled,
    staleTime: 60 * 1000,
  });

const Section: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tone?: 'danger' | 'default';
  tasks: Task[];
  loading?: boolean;
  empty: string;
  meta: (t: Task) => React.ReactNode;
  onPick: () => void;
}> = ({ title, icon: Icon, tone = 'default', tasks, loading, empty, meta, onPick }) => (
  <section className="flex flex-col gap-1">
    <h3 className={`flex items-center gap-1.5 px-1 text-xs font-medium ${tone === 'danger' ? 'text-danger' : 'text-fg-subtle'}`}>
      <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
      {title}
      {tasks.length > 0 && <span className="tnum text-fg-faint">{tasks.length}</span>}
    </h3>
    {loading ? (
      <div className="skeleton mx-1 h-9" />
    ) : tasks.length === 0 ? (
      <p className="px-1 py-1.5 text-xs text-fg-faint">{empty}</p>
    ) : (
      <ul className="flex flex-col">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link
              to="/tasks/by-due"
              onClick={onPick}
              className="flex items-center gap-3 rounded-control px-2 py-1.5 transition hover:bg-raised focus-visible:bg-raised"
            >
              <span className="min-w-0 flex-1 truncate text-sm text-fg">{t.title}</span>
              <span className={`tnum shrink-0 text-xs ${tone === 'danger' ? 'text-danger' : 'text-fg-subtle'}`}>{meta(t)}</span>
            </Link>
          </li>
        ))}
      </ul>
    )}
  </section>
);

const TaskDockInner: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos | null>(loadPos);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  // Bảng mở lên trên / xuống dưới, canh trái / phải tuỳ nút đang ở nửa nào màn hình
  const [place, setPlace] = useState({ up: true, right: true });
  const { data: summary } = useTaskSummary();
  const overdue = useScopedTasks('overdue', open);
  const upcoming = useScopedTasks('upcoming', open);

  // Đóng khi bấm ra ngoài hoặc nhấn Esc
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const overdueCount = summary?.overdueCount ?? 0;
  const today = (summary?.today ?? []).filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED');
  const todayIds = new Set(today.map((t) => t.id));
  const overdueIds = new Set((overdue.data ?? []).map((t) => t.id));
  const soon = (upcoming.data ?? []).filter((t) => !todayIds.has(t.id) && !overdueIds.has(t.id)).slice(0, 5);

  const measurePlace = () => {
    const r = rootRef.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ up: r.top + r.height / 2 > window.innerHeight / 2, right: r.left + r.width / 2 > window.innerWidth / 2 });
  };

  const toggle = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (!open) { setNow(Date.now()); measurePlace(); }
    setOpen((v) => !v);
  };

  // Nút đổi bề rộng (số việc trễ) hoặc cửa sổ đổi cỡ → kéo lại vào trong màn hình
  const reclamp = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    setPos((p) => (p ? clampPos(p, el.offsetWidth, el.offsetHeight) : p));
  }, []);

  useLayoutEffect(reclamp, [reclamp, overdueCount, today.length]);
  useEffect(() => {
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
  }, [reclamp]);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const r = rootRef.current!.getBoundingClientRect();
    drag.current = { startX: e.clientX, startY: e.clientY, originX: r.left, originY: r.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!d.moved) { d.moved = true; setDragging(true); setOpen(false); }
    const el = rootRef.current!;
    setPos(clampPos({ x: d.originX + dx, y: d.originY + dy }, el.offsetWidth, el.offsetHeight));
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d?.moved) return;
    setDragging(false);
    suppressClick.current = true; // click phát ra ngay sau khi thả không được mở bảng
    setPos((p) => {
      if (p) localStorage.setItem(POS_KEY, JSON.stringify(p));
      return p;
    });
  };

  const resetPos = () => {
    localStorage.removeItem(POS_KEY);
    setPos(null);
  };

  // Bàn phím: Alt + mũi tên dời nút 24px
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!e.altKey) return;
    const step = { ArrowUp: [0, -24], ArrowDown: [0, 24], ArrowLeft: [-24, 0], ArrowRight: [24, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const el = rootRef.current!;
    const r = el.getBoundingClientRect();
    const next = clampPos({ x: r.left + step[0], y: r.top + step[1] }, el.offsetWidth, el.offsetHeight);
    setPos(next);
    localStorage.setItem(POS_KEY, JSON.stringify(next));
  };

  const close = () => setOpen(false);

  return (
    <div
      ref={rootRef}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`fixed z-40 ${pos ? '' : 'bottom-4 right-4 sm:bottom-5 sm:right-5'}`}
    >
      {open && (
        <div
          id="task-dock-panel"
          role="dialog"
          aria-label="Công việc của tôi"
          className={`absolute w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-surface shadow-lg motion-safe:animate-modal-pop
            ${place.up ? 'bottom-full mb-2' : 'top-full mt-2'}
            ${place.right ? 'right-0' : 'left-0'}
            ${place.up ? (place.right ? 'origin-bottom-right' : 'origin-bottom-left') : (place.right ? 'origin-top-right' : 'origin-top-left')}`}
        >
          <div className="flex items-center gap-2 border-b border-divider px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-md font-semibold text-fg">Công việc của tôi</p>
              <p className="text-xs text-fg-subtle">
                {summary ? `${summary.openCount} việc đang mở` : 'Đang tải…'}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Đóng"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-raised hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="custom-scrollbar flex max-h-[min(60vh,440px)] flex-col gap-4 overflow-y-auto p-3">
            {(overdueCount > 0 || overdue.isLoading) && (
              <Section
                title="Trễ hạn"
                icon={AlarmClock}
                tone="danger"
                tasks={overdue.data ?? []}
                loading={overdue.isLoading}
                empty="Không có việc trễ."
                meta={(t) => (whenOf(t) ? lateLabel(whenOf(t) as string, now) : TASK_STATUS_LABEL[t.status])}
                onPick={close}
              />
            )}
            <Section
              title="Hôm nay"
              icon={ListChecks}
              tasks={today}
              empty="Hôm nay không có việc nào."
              meta={(t) => (t.all_day || !whenOf(t) ? 'Cả ngày' : timeLabel(whenOf(t) as string))}
              onPick={close}
            />
            <Section
              title="Sắp tới"
              icon={CalendarClock}
              tasks={soon}
              loading={upcoming.isLoading}
              empty="Không có việc nào trong 7 ngày tới."
              meta={(t) => (whenOf(t) ? dayLabel(whenOf(t) as string) : '')}
              onPick={close}
            />
          </div>

          <Link
            to="/tasks/by-due"
            onClick={close}
            className="flex items-center justify-center gap-1 border-t border-divider px-4 py-2.5 text-sm font-medium text-brand-text transition hover:bg-raised"
          >
            Mở trang công việc <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <button
        type="button"
        onClick={toggle}
        onDoubleClick={resetPos}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        aria-expanded={open}
        aria-controls="task-dock-panel"
        aria-label={`Công việc: ${overdueCount} trễ hạn, ${today.length} hôm nay. Kéo để di chuyển, Alt + mũi tên để dời, nhấp đúp để về góc.`}
        title="Bấm để xem việc · kéo để di chuyển · nhấp đúp để về góc"
        className={`flex h-11 touch-none select-none items-center gap-2.5 rounded-full bg-[#000040] pl-2 pr-4 text-sm text-white shadow-lg shadow-[#000040]/30
          ring-1 ring-white/10 transition-[transform,box-shadow,background-color] hover:bg-[#000060] dark:ring-[#e0c060]/40
          ${dragging ? 'scale-105 cursor-grabbing shadow-xl' : 'cursor-grab hover:-translate-y-px active:translate-y-0'}`}
      >
        <GripVertical className="h-4 w-4 opacity-50" strokeWidth={1.9} aria-hidden />
        <ListChecks className="h-4 w-4 opacity-80" strokeWidth={1.9} />
        <span className="tnum font-semibold">{today.length}</span>
        <span className="opacity-70">hôm nay</span>
        {overdueCount > 0 && (
          <>
            <span className="h-4 w-px bg-white/25" />
            <span className="flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-danger opacity-60 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-danger" />
              </span>
              <span className="tnum font-semibold">{overdueCount}</span>
              <span className="opacity-70">trễ</span>
            </span>
          </>
        )}
      </button>
    </div>
  );
};

/** Chỉ hiện với người có quyền dùng Công việc. */
export const TaskDock: React.FC = () => {
  const { user } = useAuth();
  if (!user || !hasAnyPermission(user, ['tasks.view', 'tasks.team'])) return null;
  return <TaskDockInner />;
};
