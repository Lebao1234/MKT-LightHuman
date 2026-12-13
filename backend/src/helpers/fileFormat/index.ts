/**
 * Nhận diện định dạng tài nguyên (cột `assets.format`), chia theo nguồn:
 *   image.ts — ảnh (đuôi tệp / MIME image/*)
 *   link.ts  — tài nguyên thêm bằng đường link (Google Drive, PDF…)
 *   file.ts  — tệp tải lên từ máy (Word, Excel, PowerPoint, PDF, nén…)
 */
export type { AssetFormat } from './types';
export { IMAGE_EXTENSIONS, isImageFile } from './image';
export { LINK_FORMAT_RULES, detectLinkFormat } from './link';
export { detectUploadedFileFormat } from './file';
