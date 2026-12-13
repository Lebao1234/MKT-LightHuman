import { getExtension } from './types';

/* ── ĐỊNH DẠNG ẢNH ──────────────────────────────────────────────────────────
   Nhận diện ảnh theo phần mở rộng hoặc MIME type của tệp tải lên.          */

export const IMAGE_EXTENSIONS: readonly string[] = ['png', 'jpg', 'jpeg', 'webp', 'gif'];

/** Tệp có phải ảnh không — đúng nếu đuôi là ảnh HOẶC MIME bắt đầu bằng `image/`. */
export const isImageFile = (fileName: string, mimeType?: string): boolean =>
  IMAGE_EXTENSIONS.includes(getExtension(fileName)) || Boolean(mimeType?.startsWith('image/'));
