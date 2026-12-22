import React, { useMemo } from 'react';
import { AlertTriangle, CalendarClock, CalendarRange, Inbox, Sun } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { useReadOnly } from '../../hooks/useReadOnly';
import type { Task } from '../../types/task';
import { addDays, endOfDay, isTaskOverdue, startOfDay } from '../../utils/datetime';
import { TasksShell } from './TasksShell';
import { TaskTable } from './TaskRow';

/* ==========================================================================
   VIỆC CỦA TÔI — /tasks/my-tasks
   --------------------------------------------------------------------------
   Công việc là dữ liệu cá nhân (backend khoá theo owner), nên trang này không
   lọc theo người mà trả lời câu "hôm nay tôi cần làm gì": chỉ việc chưa xong,
   gom theo mốc thời gian, việc ưu tiên cao lên trước trong mỗi nhóm.
   ========================================================================== */

type GroupKey = 'overdue' | 'today' | 'week' | 'later' | 'unscheduled';

const GROUPS: { key: GroupKey; title: string; hint: string; icon: React.ComponentType<{ className?: string }>; tone: string }[] = [
  { key: 'overdue',     title: 'Quá hạn',        hint: 'Đã qua giờ bắt đầu / hạn chót',  icon: AlertTriangle, tone: 'text-danger' },
  { key: 'today',       title: 'Hôm nay',        hint: 'Còn lại trong ngày',              icon: Sun,           tone: 'text-brand-text' },
  { key: 'week',        title: '7 ngày tới',     hint: 'Từ ngày mai tới hết tuần sau',     icon: CalendarRange, tone: 'text-fg-muted' },
  { key: 'later',       title: 'Sau đó',         hint: 'Xa hơn 7 ngày',                    icon: CalendarClock, tone: 'text-fg-muted' },
  { key: 'unscheduled', title: 'Chưa xếp lịch',  hint: 'Chưa có giờ bắt đầu hoặc hạn',     icon: Inbox,         tone: 'text-fg-subtle' },
];

const PRIORITY_RANK = { HIGH: 0, NORMAL: 1, LOW: 2 } as const;

const whenOf = (t: Task) => t.start_at ?? t.due_at ?? null;

export const MyTasksPage: React.FC = () => {
  const readOnly = useReadOnly();
  const { tasks, loading } = useTasks({ scope: 'all', limit: 500 });

  const groups = useMemo(() => {
    const todayEnd = endOfDay().getTime();
    const weekEnd = endOfDay(addDays(startOfDay(), 7)).getTime();
    const out: Record<GroupKey, Task[]> = { overdue: [], today: [], week: [], later: [], unscheduled: [] };

    tasks
      .filter((t) => t.status === 'TODO' || t.status === 'IN_PROGRESS')
      .forEach((t) => {
        const raw = whenOf(t);
        if (!raw) return out.unscheduled.push(t);
        const at = new Date(raw).getTime();
        if (isTaskOverdue(t)) out.overdue.push(t);
        else if (at <= todayEnd) out.today.push(t);
        else if (at <= weekEnd) out.week.push(t);
        else out.later.push(t);
      });

    const byPriorityThenTime = (a: Task, b: Task) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (whenOf(a) ?? '').localeCompare(whenOf(b) ?? '');
    Object.values(out).forEach((list) => list.sort(byPriorityThenTime));
    return out;
  }, [tasks]);

  const openTotal = GROUPS.reduce((n, g) => n + groups[g.key].length, 0);
  const inProgress = tasks.filter((t) => t.status === 'IN_PROGRESS').length;

  return (
    <TasksShell
      title="Việc của tôi"
      description={
        loading
          ? 'Đang tải…'
          : `${openTotal} việc chưa xong · ${inProgress} đang làm · ${groups.overdue.length} quá hạn`
      }
    >
      {({ openEdit, openCreate }) =>
        !loading && openTotal === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line bg-surface px-6 py-14 text-center">
            <p className="text-sm font-medium text-fg">Không còn việc nào tồn đọng</p>
            <p className="text-xs text-fg-subtle">Mọi việc đã xong hoặc đã huỷ.{!readOnly && ' Thêm việc mới khi cần.'}</p>
            {!readOnly && (
              <button
                type="button"
                onClick={() => openCreate()}
                className="mt-1 text-xs font-medium text-brand-text transition hover:text-brand-hover"
              >
                + Thêm công việc
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {GROUPS.filter((g) => groups[g.key].length > 0 || (g.key === 'today' && !loading)).map(({ key, title, hint, icon: Icon, tone }) => (
              <section key={key} className="flex flex-col gap-2">
                <header className="flex items-center gap-2">
                  <Icon className={`h-4 w-4 ${tone}`} />
                  <h2 className="text-sm font-semibold text-fg">{title}</h2>
                  <span className="tnum rounded-chip bg-raised px-1.5 text-2xs font-medium text-fg-subtle">{groups[key].length}</span>
                  <span className="hidden text-xs text-fg-faint sm:inline">· {hint}</span>
                </header>
                {groups[key].length === 0 ? (
                  <div className="rounded-card border border-line bg-surface px-4 py-5 text-xs text-fg-faint">Không có việc nào cho hôm nay.</div>
                ) : (
                  <TaskTable tasks={groups[key]} onOpen={openEdit} />
                )}
              </section>
            ))}
            {loading && <div className="skeleton h-32" />}
          </div>
        )
      }
    </TasksShell>
  );
};

export default MyTasksPage;
