/**
 * Danh mục tài nguyên truyền thông — dùng chung cho trang Tài nguyên thương
 * hiệu, form thêm tài liệu và Kho tệp tin (tệp tải lên ở đó mặc định vào
 * "Kho tệp tin"). Thay bộ danh mục CRM cũ (Hợp đồng, Báo giá, Proposal…).
 */
export const RESOURCE_CATEGORIES = [
  'Bộ nhận diện',
  'Mẫu thiết kế',
  'Kịch bản & Nội dung',
  'Ảnh / Video gốc',
  'Kế hoạch & Brief',
  'Báo cáo & Số liệu',
  'Kho tệp tin',
  'Khác',
] as const;

export const DEFAULT_RESOURCE_CATEGORY = RESOURCE_CATEGORIES[0];

/** Danh mục tệp tải lên từ trang Kho tệp tin. */
export const FILE_LIBRARY_CATEGORY = 'Kho tệp tin';
