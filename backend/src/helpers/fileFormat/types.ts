/**
 * Giá trị cột `assets.format`. Frontend dựa vào đây để chọn icon / cách mở.
 * Thêm định dạng mới thì cập nhật cả frontend/src/utils/resourceFormat.ts.
 */
export type AssetFormat =
  | 'docs'
  | 'sheets'
  | 'slides'
  | 'pdf'
  | 'image'
  | 'archive'
  | 'folder'
  | 'drive_file'
  | 'other';

/** Lấy phần mở rộng (chữ thường, không dấu chấm) từ tên tệp; không có thì ''. */
export const getExtension = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot + 1).toLowerCase();
};
