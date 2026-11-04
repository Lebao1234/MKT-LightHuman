import React, { useMemo } from 'react';
import { TaskViewControl } from './TaskViewControl';
import { useTasks, TaskScope } from '../../hooks/useTasks';
import { TaskType, TaskStatus, TASK_TYPE_LABEL, TASK_STATUS_LABEL } from '../../types/task';
import { toolbarSelect } from '../../components/common/ui';
import { TasksShell } from './TasksShell';
import { TaskListBox } from './TaskRow';

const SCOPES: { value: TaskScope; label: string }[] = [
  { value: 'all',      label: 'Tất cả' },
  { value: 'today',    label: 'Hôm nay' },
  { value: 'upcoming', label: '7 ngày tới' },
  { value: 'overdue',  label: 'Quá hạn' },
];

/** /tasks — toàn bộ công việc, lọc theo khoảng thời gian, loại và trạng thái. */
export const TasksPage: React.FC = () => {
  const { tasks, loading, filters, setFilters } = useTasks({ scope: 'all', view: 'mine' });

  const openCount = useMemo(
    () => tasks.filter((t) => t.status === 'TODO' || t.status === 'IN_PROGRESS').length,
    [tasks]
  );

  return (
    <TasksShell
      title="Danh sách công việc"
      description={loading ? 'Đang tải…' : `${tasks.length} việc · ${openCount} chưa hoàn thành`}
    >
      {({ openEdit }) => (
        <>
          <TaskViewControl
            view={filters.view ?? 'mine'}
            onViewChange={(view) => setFilters({ ...filters, view, assignee_id: undefined })}
            assigneeId={filters.assignee_id}
            onAssigneeChange={(assignee_id) => setFilters({ ...filters, assignee_id })}
          />

          <div className="flex flex-wrap items-center gap-2">
            {SCOPES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setFilters({ ...filters, scope: s.value })}
                aria-pressed={filters.scope === s.value}
                className={`h-8 cursor-pointer rounded-control border px-3 text-xs transition ${
                  filters.scope === s.value
                    ? 'border-line-strong bg-raised font-medium text-fg'
                    : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg'
                }`}
              >
                {s.label}
              </button>
            ))}

            <div className="mx-1 h-4 w-px bg-line" />

            <select
              value={filters.type ?? ''}
              onChange={(e) => setFilters({ ...filters, type: e.target.value as TaskType | '' })}
              className={toolbarSelect}
              aria-label="Lọc theo loại"
            >
              <option value="">Mọi loại</option>
              {(Object.keys(TASK_TYPE_LABEL) as TaskType[]).map((t) => (
                <option key={t} value={t}>{TASK_TYPE_LABEL[t]}</option>
              ))}
            </select>

            <select
              value={filters.status ?? ''}
              onChange={(e) => setFilters({ ...filters, status: e.target.value as TaskStatus | '' })}
              className={toolbarSelect}
              aria-label="Lọc theo trạng thái"
            >
              <option value="">Mọi trạng thái</option>
              {(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((t) => (
                <option key={t} value={t}>{TASK_STATUS_LABEL[t]}</option>
              ))}
            </select>
          </div>

          <TaskListBox tasks={tasks} loading={loading} onOpen={openEdit} />
        </>
      )}
    </TasksShell>
  );
};

export default TasksPage;
