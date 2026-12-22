import React, { useState } from 'react';
import { TaskViewControl } from './TaskViewControl';
import { useReadOnly } from '../../hooks/useReadOnly';
import { MapPin, Repeat } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { notify } from '../../lib/notify';
import {
  Task,
  TaskStatus,
  TASK_STATUSES,
  TASK_STATUS_COLOR,
  TASK_STATUS_LABEL,
  taskTargetLabel,
} from '../../types/task';
import { formatDate, formatTimeRange, isTaskOverdue } from '../../utils/datetime';
import { TasksShell } from './TasksShell';

/* ==========================================================================
   BẢNG KANBAN — /tasks/board
   --------------------------------------------------------------------------
   Bốn cột theo trạng thái, kéo thẻ sang cột khác để đổi trạng thái. Cùng cách
   dựng với Kanban bài đăng (components/Media/PostKanban) để hai bảng nhìn
   và thao tác giống nhau.
   ========================================================================== */

const TaskCard: React.FC<{ task: Task; onOpen: (t: Task) => void; onDragStart: (id: number) => void }> = ({ task, onOpen, onDragStart }) => {
  const done = task.status === 'DONE' || task.status === 'CANCELLED';
  const when = task.start_at ? formatTimeRange(task.start_at, task.end_at) : task.due_at ? `Hạn ${formatDate(task.due_at)}` : null;
  const late = !done && isTaskOverdue(task);
  const target = taskTargetLabel(task);

  return (
    <button
      type="button"
      draggable={task.can_edit !== false}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(task.id));
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(task.id);
      }}
      onClick={() => onOpen(task)}
      className="block w-full cursor-grab rounded-control border border-line bg-surface p-3 text-left text-xs shadow-card transition hover:-translate-y-0.5 hover:border-line-strong active:cursor-grabbing motion-reduce:hover:translate-y-0"
    >
      {task.priority === 'HIGH' && !done && (
        <div className="mb-1.5 flex items-center text-2xs font-medium text-danger">
          Ưu tiên cao
        </div>
      )}
      <p className={`line-clamp-3 text-sm leading-snug ${done ? 'text-fg-faint line-through' : 'font-medium text-fg'}`}>
        {task.repeat_rule && <Repeat className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-brand-text" aria-label="Việc lặp lại" />}
        {task.title}
      </p>
      {target && <p className="mt-1.5 truncate text-2xs text-fg-subtle">{target}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-fg-faint">
        {when ? <span className={`tnum ${late ? 'font-medium text-danger' : ''}`}>{when}</span> : <span className="italic">Chưa xếp lịch</span>}
        {task.location && (
          <span className="inline-flex max-w-full items-center gap-0.5 truncate"><MapPin className="h-3 w-3 shrink-0" />{task.location}</span>
        )}
      </div>
    </button>
  );
};

export const TaskBoardPage: React.FC = () => {
  const readOnly = useReadOnly();
  const { tasks, loading, updateTask, filters, setFilters } = useTasks({ scope: 'all', limit: 500, view: readOnly ? 'team' : 'mine' });
  const [dragId, setDragId] = useState<number | null>(null);
  const [overStatus, setOverStatus] = useState<TaskStatus | null>(null);

  const drop = async (status: TaskStatus) => {
    const task = tasks.find((t) => t.id === dragId);
    setDragId(null);
    setOverStatus(null);
    if (!task || task.status === status) return;
    try {
      await updateTask.mutateAsync({ id: task.id, status });
      notify.success(`Đã chuyển “${task.title}” sang ${TASK_STATUS_LABEL[status]}.`);
    } catch (err) {
      notify.error(err, 'Không đổi được trạng thái.');
    }
  };

  return (
    <TasksShell title="Bảng Kanban" description="Kéo thẻ sang cột khác để đổi trạng thái công việc.">
      {({ openEdit, openCreate }) => (
        <>
        <TaskViewControl
          view={filters.view ?? 'mine'}
          onViewChange={(view) => setFilters({ ...filters, view, assignee_id: undefined })}
          assigneeId={filters.assignee_id}
          onAssigneeChange={(assignee_id) => setFilters({ ...filters, assignee_id })}
        />
        <div className="custom-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
          {TASK_STATUSES.map((status) => {
            const items = tasks.filter((t) => t.status === status);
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
                className={`flex w-[272px] shrink-0 flex-col rounded-card border bg-surface-alt transition ${
                  overStatus === status ? 'border-brand' : 'border-line'
                }`}
              >
                <header className="flex items-center gap-2 px-3 py-2.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: TASK_STATUS_COLOR[status] }} />
                  <span className="text-xs font-semibold text-fg">{TASK_STATUS_LABEL[status]}</span>
                  <span className="tnum ml-auto text-xs text-fg-faint">{items.length}</span>
                </header>
                <div className="flex min-h-[140px] flex-col gap-2 px-2 pb-2">
                  {loading && items.length === 0 && <div className="skeleton h-20" />}
                  {items.map((t) => (
                    <TaskCard key={t.id} task={t} onOpen={openEdit} onDragStart={setDragId} />
                  ))}
                  {status === 'TODO' && !loading && (
                    <button
                      type="button"
                      onClick={() => openCreate({ status: 'TODO' })}
                      className="cursor-pointer rounded-control border border-dashed border-line px-3 py-2 text-left text-xs text-fg-subtle transition hover:border-line-strong hover:bg-surface hover:text-fg"
                    >
                      + Thêm việc
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        </>
      )}
    </TasksShell>
  );
};

export default TaskBoardPage;
