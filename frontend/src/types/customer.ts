import type { UserSummary } from './media';

/* Khớp model Customer / CustomerContact / CustomerDocument ở backend/prisma/schema.prisma */

export const CUSTOMER_TYPES = ['BUSINESS', 'INDIVIDUAL'] as const;
export const CUSTOMER_STATUSES = ['ACTIVE', 'PAUSED', 'INACTIVE'] as const;
export const CUSTOMER_STAGES = ['LEAD', 'CONTACTED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;

export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export type CustomerStage = (typeof CUSTOMER_STAGES)[number];

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = {
  BUSINESS:   'Doanh nghiệp',
  INDIVIDUAL: 'Cá nhân',
};

export const CUSTOMER_STATUS_LABEL: Record<CustomerStatus, string> = {
  ACTIVE:   'Đang hợp tác',
  PAUSED:   'Tạm dừng',
  INACTIVE: 'Ngừng hợp tác',
};

export const CUSTOMER_STATUS_COLOR: Record<CustomerStatus, string> = {
  ACTIVE:   '#12805c',
  PAUSED:   '#d97706',
  INACTIVE: '#a3a9b3',
};

export const CUSTOMER_STAGE_LABEL: Record<CustomerStage, string> = {
  LEAD:        'Tiềm năng',
  CONTACTED:   'Đã liên hệ',
  PROPOSAL:    'Đã gửi đề xuất',
  NEGOTIATION: 'Đang thương lượng',
  WON:         'Đã ký hợp đồng',
  LOST:        'Không thành',
};

export const CUSTOMER_STAGE_COLOR: Record<CustomerStage, string> = {
  LEAD:        '#a3a9b3',
  CONTACTED:   '#3a6fc4',
  PROPOSAL:    '#7c5cc4',
  NEGOTIATION: '#c98a1a',
  WON:         '#12805c',
  LOST:        '#c93a3a',
};

export interface CustomerContact {
  id: number;
  customer_id: number;
  name: string;
  position: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerDocument {
  id: number;
  customer_id: number;
  file_name: string | null;
  file_url: string;
  uploaded_by: number | null;
  uploader?: { id: number; name: string | null } | null;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  customer_type: CustomerType;
  industry: string | null;
  business_field: string | null;
  address: string | null;
  tax_code: string | null;
  status: CustomerStatus;
  stage: CustomerStage;
  website: string | null;
  note: string | null;
  owner_id: number | null;
  owner?: UserSummary | null;
  created_at: string;
  updated_at: string;
  /** Danh sách: chỉ người liên hệ chính. Chi tiết: toàn bộ. */
  contacts: CustomerContact[];
  documents?: CustomerDocument[];
  _count?: { contacts: number; documents: number };
  can_edit?: boolean;
}
