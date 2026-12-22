// Công đoạn sản xuất nội dung — khớp enum TaskType ở backend/prisma/schema.prisma
export const TASK_TYPES      = ['IDEA', 'CONTENT', 'DESIGN', 'SHOOTING', 'EDITING', 'PUBLISHING', 'REPORTING', 'OTHER'] as const;
export const TASK_STATUSES   = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE', 'CANCELLED'] as const;
export const TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
// Chu kỳ việc lặp lại — khớp enum TaskRepeat ở backend
export const TASK_REPEATS    = ['DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY'] as const;

export type TaskType     = (typeof TASK_TYPES)[number];
export type TaskStatus   = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskRepeat   = (typeof TASK_REPEATS)[number];

export const TASK_REPEAT_LABEL: Record<TaskRepeat, string> = {
  DAILY:    'Hằng ngày',
  WEEKDAYS: 'Ngày làm việc (T2–T6)',
  WEEKLY:   'Hằng tuần',
  MONTHLY:  'Hằng tháng',
};

export interface Task {
  id: number;
  title: string;
  description?: string | null;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;

  start_at?: string | null;
  end_at?: string | null;
  due_at?: string | null;
  all_day: boolean;

  location?: string | null;
  note?: string | null;
  remind_before_minutes?: number | null;
  reminded_at?: string | null;

  /** Việc lặp lại: đánh Xong thì backend tạo lần kế tiếp */
  repeat_rule?: TaskRepeat | null;
  repeat_until?: string | null;
  repeat_parent_id?: number | null;
  /** Chỉ có trong phản hồi PUT khi vừa đánh Xong một việc lặp */
  next_occurrence?: { id: number; start_at: string | null; due_at: string | null } | null;

  post_id?: number | null;
  campaign_id?: number | null;
  post?: { id: number; title: string; type: string; status: string } | null;
  campaign?: { id: number; name: string; status: string } | null;

  owner_id: number;
  /** Người thực hiện; null = người tạo tự làm */
  assignee_id?: number | null;
  owner?: TaskPerson | null;
  assignee?: TaskPerson | null;
  collaborators?: { user_id: number; user: TaskPerson }[];
  collaborator_ids?: number[];
  completed_at?: string | null;
  created_at: string;
  updated_at: string;

  // Cờ quyền do backend tính (xem TaskController.present)
  can_edit?: boolean;
  can_delete?: boolean;
  can_reassign?: boolean;
}

export interface TaskPerson {
  id: number;
  name: string | null;
  avatar_url?: string | null;
}

/** Góc nhìn danh sách việc — khớp `view` ở backend/src/schemas/task.ts */
export type TaskView = 'mine' | 'assigned_by_me' | 'team';

export const TASK_VIEW_LABEL: Record<TaskView, string> = {
  mine:           'Việc của tôi',
  assigned_by_me: 'Tôi đã giao',
  team:           'Cả team',
};

/** Người đang chịu trách nhiệm làm việc này. */
export const taskDoer = (task: Pick<Task, 'assignee' | 'owner'>): TaskPerson | null =>
  task.assignee ?? task.owner ?? null;

export interface TaskSummary {
  today: Task[];
  overdueCount: number;
  openCount: number;
  /** Số việc "Đăng bài" trong hôm nay */
  publishingToday: number;
}

/** Loại mặc định khi tạo việc mới. */
export const DEFAULT_TASK_TYPE: TaskType = 'CONTENT';

export const TASK_TYPE_LABEL: Record<TaskType, string> = {
  IDEA:       'Lên ý tưởng',
  CONTENT:    'Viết nội dung',
  DESIGN:     'Thiết kế',
  SHOOTING:   'Quay chụp',
  EDITING:    'Dựng / hậu kỳ',
  PUBLISHING: 'Đăng bài',
  REPORTING:  'Đo lường số liệu',
  OTHER:      'Khác',
};

/** Màu nhận diện từng công đoạn — dùng cho chấm màu trên lịch và biểu đồ báo cáo. */
export const TASK_TYPE_COLOR: Record<TaskType, string> = {
  IDEA:       '#d97706',
  CONTENT:    '#3a6fc4',
  DESIGN:     '#a855f7',
  SHOOTING:   '#db2777',
  EDITING:    '#0d9488',
  PUBLISHING: '#12805c',
  REPORTING:  '#64748b',
  OTHER:      '#a3a9b3',
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  TODO:        'Chưa làm',
  IN_PROGRESS: 'Đang làm',
  REVIEW:      'Chờ duyệt',
  DONE:        'Hoàn thành',
  CANCELLED:   'Đã huỷ',
};

// Màu chỉ nằm ở chấm 6px cạnh tên việc
export const TASK_STATUS_DOT: Record<TaskStatus, string> = {
  TODO:        'bg-[#a3a9b3]',
  IN_PROGRESS: 'bg-[#3a6fc4]',
  REVIEW:      'bg-[#c98a1a]',
  DONE:        'bg-[#12805c]',
  CANCELLED:   'bg-[#c93a3a]',
};

/** Màu chấm trạng thái dạng mã màu, dùng cho StatusBadge. */
export const TASK_STATUS_COLOR: Record<TaskStatus, string> = {
  TODO:        '#a3a9b3',
  IN_PROGRESS: '#3a6fc4',
  REVIEW:      '#c98a1a',
  DONE:        '#12805c',
  CANCELLED:   '#c93a3a',
};

export const TASK_STATUS_CLASS: Record<TaskStatus, string> = {
  TODO:        'border border-gray-300 text-gray-700 bg-gray-50/60 dark:border-gray-600 dark:text-gray-300 dark:bg-gray-800/30',
  IN_PROGRESS: 'border border-blue-400 text-blue-600 bg-blue-50/60 dark:border-blue-400 dark:text-blue-400 dark:bg-blue-950/20',
  REVIEW:      'border border-amber-400 text-amber-700 bg-amber-50/60 dark:border-amber-500 dark:text-amber-400 dark:bg-amber-950/20',
  DONE:        'border border-emerald-500 text-emerald-700 bg-emerald-50/60 dark:border-emerald-400 dark:text-emerald-400 dark:bg-emerald-950/20',
  CANCELLED:   'border border-rose-200 text-rose-600 bg-rose-100/80 dark:border-rose-900/60 dark:text-rose-400 dark:bg-rose-950/40',
};

export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = {
  LOW:    'Thấp',
  NORMAL: 'Bình thường',
  HIGH:   'Cao',
};

/** Tên bài đăng / chiến dịch mà việc đang gắn vào, để hiện cạnh tiêu đề việc. */
export const taskTargetLabel = (task: Pick<Task, 'post' | 'campaign'>): string | null =>
  task.post?.title ?? task.campaign?.name ?? null;

export const REMIND_OPTIONS: { value: number | ''; label: string }[] = [
  { value: '',   label: 'Không nhắc' },
  { value: 5,    label: 'Trước 5 phút' },
  { value: 15,   label: 'Trước 15 phút' },
  { value: 30,   label: 'Trước 30 phút' },
  { value: 60,   label: 'Trước 1 giờ' },
  { value: 1440, label: 'Trước 1 ngày' },
];
