import { z } from 'zod';
import { optionalHttpUrl, optionalId, optionalText, requiredText } from './common';

/**
 * Thư viện tài nguyên thương hiệu (tài liệu, mẫu bài social, mẫu email).
 *
 * `file_url` phải là http(s): đường dẫn này được render thành link và mở bằng
 * window.open ở trang Tài nguyên, nên một giá trị `javascript:` là một lỗ XSS.
 */

export const ASSET_TYPES    = ['DOCUMENT', 'SOCIAL_POST', 'EMAIL_TEMPLATE'] as const;
export const ASSET_STATUSES = ['DRAFT', 'READY', 'PUBLISHED', 'ARCHIVED'] as const;

const tags = z.array(z.string().trim().min(1).max(50)).max(30);

const assetFields = {
  title:       requiredText(300, 'Tiêu đề tài nguyên là bắt buộc.'),
  description: optionalText(5000),
  category:    optionalText(100),
  file_url:    optionalHttpUrl(2000),
  file_name:   optionalText(300),
  format:      optionalText(30),
  tags:        tags.optional(),
  type:        z.enum(ASSET_TYPES).optional(),
  status:      z.enum(ASSET_STATUSES).optional(),
  // Nội dung mẫu email / bài social (tiêu đề, thân thư...). Giới hạn kích
  // thước để không ai nhét được vài MB JSON vào một bản ghi.
  meta: z
    .record(z.string(), z.unknown())
    .optional()
    .refine((v) => v === undefined || JSON.stringify(v).length <= 100_000, {
      message: 'Nội dung đính kèm quá lớn.',
    }),
};

export const createAssetSchema = z.object(assetFields).strict();
export const updateAssetSchema = z.object(assetFields).partial().strict();

export const bulkCreateAssetsSchema = z.object({
  assets: z
    .array(z.object({ ...assetFields, title: optionalText(300) }).strict())
    .min(1, 'Danh sách tài nguyên không được rỗng.')
    .max(2000, 'Tối đa 2.000 tài nguyên mỗi lần nhập.'),
});

export const bulkDeleteAssetsSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1, 'Danh sách ID không được rỗng.').max(1000),
});

export const recordUsageSchema = z
  .object({
    post_id: optionalId,
    note:    optionalText(500),
  })
  .strict();

export type CreateAssetInput      = z.infer<typeof createAssetSchema>;
export type UpdateAssetInput      = z.infer<typeof updateAssetSchema>;
export type BulkCreateAssetsInput = z.infer<typeof bulkCreateAssetsSchema>;
export type BulkDeleteAssetsInput = z.infer<typeof bulkDeleteAssetsSchema>;
export type RecordUsageInput      = z.infer<typeof recordUsageSchema>;
