import React, { useMemo } from 'react';
import { useTasks } from '../../hooks/useTasks';
import { Panel } from '../../components/reports/Panel';
import { BarTrend, BarPoint } from '../../components/Media/BarTrend';
import {
  Task,
  TaskPriority,
  TaskType,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABEL,
  TASK_STATUSES,
  TASK_STATUS_COLOR,
  TASK_STATUS_LABEL,
  TASK_TYPES,
  TASK_TYPE_LABEL,
  TASK_TYPE_COLOR,
  taskDoer,
} from '../../types/task';
import { addDays, isOverdue, startOfDay } from '../../utils/datetime';
import { TasksShell } from './TasksShell';
import { TaskViewControl } from './TaskViewControl';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole } from '../../constants/roles';
import { TaskListBox } from './TaskRow';

/* ==========================================================================
   BÁO CÁO TIẾN ĐỘ — /tasks/reports
   --------------------------------------------------------------------------
   Tính ngay trên trình duyệt từ danh sách công việc (tối đa 500 việc — trần
   của API). Không cần endpoint riêng vì công việc là dữ liệu cá nhân, số lượng
   nhỏ.
   ========================================================================== */

const LIMIT = 500;
const WEEKS = 8;

const isOpen = (t: Task) => t.status === 'TODO' || t.status === 'IN_PROGRESS';

/** Thứ Hai đầu tuần chứa `d`, 00:00 giờ địa phương. */
const startOfWeek = (d: Date) => {
  const s = startOfDay(d);
  return addDays(s, -((s.getDay() + 6) % 7));
};

const fmtDM = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

const Kpi: React.FC<{ label: string; value: React.ReactNode; note?: React.ReactNode; tone?: string }> = ({ label, value, note, tone = 'text-fg' }) => (
  <div className="flex flex-col rounded-card border border-line bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-line-strong motion-reduce:hover:translate-y-0">
    <span className="text-xs text-fg-subtle">{label}</span>
    <span className={`tnum mt-1.5 text-2xl font-semibold ${tone}`}>{value}</span>
    {note && <span className="mt-1 text-2xs text-fg-faint">{note}</span>}
  </div>
);

const Meter: React.FC<{ label: string; value: number; total: number; color: string; detail?: string }> = ({ label, value, total, color, detail }) => {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="group flex items-center gap-3 rounded-control px-1 py-1 text-sm transition hover:bg-raised/60">
      <span className="w-28 shrink-0 truncate text-fg-body group-hover:text-fg">{label}</span>
      <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-raised">
        <span className="absolute inset-y-0 left-0 rounded-full transition-[width]" style={{ width: `${pct}%`, backgroundColor: color }} />
      </span>
      <span className="tnum w-20 shrink-0 text-right text-xs text-fg-subtle" title={detail}>
        {value}{detail ? ` · ${detail}` : ''}
      </span>
    </div>
  );
};

export const TaskReportsPage: React.FC = () => {
  const { user } = useAuth();
  const manager = isManagerRole(user?.role);
  // Quản lý mở báo cáo là để xem tiến độ cả team
  const { tasks, loading, filters, setFilters } = useTasks({ scope: 'all', limit: LIMIT, view: manager ? 'team' : 'mine' });
  const showPeople = filters.view === 'team' && !filters.assignee_id;

  const stats = useMemo(() => {
    const total = tasks.length;
    const done = tasks.filter((t) => t.status === 'DONE').length;
    const cancelled = tasks.filter((t) => t.status === 'CANCELLED').length;
    const open = tasks.filter(isOpen);
    const overdue = open.filter((t) => isOverdue(t.start_at ?? t.due_at));
    const counted = total - cancelled;
    const rate = counted > 0 ? Math.round((done / counted) * 100) : null;

    // Hoàn thành theo tuần, 8 tuần gần nhất (mốc: completed_at, thiếu thì updated_at)
    const thisWeek = startOfWeek(new Date());
    const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(thisWeek, -7 * (WEEKS - 1 - i)));
    const perWeek = new Array(WEEKS).fill(0) as number[];
    tasks.forEach((t) => {
      if (t.status !== 'DONE') return;
      const raw = t.completed_at ?? t.updated_at;
      if (!raw) return;
      const at = new Date(raw).getTime();
      const idx = weeks.findIndex((w, i) => at >= w.getTime() && (i === WEEKS - 1 || at < weeks[i + 1].getTime()));
      if (idx >= 0) perWeek[idx] += 1;
    });
    const trend: BarPoint[] = weeks.map((w, i) => ({
      key: w.toISOString(),
      label: fmtDM(w),
      title: `Tuần ${fmtDM(w)} – ${fmtDM(addDays(w, 6))}`,
      value: perWeek[i],
      detail: `${perWeek[i]} việc hoàn thành`,
    }));

    const byType = TASK_TYPES.map((type: TaskType) => {
      const list = tasks.filter((t) => t.type === type);
      return { type, total: list.length, done: list.filter((t) => t.status === 'DONE').length };
    });
    const byStatus = TASK_STATUSES.map((s) => ({ status: s, count: tasks.filter((t) => t.status === s).length }));
    const openByPriority = TASK_PRIORITIES.map((p: TaskPriority) => ({ priority: p, count: open.filter((t) => t.priority === p).length }));

    // Theo người thực hiện (việc không giao ai tính cho người tạo)
    const people = new Map<number, { name: string; open: number; done: number; overdue: number }>();
    tasks.forEach((t) => {
      const doer = taskDoer(t);
      if (!doer) return;
      const row = people.get(doer.id) ?? { name: doer.name ?? '—', open: 0, done: 0, overdue: 0 };
      if (t.status === 'DONE') row.done += 1;
      if (isOpen(t)) {
        row.open += 1;
        if (isOverdue(t.start_at ?? t.due_at)) row.overdue += 1;
      }
      people.set(doer.id, row);
    });
    const byPerson = [...people.entries()]
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => b.open - a.open || b.done - a.done);

    return { total, done, open: open.length, overdue, rate, trend, byType, byStatus, openByPriority, byPerson, completedThisWeek: perWeek[WEEKS - 1] };
  }, [tasks]);

  const PRIORITY_COLOR: Record<TaskPriority, string> = { HIGH: '#c93a3a', NORMAL: '#3a6fc4', LOW: '#a3a9b3' };

  return (
    <TasksShell
      title="Báo cáo tiến độ"
      description={
        tasks.length >= LIMIT
          ? `Tính trên ${LIMIT} công việc gần nhất.`
          : filters.view === 'team' ? 'Tình hình hoàn thành công việc của cả team.' : 'Tình hình hoàn thành công việc của bạn.'
      }
    >
      {({ openEdit }) => (
        <>
        <TaskViewControl
          view={filters.view ?? 'mine'}
          onViewChange={(view) => setFilters({ ...filters, view, assignee_id: undefined })}
          assigneeId={filters.assignee_id}
          onAssigneeChange={(assignee_id) => setFilters({ ...filters, assignee_id })}
        />
        {loading && tasks.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}</div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Tổng công việc" value={stats.total} note={`${stats.open} việc đang mở`} />
              <Kpi label="Đã hoàn thành" value={stats.done} note={`${stats.completedThisWeek} việc trong tuần này`} tone="text-ok" />
              <Kpi label="Quá hạn" value={stats.overdue.length} note="Chưa xong, đã qua giờ hẹn" tone={stats.overdue.length ? 'text-danger' : 'text-fg'} />
              <Kpi label="Tỉ lệ hoàn thành" value={stats.rate === null ? '—' : `${stats.rate}%`} note="Không tính việc đã huỷ" />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Panel title="Hoàn thành theo tuần" subtitle={`${WEEKS} tuần gần nhất`} className="lg:col-span-2">
                <BarTrend points={stats.trend} emptyText="Chưa có việc nào hoàn thành" height={220} />
              </Panel>

              <Panel title="Theo trạng thái">
                <div className="flex flex-col gap-1">
                  {stats.byStatus.map(({ status, count }) => (
                    <Meter key={status} label={TASK_STATUS_LABEL[status]} value={count} total={stats.total} color={TASK_STATUS_COLOR[status]} />
                  ))}
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Panel title="Theo công đoạn" subtitle="Số việc · phần trăm đã xong">
                <div className="flex flex-col gap-1">
                  {stats.byType.map(({ type, total, done }) => (
                    <Meter
                      key={type}
                      label={TASK_TYPE_LABEL[type]}
                      value={total}
                      total={stats.total}
                      color={TASK_TYPE_COLOR[type]}
                      detail={total ? `${Math.round((done / total) * 100)}%` : undefined}
                    />
                  ))}
                </div>
              </Panel>

              <Panel title="Việc đang mở theo ưu tiên">
                <div className="flex flex-col gap-1">
                  {stats.openByPriority.map(({ priority, count }) => (
                    <Meter key={priority} label={TASK_PRIORITY_LABEL[priority]} value={count} total={stats.open} color={PRIORITY_COLOR[priority]} />
                  ))}
                </div>
              </Panel>
            </div>

            {showPeople && (
              <Panel title="Theo thành viên" subtitle="Người thực hiện · việc đang mở / quá hạn / đã xong" bodyClassName="p-0">
                {stats.byPerson.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-fg-faint">Chưa có công việc nào.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead>
                        <tr className="border-b border-divider text-left text-xs text-fg-subtle">
                          <th className="px-4 py-2 font-medium">Thành viên</th>
                          <th className="w-24 px-4 py-2 text-right font-medium">Đang mở</th>
                          <th className="w-24 px-4 py-2 text-right font-medium">Quá hạn</th>
                          <th className="w-24 px-4 py-2 text-right font-medium">Đã xong</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.byPerson.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => setFilters({ ...filters, assignee_id: p.id })}
                            title="Xem riêng việc của người này"
                            className="cursor-pointer border-b border-divider transition-colors last:border-b-0 hover:bg-raised/50"
                          >
                            <td className="px-4 py-2.5 font-medium text-fg">{p.name}</td>
                            <td className="tnum px-4 py-2.5 text-right text-fg-body">{p.open}</td>
                            <td className={`tnum px-4 py-2.5 text-right ${p.overdue ? 'font-medium text-danger' : 'text-fg-faint'}`}>{p.overdue}</td>
                            <td className="tnum px-4 py-2.5 text-right text-ok">{p.done}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            )}

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-fg">Việc quá hạn cần xử lý</h2>
              <TaskListBox
                tasks={stats.overdue}
                onOpen={openEdit}
                emptyTitle="Không có việc quá hạn"
                emptyText="Mọi việc đang đúng tiến độ."
              />
            </section>
          </div>
        )}
        </>
      )}
    </TasksShell>
  );
};

export default TaskReportsPage;
