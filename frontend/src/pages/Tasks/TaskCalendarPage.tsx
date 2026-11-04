import React, { useState } from 'react';
import { TasksShell } from './TasksShell';
import { TaskCalendar } from './TaskCalendar';
import { TaskViewControl } from './TaskViewControl';
import type { TaskView } from '../../types/task';

/**
 * /tasks/calendar — lịch tháng của công việc.
 * Thêm / sửa đều qua cùng TaskFormModal với các trang công việc khác.
 */
export const TaskCalendarPage: React.FC = () => {
  const [view, setView] = useState<TaskView>('mine');
  const [assigneeId, setAssigneeId] = useState<number | undefined>();

  return (
    <TasksShell title="Lịch công việc" description="Bấm vào việc để sửa · rê chuột vào một ngày rồi bấm + để thêm việc.">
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
