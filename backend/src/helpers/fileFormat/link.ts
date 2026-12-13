import type { AssetFormat } from './types';

/* ── ĐỊNH DẠNG LINK ─────────────────────────────────────────────────────────
   Nhận diện tài nguyên được thêm bằng đường link (Google Docs/Sheets/Slides,
   thư mục / tệp Google Drive, link PDF). Quy tắc xét từ trên xuống, khớp
   quy tắc đầu tiên là dừng.                                                 */

interface LinkFormatRule {
  pattern: RegExp;
  format: AssetFormat;
}

export const LINK_FORMAT_RULES: readonly LinkFormatRule[] = [
  { pattern: /docs\.google\.com\/document/i, format: 'docs' },
  { pattern: /docs\.google\.com\/spreadsheets/i, format: 'sheets' },
  { pattern: /docs\.google\.com\/presentation/i, format: 'slides' },
  { pattern: /drive\.google\.com\/drive\/folders/i, format: 'folder' },
  { pattern: /drive\.google\.com\/file|\/file\/d\//i, format: 'drive_file' },
  { pattern: /\.pdf($|\?)/i, format: 'pdf' },
];

/** Định dạng của một đường link; không khớp quy tắc nào (hoặc rỗng) thì 'other'. */
export const detectLinkFormat = (url: string): AssetFormat => {
  if (!url) return 'other';
  return LINK_FORMAT_RULES.find((rule) => rule.pattern.test(url))?.format ?? 'other';
};
