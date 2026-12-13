import { isImageFile } from './image';
import { getExtension, type AssetFormat } from './types';

/* ── ĐỊNH DẠNG TỆP TẢI LÊN ──────────────────────────────────────────────────
   Nhận diện tệp tải trực tiếp từ máy (Word, Excel, PowerPoint, PDF, nén…)
   theo phần mở rộng hoặc MIME type. Ảnh được xử lý riêng ở image.ts.       */

interface FileFormatRule {
  format: AssetFormat;
  extensions: readonly string[];
  /** Khớp theo MIME type (bỏ trống nếu chỉ xét đuôi tệp). */
  matchMime?: (mimeType: string) => boolean;
}

/** Tài liệu văn phòng — xét trước ảnh. */
const DOCUMENT_RULES: readonly FileFormatRule[] = [
  { format: 'docs', extensions: ['doc', 'docx'], matchMime: (m) => m.includes('word') },
  { format: 'sheets', extensions: ['xls', 'xlsx', 'csv'], matchMime: (m) => m.includes('spreadsheet') || m.includes('csv') },
  { format: 'slides', extensions: ['ppt', 'pptx'], matchMime: (m) => m.includes('presentation') },
  { format: 'pdf', extensions: ['pdf'], matchMime: (m) => m.includes('pdf') },
];

/** Tệp nén — xét sau ảnh. */
const ARCHIVE_RULE: FileFormatRule = { format: 'archive', extensions: ['zip', 'rar', '7z'] };

const matches = (rule: FileFormatRule, ext: string, mimeType?: string) =>
  rule.extensions.includes(ext) || Boolean(mimeType && rule.matchMime?.(mimeType));

/**
 * Định dạng của tệp tải lên. Thứ tự xét: tài liệu văn phòng → ảnh → tệp nén;
 * không khớp gì thì 'other'.
 */
export const detectUploadedFileFormat = (fileName: string, mimeType?: string): AssetFormat => {
  const ext = getExtension(fileName);

  const document = DOCUMENT_RULES.find((rule) => matches(rule, ext, mimeType));
  if (document) return document.format;

  if (isImageFile(fileName, mimeType)) return 'image';

  if (matches(ARCHIVE_RULE, ext, mimeType)) return ARCHIVE_RULE.format;

  return 'other';
};
