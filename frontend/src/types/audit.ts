import type { UserSummary } from './media';

export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE';

/** Model được ghi nhật ký — khớp AUDITED_MODELS ở backend/src/helpers/audit.ts. */
export type AuditEntity =
  | 'User' | 'Channel' | 'ChannelMetric' | 'Campaign' | 'CampaignPlanShare' | 'Post' | 'PostMetric'
  | 'PostDocument' | 'Exchange' | 'Task' | 'Asset' | 'Kpi' | 'Customer' | 'CustomerContact'
  | 'CustomerDocument' | 'TeamReportShare' | 'AdminTool';

export interface AuditLogEntry {
  id: number;
  action: AuditAction;
  entity: AuditEntity;
  entity_id: string | null;
  entity_label: string | null;
  /** { field: [trước, sau] } — giá trị đã chuẩn hoá (ngày là chuỗi ISO, trường nhạy cảm đã ẩn) */
  changes: Record<string, [unknown, unknown]> | null;
  created_at: string;
  actor: UserSummary | null;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  next_cursor: number | null;
}

export interface AuditLogFilters {
  actor_id?: number;
  entity?: AuditEntity;
  action?: AuditAction;
  /** YYYY-MM-DD */
  from?: string;
  to?: string;
}

export const AUDIT_ENTITY_LABEL: Record<AuditEntity, string> = {
  User: 'Người dùng',
  Channel: 'Kênh',
  ChannelMetric: 'Số liệu kênh',
  Campaign: 'Chiến dịch',
  CampaignPlanShare: 'Link kế hoạch chiến dịch',
  Post: 'Bài đăng',
  PostMetric: 'Số liệu bài đăng',
  PostDocument: 'Tệp bài đăng',
  Exchange: 'Ghi chú',
  Task: 'Công việc',
  Asset: 'Tài nguyên',
  Kpi: 'KPI',
  Customer: 'Khách hàng',
  CustomerContact: 'Người liên hệ',
  CustomerDocument: 'Tệp khách hàng',
  TeamReportShare: 'QR báo cáo team',
  AdminTool: 'Công cụ quản trị',
};

export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  CREATE: 'Thêm',
  UPDATE: 'Sửa',
  DELETE: 'Xoá',
};
