import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import api from '../services/api';
import { notify } from '../lib/notify';
import { Task, TaskSummary, TaskStatus, TaskType, TaskView } from '../types/task';

export type TaskScope = 'today' | 'upcoming' | 'next_month' | 'overdue' | 'all';

interface TaskFilters {
  scope: TaskScope;
  status?: TaskStatus | '';
  type?: TaskType | '';
  from?: string;
  to?: string;
  post_id?: number;
  campaign_id?: number;
  /** Mặc định 200; backend cho tối đa 500 (dùng cho trang báo cáo) */
  limit?: number;
  /** Mặc định 'mine' (việc tôi phải làm) */
  view?: TaskView;
  /** Lọc theo người thực hiện — chỉ có tác dụng với view 'team' */
  assignee_id?: number;
}

const buildQuery = (f: TaskFilters): string => {
  const qs = new URLSearchParams();
  qs.append('scope', f.scope);
  qs.append('limit', String(f.limit ?? 200));
  if (f.status) qs.append('status', f.status);
  if (f.type)   qs.append('type', f.type);
  if (f.from)   qs.append('from', f.from);
  if (f.to)     qs.append('to', f.to);
  if (f.post_id)     qs.append('post_id', String(f.post_id));
  if (f.campaign_id) qs.append('campaign_id', String(f.campaign_id));
  if (f.view)        qs.append('view', f.view);
  if (f.assignee_id) qs.append('assignee_id', String(f.assignee_id));
  return qs.toString();
};

/**
 * Thêm / sửa / xoá công việc. Tách khỏi `useTasks` để các trang con chỉ cần
 * mở form (khung chung TasksShell) không phải kéo theo một truy vấn danh sách.
 */
export const useTaskMutations = () => {
  const queryClient = useQueryClient();

  // Mọi thao tác ghi đều làm mới cả danh sách lẫn khối "Hôm nay" ở trang chủ,
  // nếu không hai chỗ sẽ hiển thị lệch nhau.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['taskSummary'] });
  };

  const createTask = useMutation({
    mutationFn: (payload: Partial<Task>) => api.post('/tasks', payload).then((r) => r.data),
    onSuccess: invalidate,
  });

  const updateTask = useMutation({
    mutationFn: ({ id, ...payload }: Partial<Task> & { id: number }): Promise<Task> =>
      api.put(`/tasks/${id}`, payload).then((r) => r.data),
    onSuccess: (task) => {
      invalidate();
      // Việc lặp vừa xong: báo ở một chỗ cho mọi nơi đánh Xong (ô tích, kanban, form)
      const next = task?.next_occurrence;
      const when = next?.start_at ?? next?.due_at;
      if (when) {
        const d = new Date(when);
        notify.success(`Đã tạo lần tiếp theo: ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}.`);
      }
    },
  });

  const deleteTask = useMutation({
    mutationFn: (id: number) => api.delete(`/tasks/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });

  return { createTask, updateTask, deleteTask };
};

/**
 * Danh sách việc theo đúng bộ lọc truyền vào (không giữ state riêng). Dùng khi
 * bộ lọc đến từ props — vd. lịch tháng: đổi tháng là đổi from/to.
 */
export const useTaskList = (filters: TaskFilters) => {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['tasks', filters],
    queryFn: async () => {
      const res = await api.get(`/tasks?${buildQuery(filters)}`);
      return (res.data?.data ?? []) as Task[];
    },
    placeholderData: keepPreviousData,
  });
  return { tasks: data ?? [], loading: isLoading, refetch };
};

/** Danh sách việc kèm state bộ lọc do trang tự điều khiển. */
export const useTasks = (initial: TaskFilters = { scope: 'all' }) => {
  const [filters, setFilters] = useState<TaskFilters>(initial);
  const { createTask, updateTask, deleteTask } = useTaskMutations();
  const { tasks, loading, refetch } = useTaskList(filters);

  return { tasks, loading, filters, setFilters, refetch, createTask, updateTask, deleteTask };
};

export const taskSummaryQuery = queryOptions({
  queryKey: ['taskSummary'],
  queryFn: async () => (await api.get('/tasks/summary')).data as TaskSummary,
  // Để bản tải sẵn lúc khởi động (xem prefetchHomeSummary) không bị gọi lại
  // ngay khi TaskDock (thanh việc nổi) gắn vào.
  staleTime: 60 * 1000,
});

export const useTaskSummary = () =>
  useQuery({ ...taskSummaryQuery, refetchInterval: 5 * 60 * 1000 });
