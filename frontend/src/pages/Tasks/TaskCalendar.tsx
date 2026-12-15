import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Clock, User, MapPin, Link2 } from 'lucide-react';
import { useTaskList } from '../../hooks/useTasks';
import {
  Task, TASK_STATUS_DOT, TASK_STATUS_CLASS, TASK_STATUS_LABEL, TASK_TYPE_LABEL,
  TASK_PRIORITY_LABEL, taskTargetLabel, type TaskView,
} from '../../types/task';
import { formatTime } from '../../utils/datetime';
import { Modal } from '../../components/Media/MediaUi';

interface Props {
  onSelectTask: (task: Task) => void;
  onCreateAt: (isoDate: string) => void;
  view?: TaskView;
  assigneeId?: number;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

// Lưới tháng bắt đầu từ thứ Hai, phủ trọn 6 tuần để chiều cao không nhảy
// khi chuyển tháng.
const buildMonthGrid = (anchor: Date): Date[] => {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  // getDay(): 0 = Chủ nhật. Quy về thứ Hai = 0.
  const offset = (first.getDay() + 6) % 7;

  const start = new Date(first);
  start.setDate(first.getDate() - offset);

  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
};

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const dayKey  = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const isClosed = (t: Task) => t.status === 'DONE' || t.status === 'CANCELLED';

/** Giờ của việc trong ngày: "Cả ngày", "09:00 – 10:30" hoặc "Hạn 17:00". */
const timeLabel = (t: Task): string => {
  if (t.all_day) return 'Cả ngày';
  if (t.start_at) return t.end_at ? `${formatTime(t.start_at)} – ${formatTime(t.end_at)}` : formatTime(t.start_at);
  return t.due_at ? `Hạn ${formatTime(t.due_at)}` : '';
};

const dayTitle = (d: Date) => {
  const s = d.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Tổng quan việc của một ngày, mở khi bấm vào ô ngày; thêm việc mới từ đây. */
const DayDetailModal: React.FC<{
  day: Date;
  tasks: Task[];
  onClose: () => void;
  onSelectTask: (task: Task) => void;
  onCreate: () => void;
}> = ({ day, tasks, onClose, onSelectTask, onCreate }) => {
  const open  = tasks.filter((t) => !isClosed(t)).length;
  return (
    <Modal
      title={dayTitle(day)}
      onClose={onClose}
      width="lg"
      footer={
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control bg-brand px-3 text-sm font-medium text-white transition hover:bg-brand-hover"
        >
          <Plus className="h-4 w-4" /> Thêm việc vào ngày này
        </button>
      }
    >
      <p className="mb-3 text-xs text-fg-subtle">
        {tasks.length} việc · {open} chưa xong · bấm vào một việc để xem và sửa.
      </p>

      {tasks.length === 0 ? (
        <p className="rounded-card border border-dashed border-line py-10 text-center text-sm text-fg-subtle">
          Chưa có việc nào trong ngày này.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map((t) => {
            const person = t.assignee ?? t.owner;
            const target = taskTargetLabel(t);
            const time   = timeLabel(t);
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onSelectTask(t)}
                  className="flex w-full cursor-pointer flex-col gap-1.5 rounded-card border border-line bg-surface px-3.5 py-2.5 text-left transition hover:border-line-strong hover:bg-raised/50"
                >
                  <div className="flex items-start gap-2">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TASK_STATUS_DOT[t.status]}`} />
                    <span className={`flex-1 text-sm font-medium ${isClosed(t) ? 'text-fg-faint line-through' : 'text-fg'}`}>
                      {t.title}
                    </span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${TASK_STATUS_CLASS[t.status]}`}>
                      {TASK_STATUS_LABEL[t.status]}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 pl-4 text-xs text-fg-subtle">
                    {time && (
                      <span className="tnum inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{time}</span>
                    )}
                    {person?.name && (
                      <span className="inline-flex items-center gap-1"><User className="h-3.5 w-3.5" />{person.name}</span>
                    )}
                    <span>{TASK_TYPE_LABEL[t.type]}</span>
                    {t.priority === 'HIGH' && (
                      <span className="font-medium text-danger">Ưu tiên {TASK_PRIORITY_LABEL[t.priority].toLowerCase()}</span>
                    )}
                    {t.location && (
                      <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{t.location}</span>
                    )}
                    {target && (
                      <span className="inline-flex min-w-0 items-center gap-1"><Link2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{target}</span></span>
                    )}
                  </div>

                  {t.description && (
                    <p className="line-clamp-2 pl-4 text-xs text-fg-muted">{t.description}</p>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
};

export const TaskCalendar: React.FC<Props> = ({ onSelectTask, onCreateAt, view = 'mine', assigneeId }) => {
  const [anchor, setAnchor] = useState(() => new Date());
  const [openDay, setOpenDay] = useState<Date | null>(null);

  const createAt = (day: Date) => {
    const at = new Date(day);
    at.setHours(9, 0, 0, 0);
    onCreateAt(at.toISOString());
  };

  const days = useMemo(() => buildMonthGrid(anchor), [anchor]);

  // Nạp đúng khoảng đang hiển thị thay vì tải tất cả
  const { from, to } = useMemo(
    () => ({
      from: days[0].toISOString(),
      to:   new Date(days[41].getTime() + 86_400_000 - 1).toISOString(),
    }),
    [days]
  );

  // Bộ lọc lấy thẳng từ props: bản cũ đưa from/to vào useTasks (chỉ đọc lần
  // đầu) nên chuyển sang tháng khác vẫn hiện việc của tháng ban đầu.
  const { tasks, loading } = useTaskList({ scope: 'all', from, to, view, assignee_id: assigneeId, limit: 500 });

  // Gom việc theo ngày một lần, thay vì lọc lại 42 lần trong lúc render
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    tasks.forEach((t) => {
      const raw = t.start_at ?? t.due_at;
      if (!raw) return;
      const k = dayKey(new Date(raw));
      const list = map.get(k);
      if (list) list.push(t); else map.set(k, [t]);
    });
    const at = (t: Task) => (t.all_day ? -1 : new Date(t.start_at ?? t.due_at ?? 0).getTime());
    map.forEach((list) => list.sort((a, b) => at(a) - at(b)));
    return map;
  }, [tasks]);

  const today = new Date();
  const monthLabel = anchor.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });

  const shiftMonth = (delta: number) =>
    setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1));

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface dark:border-line dark:bg-surface">

      {/* Điều khiển tháng */}
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-2.5 dark:border-line">
        <span className="text-[13px] font-semibold capitalize">{monthLabel}</span>
        {loading && <span className="text-xs text-fg-faint">đang tải…</span>}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={() => setAnchor(new Date())}
            className="h-[30px] cursor-pointer rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-fg-muted transition hover:border-line-strong hover:bg-raised hover:text-fg dark:border-line dark:bg-surface"
          >
            Hôm nay
          </button>
          <button
            onClick={() => shiftMonth(-1)}
            aria-label="Tháng trước" title="Tháng trước"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-line bg-surface transition hover:border-line-strong hover:bg-raised dark:border-line dark:bg-surface"
          >
            <ChevronLeft className="h-4 w-4 text-fg-muted" />
          </button>
          <button
            onClick={() => shiftMonth(1)}
            aria-label="Tháng sau" title="Tháng sau"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-line bg-surface transition hover:border-line-strong hover:bg-raised dark:border-line dark:bg-surface"
          >
            <ChevronRight className="h-4 w-4 text-fg-muted" />
          </button>
        </div>
      </div>

      {/* Tên thứ */}
      <div className="grid grid-cols-7 border-b border-line bg-canvas dark:border-line dark:bg-panel">
        {WEEKDAYS.map((w) => (
          <div key={w} className="px-2 py-1.5 text-center text-xs font-medium text-fg-subtle">
            {w}
          </div>
        ))}
      </div>

      {/* Lưới ngày */}
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const inMonth = day.getMonth() === anchor.getMonth();
          const isToday = sameDay(day, today);
          const items   = byDay.get(dayKey(day)) ?? [];

          return (
            <div
              key={day.toISOString()}
              role="button"
              tabIndex={0}
              onClick={() => setOpenDay(day)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenDay(day); }
              }}
              aria-label={`Xem tổng quan việc ngày ${day.getDate()}/${day.getMonth() + 1}`}
              title="Bấm để xem tổng quan việc trong ngày"
              className={`group/day flex min-h-[104px] min-w-0 cursor-pointer flex-col gap-1 border-b border-r border-divider p-1.5 transition-colors
                hover:bg-raised/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand dark:border-divider ${inMonth ? '' : 'bg-canvas dark:bg-panel'}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`tnum flex h-5 min-w-5 items-center justify-center rounded px-0.5 text-xs
                    ${isToday ? 'bg-brand font-semibold text-white' : inMonth ? 'text-fg-muted' : 'text-fg-empty'}`}
                >
                  {day.getDate()}
                </span>
              </div>

              {items.slice(0, 3).map((t) => (
                <button
                  key={t.id}
                  onClick={(e) => { e.stopPropagation(); onSelectTask(t); }}
                  className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left transition hover:bg-raised dark:hover:bg-raised"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TASK_STATUS_DOT[t.status]}`} />
                  {t.start_at && !t.all_day && (
                    <span className="tnum shrink-0 text-xs text-fg-faint">{formatTime(t.start_at)}</span>
                  )}
                  <span
                    className={`truncate text-xs ${
                      t.status === 'DONE' || t.status === 'CANCELLED'
                        ? 'text-fg-faint line-through'
                        : 'text-fg-body dark:text-fg-body'
                    }`}
                  >
                    {t.title}
                  </span>
                </button>
              ))}

              {items.length > 3 && (
                <span className="self-start px-1 text-xs font-medium text-fg-subtle">
                  +{items.length - 3} việc nữa
                </span>
              )}
            </div>
          );
        })}
      </div>

      {openDay && (
        <DayDetailModal
          day={openDay}
          tasks={byDay.get(dayKey(openDay)) ?? []}
          onClose={() => setOpenDay(null)}
          onSelectTask={(t) => { setOpenDay(null); onSelectTask(t); }}
          onCreate={() => { const d = openDay; setOpenDay(null); createAt(d); }}
        />
      )}
    </div>
  );
};
