import React from 'react';
import { Check, MapPin, Trash2 } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Avatar } from '../../components/Media/MediaUi';
import { useAuth } from '../../context/AuthContext';
import { useTaskMutations } from '../../hooks/useTasks';
import { confirmDialog, notify } from '../../lib/notify';
import {
  Task,
  TASK_PRIORITY_LABEL,
  TASK_STATUS_COLOR,
  TASK_STATUS_LABEL,
  TASK_TYPE_LABEL,
  taskTargetLabel,
  taskDoer,
} from '../../types/task';
import { formatDate, formatTimeRange, isOverdue } from '../../utils/datetime';

/** Một dòng công việc — dùng chung cho Danh sách, Việc của tôi và Báo cáo. */
export const TaskRow: React.FC<{ task: Task; onOpen: (task: Task) => void; striped?: boolean }> = ({
  task,
  onOpen,
  striped = false,
}) => {
  const { updateTask, deleteTask } = useTaskMutations();
  const { user } = useAuth();
  const doer = taskDoer(task);
  // Hiện người làm khi không phải mình; hiện người giao khi mình là người được giao
  const assignedToOther = doer && doer.id !== user?.id ? doer : null;
  const assignedBy = task.assignee_id === user?.id && task.owner && task.owner.id !== user?.id ? task.owner : null;

  const done = task.status === 'DONE' || task.status === 'CANCELLED';
  const when = task.start_at
    ? formatTimeRange(task.start_at, task.end_at)
    : task.due_at
      ? `Hạn ${formatDate(task.due_at)}`
      : '';
  const late = !done && isOverdue(task.start_at ?? task.due_at);
  const target = taskTargetLabel(task);

  const toggleDone = () =>
    updateTask.mutate(
      { id: task.id, status: task.status === 'DONE' ? 'TODO' : 'DONE' },
      { onError: (err) => notify.error(err, 'Không đổi được trạng thái.') }
    );

  const remove = async () => {
    if (!(await confirmDialog({ title: `Xoá công việc "${task.title}"?`, danger: true }))) return;
    deleteTask.mutate(task.id, { onError: (err) => notify.error(err, 'Không xoá được công việc.') });
  };

  return (
    <div
      className={`flex items-center gap-3 border-b border-divider px-4 transition-colors last:border-b-0 hover:bg-raised/60 ${
        striped ? 'bg-surface-alt' : ''
      }`}
      style={{ minHeight: 44 }}
    >
      <button
        type="button"
        onClick={toggleDone}
        title={task.status === 'DONE' ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
        className={`flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded border transition ${
          task.status === 'DONE' ? 'border-ok bg-ok text-white' : 'border-line-strong hover:border-fg-subtle dark:border-line-input'
        }`}
      >
        {task.status === 'DONE' && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>

      <button type="button" onClick={() => onOpen(task)} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 py-2 text-left">
        <span className={`truncate text-[13px] ${done ? 'text-fg-faint line-through' : 'font-medium text-fg'}`}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-fg-faint">
          <span>{TASK_TYPE_LABEL[task.type]}</span>
          {when ? (
            <span className={`tnum ${late ? 'font-medium text-danger' : ''}`}>{when}</span>
          ) : (
            <span className="italic text-fg-subtle">Chưa xếp lịch</span>
          )}
          {target && <span className="max-w-[220px] truncate">· {target}</span>}
          {assignedBy && <span className="truncate">· {assignedBy.name} giao</span>}
          {task.location && (
            <span className="inline-flex max-w-[180px] items-center gap-1 truncate">
              <MapPin className="h-3 w-3 shrink-0" /> {task.location}
            </span>
          )}
        </span>
      </button>

      {task.priority === 'HIGH' && !done && (
        <span className="hidden shrink-0 whitespace-nowrap text-[12px] font-medium text-danger sm:inline">
          Ưu tiên {TASK_PRIORITY_LABEL.HIGH.toLowerCase()}
        </span>
      )}

      {assignedToOther && (
        <span className="hidden shrink-0 items-center gap-1.5 text-xs text-fg-subtle md:inline-flex" title={`Người thực hiện: ${assignedToOther.name ?? ''}`}>
          <Avatar name={assignedToOther.name ?? '?'} src={assignedToOther.avatar_url} size={20} />
          <span className="max-w-[110px] truncate">{assignedToOther.name}</span>
        </span>
      )}

      <span className="hidden w-[104px] shrink-0 sm:block">
        <StatusBadge label={TASK_STATUS_LABEL[task.status]} color={TASK_STATUS_COLOR[task.status]} />
      </span>

      {task.can_delete !== false ? (
      <button
        type="button"
        onClick={remove}
        title="Xoá công việc"
        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-fg-faint transition hover:bg-raised hover:text-danger"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      ) : (
        <span className="h-7 w-7 shrink-0" aria-hidden />
      )}
    </div>
  );
};

/** Khung bọc danh sách dòng công việc, kèm trạng thái rỗng / đang tải. */
export const TaskListBox: React.FC<{
  tasks: Task[];
  loading?: boolean;
  onOpen: (task: Task) => void;
  emptyTitle?: string;
  emptyText?: string;
}> = ({ tasks, loading, onOpen, emptyTitle = 'Chưa có công việc nào', emptyText = 'Bấm “Thêm công việc” để ghi việc đầu tiên.' }) => (
  <div className="overflow-hidden rounded-card border border-line bg-surface">
    {loading && tasks.length === 0 ? (
      <div className="px-4 py-10 text-center text-xs text-fg-faint">Đang tải…</div>
    ) : tasks.length === 0 ? (
      <div className="flex flex-col items-center gap-1.5 px-4 py-14 text-center">
        <p className="text-[13px] font-medium text-fg">{emptyTitle}</p>
        <p className="text-xs text-fg-subtle">{emptyText}</p>
      </div>
    ) : (
      tasks.map((t, i) => <TaskRow key={t.id} task={t} onOpen={onOpen} striped={i % 2 === 1} />)
    )}
  </div>
);
