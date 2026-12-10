/** Quy tắc nhận diện định dạng tài nguyên từ liên kết Google Drive / PDF. */
export const DRIVE_FORMAT_RULES = [
  { pattern: /docs\.google\.com\/document/i, format: 'docs' },
  { pattern: /docs\.google\.com\/spreadsheets/i, format: 'sheets' },
  { pattern: /docs\.google\.com\/presentation/i, format: 'slides' },
  { pattern: /drive\.google\.com\/drive\/folders/i, format: 'folder' },
  { pattern: /drive\.google\.com\/file|\/file\/d\//i, format: 'drive_file' },
  { pattern: /\.pdf($|\?)/i, format: 'pdf' },
] as const;

export const detectDriveFormat = (url: string): string => {
  if (!url) return 'docs';
  const matched = DRIVE_FORMAT_RULES.find((rule) => rule.pattern.test(url));
  return matched ? matched.format : 'docs';
};

export const detectUploadedFileFormat = (fileName: string, mimeType?: string): string => {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (['doc', 'docx'].includes(ext) || mimeType?.includes('word')) return 'docs';
  if (['xls', 'xlsx', 'csv'].includes(ext) || mimeType?.includes('spreadsheet') || mimeType?.includes('csv')) return 'sheets';
  if (['ppt', 'pptx'].includes(ext) || mimeType?.includes('presentation')) return 'slides';
  if (['pdf'].includes(ext) || mimeType?.includes('pdf')) return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) || mimeType?.startsWith('image/')) return 'image';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  return 'other';
};

export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

