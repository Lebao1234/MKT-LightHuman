import React from 'react';
import { toolbarSelect } from '../../constants/ui';
import { isManagerRole, isViewerRole } from '../../constants/roles';
import { useAuth } from '../../context/AuthContext';
import { useUsers } from '../../hooks/useUsers';
import { TASK_VIEW_LABEL, type TaskView } from '../../types/task';

/**
 * Chọn phạm vi danh sách việc. "Cả team" và lọc theo thành viên chỉ hiện với
 * quản lý (admin, trưởng nhóm) — backend cũng tự thu hẹp nếu nhân viên gửi lên.
 */
export const TaskViewControl: React.FC<{
  view: TaskView;
  onViewChange: (view: TaskView) => void;
  assigneeId?: number;
  onAssigneeChange?: (id: number | undefined) => void;
}> = ({ view, onViewChange, assigneeId, onAssigneeChange }) => {
  const { user } = useAuth();
  const viewer = isViewerRole(user?.role);
  const manager = isManagerRole(user?.role) || viewer;
  const { users } = useUsers();
  // Ban lãnh đạo không có việc riêng: chỉ còn phạm vi "Cả team"
  const views: TaskView[] = viewer ? ['team'] : manager ? ['mine', 'assigned_by_me', 'team'] : ['mine', 'assigned_by_me'];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex h-9 items-stretch rounded-control border border-line bg-raised p-0.5" role="group" aria-label="Phạm vi công việc">
        {views.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => {
              onViewChange(v);
              if (v !== 'team') onAssigneeChange?.(undefined);
            }}
            className={`cursor-pointer whitespace-nowrap rounded-[6px] px-2.5 text-xs transition ${
              view === v ? 'bg-surface font-medium text-fg shadow-xs' : 'text-fg-subtle hover:bg-surface/60 hover:text-fg'
            }`}
          >
            {TASK_VIEW_LABEL[v]}
          </button>
        ))}
      </div>

      {manager && view === 'team' && onAssigneeChange && (
        <select
          value={assigneeId ?? ''}
          onChange={(e) => onAssigneeChange(e.target.value ? Number(e.target.value) : undefined)}
          className={toolbarSelect}
          aria-label="Lọc theo người thực hiện"
        >
          <option value="">Mọi người thực hiện</option>
          {users.filter((u) => u.approved).map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      )}
    </div>
  );
};
