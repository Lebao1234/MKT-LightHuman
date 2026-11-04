export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

/**
 * Ghi chú cá nhân (trang Ghi chú) — lưu cục bộ trên trình duyệt.
 * Có thể gắn với một bài đăng hoặc chiến dịch và đẩy nội dung sang
 * dòng thời gian ghi chú của đối tượng đó.
 */
export interface Note {
  id: string;
  title: string;
  content?: string;
  imageUrl?: string;
  checklist?: ChecklistItem[];
  labels: string[];
  /** `post:12` | `campaign:3` — xem components/common/TargetOptions */
  target?: string | null;
  targetName?: string | null;
  isSyncedToExchange?: boolean;
  archived?: boolean;
  createdAt: string;
}
