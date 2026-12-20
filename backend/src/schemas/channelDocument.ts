import { z } from 'zod';

/* Sổ bài đăng — văn bản soạn thảo theo kênh × tháng, và lệnh đồng bộ các bài
   nhận ra trong văn bản sang bảng posts. */

export const channelDocumentListQuerySchema = z.object({
  year:  z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});

// Nội dung là JSON của Tiptap ({ type: 'doc', content: [...] }). Không kiểm tra
// sâu từng node — giới hạn 1MB của express.json đã chặn văn bản quá khổ.
const tiptapDoc = z
  .object({ type: z.literal('doc'), content: z.array(z.unknown()).optional() })
  .passthrough();

export const saveChannelDocumentSchema = z.object({
  content:      tiptapDoc,
  post_count:   z.number().int().min(0).max(10_000),
  // Phiên bản lúc mở văn bản; 0 = văn bản chưa từng được lưu.
  base_version: z.number().int().min(0),
}).strict();

const POST_TYPES = ['ARTICLE', 'VIDEO', 'REEL', 'IMAGE', 'OTHER', 'POSTER', 'JD'] as const;

export const syncChannelDocumentSchema = z.object({
  dry_run: z.boolean().optional().default(false),
  items: z.array(z.object({
    key:          z.string().min(1).max(40),
    url:          z.string().trim().max(2000).regex(/^https?:\/\//i, 'Link phải bắt đầu bằng http(s)://'),
    published_at: z.string().datetime({ offset: true }).nullable(),
    content:      z.string().max(20_000),
    // Vắng mặt = giữ loại hiện có (bài cũ) / ARTICLE (bài mới).
    type:         z.enum(POST_TYPES).optional(),
  }).strict()).max(500),
}).strict();

export type SaveChannelDocumentInput = z.infer<typeof saveChannelDocumentSchema>;
export type SyncChannelDocumentInput = z.infer<typeof syncChannelDocumentSchema>;
export type ChannelDocumentListQuery = z.infer<typeof channelDocumentListQuerySchema>;
