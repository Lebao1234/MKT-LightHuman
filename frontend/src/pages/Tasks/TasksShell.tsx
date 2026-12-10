import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Plus, List, UserCheck, Columns3, CalendarDays, BarChart3, QrCode } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { pageTitle, primaryButton, toolbarButton } from '../../constants/ui';
import { useTaskMutations } from '../../hooks/useTasks';
import { notify } from '../../lib/notify';
import type { Task } from '../../types/task';
import { TaskFormModal } from './TaskFormModal';
import { TaskShareModal } from './TaskShareModal';

/* ==========================================================================
   KHUNG CHUNG CHO MỌI TRANG CÔNG VIỆC
   --------------------------------------------------------------------------
   Trước đây danh sách, lịch trong trang Công việc và trang Lịch làm việc mỗi
   nơi một kiểu: tiêu đề khác cỡ, form thêm việc khác nhau (form của trang Lịch
   không có giờ kết thúc, không có nhắc hẹn). Giờ năm trang con dùng chung:
   tiêu đề + mô tả, thanh tab giống mục xổ xuống ở sidebar, nút "Thêm công việc"
   và đúng một TaskFormModal.
   ========================================================================== */

const TASK_TABS = [
  { to: '/tasks',          label: 'Danh sách',       icon: List },
  { to: '/tasks/my-tasks', label: 'Việc của tôi',    icon: UserCheck },
  { to: '/tasks/board',    label: 'Bảng Kanban',     icon: Columns3 },
  { to: '/tasks/calendar', label: 'Lịch',            icon: CalendarDays },
  { to: '/tasks/reports',  label: 'Báo cáo tiến độ', icon: BarChart3 },
] as const;

export interface TaskEditor {
  /** Mở form thêm mới; `preset` để điền sẵn (ví dụ ngày bấm trên lịch) */
  openCreate: (preset?: Partial<Task>) => void;
  openEdit: (task: Task) => void;
}

interface Props {
  title: string;
  description?: React.ReactNode;
  /** Nút phụ đặt cạnh "Thêm công việc" */
  actions?: React.ReactNode;
  children: (editor: TaskEditor) => React.ReactNode;
}

export const TasksShell: React.FC<Props> = ({ title, description, actions, children }) => {
  const [editing, setEditing] = useState<Partial<Task> | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { createTask, updateTask } = useTaskMutations();

  const editor: TaskEditor = {
    openCreate: (preset) => { setEditing(preset ?? null); setIsFormOpen(true); },
    openEdit: (task) => { setEditing(task); setIsFormOpen(true); },
  };

  const handleSubmit = async (payload: Partial<Task>) => {
    try {
      if (editing?.id) {
        await updateTask.mutateAsync({ id: editing.id, ...payload });
        notify.success('Đã cập nhật công việc.');
      } else {
        await createTask.mutateAsync(payload);
        notify.success('Đã thêm công việc.');
      }
      setIsFormOpen(false);
    } catch (err) {
      notify.error(err, 'Không lưu được công việc.');
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className={pageTitle}>{title}</h1>
            {description && <p className="mt-1 text-sm text-fg-subtle">{description}</p>}
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <button type="button" className={toolbarButton} onClick={() => setSharing(true)} title="Mã QR để người khác xem lịch tuần của bạn">
              <QrCode className="h-3.5 w-3.5" /> QR lịch tuần
            </button>
            <button type="button" className={primaryButton} onClick={() => editor.openCreate()}>
              <Plus className="h-3.5 w-3.5" strokeWidth={2.1} /> Thêm công việc
            </button>
          </div>
        </div>

        {/* Tab con — cùng thứ tự với mục xổ xuống "Công việc" ở sidebar */}
        <nav aria-label="Trang công việc" className="custom-scrollbar -mx-1 overflow-x-auto px-1">
          <div className="flex w-max items-center gap-1 border-b border-divider">
            {TASK_TABS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  `-mb-px inline-flex h-9 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-[13px] transition ${
                    isActive
                      ? 'border-brand font-medium text-fg'
                      : 'border-transparent text-fg-subtle hover:border-line-strong hover:text-fg'
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </NavLink>
            ))}
          </div>
        </nav>

        {children(editor)}
      </div>

      {sharing && <TaskShareModal onClose={() => setSharing(false)} />}
      {isFormOpen && (
        <TaskFormModal
          task={editing as Task | null}
          onClose={() => setIsFormOpen(false)}
          onSubmit={handleSubmit}
        />
      )}
    </AppLayout>
  );
};
