import type { AppNotification, NotificationRefType } from '../context/SocketContext';

/** Đường dẫn mở đối tượng của một thông báo, hoặc null nếu không trỏ tới đâu. */
export const notificationLink = (n: Pick<AppNotification, 'refType' | 'refId'>): string | null => {
  if (n.refType === 'post' && n.refId) return `/media/posts/${n.refId}`;
  if (n.refType === 'campaign' && n.refId) return `/media/campaigns?id=${n.refId}`;
  if (n.refType === 'task') return '/tasks';
  return null;
};

export const NOTIFICATION_REF_LABEL: Record<NotificationRefType, string> = {
  post: 'Mở bài đăng',
  campaign: 'Mở chiến dịch',
  task: 'Mở công việc',
};
