import React, { useState } from 'react';
import { TasksShell } from './TasksShell';
import { TaskCalendar } from './TaskCalendar';
import { TaskViewControl } from './TaskViewControl';
import { useReadOnly } from '../../hooks/useReadOnly';
import type { TaskView } from '../../types/task';

/**
 * /tasks/calendar — lịch tháng của công việc.
 * Thêm / sửa đều qua cùng TaskFormModal với các trang công việc khác.
 */
export const TaskCalendarPage: React.FC = () => {
  const readOnly = useReadOnly();
  const [view, setView] = useState<TaskView>(readOnly ? 'team' : 'mine');
  const [assigneeId, setAssigneeId] = useState<number | undefined>();

  return (
    <TasksShell title="Lịch công việc" description="Bấm vào một ngày để xem tổng quan việc trong ngày và thêm việc mới · bấm thẳng vào việc để sửa.">
      {({ openEdit, openCreate }) => (
        <>
          <TaskViewControl view={view} onViewChange={setView} assigneeId={assigneeId} onAssigneeChange={setAssigneeId} />
          <TaskCalendar
            view={view}
            assigneeId={assigneeId}
            onSelectTask={openEdit}
            onCreateAt={(iso) => openCreate({ start_at: iso })}
          />
        </>
      )}
    </TasksShell>
  );
};

export default TaskCalendarPage;
