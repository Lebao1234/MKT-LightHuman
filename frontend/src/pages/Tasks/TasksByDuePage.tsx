import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TasksShell } from './TasksShell';
import api from '../../services/api';
import { withErrorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole } from '../../constants/roles';
import { useUsers } from '../../hooks/useUsers';
import { TASK_STATUS_COLOR, TASK_STATUS_LABEL, TASK_TYPE_LABEL, type Task } from '../../types/task';
import { StatusBadge } from '../../components/common/StatusBadge';

interface TasksByDueResponse {
  counts: {
    overdue: number;
    today: number;
    this_week: number;
    next_week: number;
    later: number;
    no_due: number;
    total: number;
  };
  groups: {
    overdue: Task[];
    today: Task[];
    this_week: Task[];
    next_week: Task[];
    later: Task[];
    no_due: Task[];
  };
}

const GROUP_META: { key: keyof TasksByDueResponse['groups']; title: string; accent: string }[] = [
  { key: 'overdue',   title: 'Trễ hạn',  accent: 'text-danger' },
  { key: 'today',     title: 'Hôm nay',  accent: 'text-amber-600' },
  { key: 'this_week', title: 'Tuần này', accent: 'text-brand' },
  { key: 'next_week', title: 'Tuần sau', accent: 'text-fg' },
  { key: 'later',     title: 'Sau nữa',  accent: 'text-fg-muted' },
  { key: 'no_due',    title: 'Chưa đặt hạn', accent: 'text-fg-subtle' },
];

const TasksByDuePage: React.FC = () => {
  const { user } = useAuth();
  const isManager = isManagerRole(user?.role);
  const { users } = useUsers();
  const [filterUserId, setFilterUserId] = useState<string>('');

  const { data, isLoading } = useQuery({
    queryKey: ['tasksByDue', filterUserId],
    queryFn: () =>
      withErrorMessage(
        async () =>
          (await api.get<TasksByDueResponse>(`/reports/tasks-by-due${filterUserId ? `?user_id=${filterUserId}` : ''}`)).data,
        'Không tải được danh sách task theo hạn.'
      ),
  });

  return (
    <TasksShell
      title="Task theo hạn"
      description="Tổng hợp việc đang mở (Chưa làm, Đang làm, Chờ duyệt) nhóm theo hạn xử lý."
    >
      {({ openEdit }) => (
        <div className="flex flex-col gap-5">
          {isManager && (
            <div className="flex items-center justify-end gap-2">
              <label className="text-xs font-medium text-fg-subtle">Lọc theo người thực hiện:</label>
              <select
                className="h-9 rounded-control border border-line bg-surface px-3 text-sm text-fg"
                value={filterUserId}
                onChange={(e) => setFilterUserId(e.target.value)}
              >
                <option value="">Tất cả thành viên</option>
                {users.filter((u) => u.approved).map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
          )}

          {isLoading ? (
            <p className="py-8 text-center text-sm text-fg-subtle">Đang tải…</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {GROUP_META.map((g) => {
                const items = data?.groups[g.key] ?? [];
                return (
                  <div key={g.key} className="rounded-card border border-line bg-surface p-4">
                    <div className="mb-3 flex items-center justify-between border-b border-divider pb-2">
                      <h2 className={`text-sm font-semibold ${g.accent}`}>{g.title}</h2>
                      <span className="rounded-chip bg-raised px-2 py-0.5 text-xs font-semibold tnum text-fg-muted">
                        {items.length}
                      </span>
                    </div>
                    {items.length === 0 ? (
                      <p className="py-3 text-xs text-fg-faint">Không có công việc.</p>
                    ) : (
                      <ul className="divide-y divide-divider">
                        {items.map((t) => {
                          const due = t.due_at ?? t.start_at;
                          return (
                            <li key={t.id}>
                              <button
                                type="button"
                                onClick={() => openEdit(t)}
                                className="flex w-full items-start justify-between gap-3 py-2.5 text-left transition hover:bg-surface-alt/50 cursor-pointer"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-fg">{t.title}</p>
                                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                                    <span>{TASK_TYPE_LABEL[t.type]}</span>
                                    <span>· {(t.assignee ?? t.owner)?.name ?? '—'}</span>
                                    {due && <span className="tnum">· {new Date(due).toLocaleDateString('vi-VN')}</span>}
                                  </div>
                                </div>
                                <StatusBadge label={TASK_STATUS_LABEL[t.status]} color={TASK_STATUS_COLOR[t.status]} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </TasksShell>
  );
};

export default TasksByDuePage;

