import { z } from 'zod';

/**
 * Các mảnh schema dùng chung cho module truyền thông.
 *
 * Giống các file schema khác: chỉ phụ thuộc zod, để sau này tách được thành gói
 * dùng chung với frontend.
 *
 * Form HTML gửi chuỗi rỗng HOẶC null cho ô trống, tuỳ chỗ. Cả hai đều có nghĩa
 * "xoá giá trị này", nên mọi trường tuỳ chọn nhận được cả ba dạng: vắng mặt
 * (giữ nguyên), null và '' (xoá).
 *
 * VẮNG MẶT PHẢI GIỮ LÀ undefined. Ở zod v4, transform vẫn chạy cho key không
 * được gửi lên; trả về null ở đó nghĩa là một lệnh update chỉ gửi `{ status }`
 * sẽ xoá trắng mọi trường còn lại. Middleware validate bỏ hẳn key undefined.
 */

export const blank = (v: unknown) => v === '' || v == null || v === undefined;

export const requiredText = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Nội dung vượt quá ${max} ký tự.`);

export const optionalText = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v).trim()))
    .refine((v) => v == null || v.length <= max, { message: `Nội dung vượt quá ${max} ký tự.` });

/** Đường dẫn ra ngoài: chỉ chấp nhận http(s), chặn `javascript:` và các scheme lạ. */
export const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const optionalHttpUrl = (max = 1000) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v).trim()))
    .refine((v) => v == null || (v.length <= max && isHttpUrl(v)), {
      message: 'Đường dẫn phải bắt đầu bằng http:// hoặc https://',
    });

// Thời điểm luôn đi qua đây dưới dạng ISO (UTC). Frontend chịu trách nhiệm
// quy đổi từ giờ địa phương — xem frontend/src/utils/datetime.ts.
export const optionalInstant = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v)))
  .refine((v) => v == null || !Number.isNaN(Date.parse(v)), {
    message: 'Thời điểm không đúng định dạng.',
  });

export const optionalId = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (blank(v)) return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  });

export const requiredId = z.coerce
  .number({ message: 'Thiếu mã định danh.' })
  .int('Mã định danh không hợp lệ.')
  .positive('Mã định danh không hợp lệ.');

/** Tiền VND: nhận số, chuỗi số có dấu phân cách, '' và null. */
export const optionalMoney = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (blank(v)) return null;
    // VND không có phần lẻ, và "50.000.000" dùng dấu chấm để phân cách hàng
    // nghìn: bỏ hết ký tự không phải chữ số thay vì đoán dấu thập phân.
    const digits = typeof v === 'number' ? String(Math.round(v)) : String(v).replace(/\D/g, '');
    return digits === '' ? NaN : Number(digits);
  })
  .refine((v) => v == null || (v >= 0 && v <= 1e15), { message: 'Số tiền không hợp lệ.' });

/**
 * Số đếm (lượt xem, lượt thích...). Nhận cả "12.345" hay "12,345" từ file CSV
 * xuất ra từ công cụ của nền tảng.
 */
export const optionalCount = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (blank(v)) return null;
    const n = typeof v === 'number' ? v : Number(String(v).replace(/[\s.,]/g, ''));
    return Number.isFinite(n) ? Math.round(n) : NaN;
  })
  .refine((v) => v == null || (v >= 0 && v <= Number.MAX_SAFE_INTEGER), {
    message: 'Số liệu phải là số nguyên không âm.',
  });

/** Danh sách enum truyền qua query dạng `?type=VIDEO,REEL`. */
export const enumListQuery = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(values)).optional());

export const pageQuery = (defaultLimit: number, maxLimit: number) => ({
  page:  z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(maxLimit).default(defaultLimit),
});

export const searchQuery = z.string().trim().max(200).optional();

/** `YYYY-MM-DD` — ngày theo lịch VN, dùng cho số liệu kênh theo ngày. */
export const dateOnly = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), { message: 'Ngày không hợp lệ.' });

/**
 * Thân request của các endpoint xoá hàng loạt (`POST /…/bulk-delete`).
 * Giới hạn 200 ID mỗi lần — đủ cho một trang bảng, và mỗi ID vẫn được kiểm tra
 * quyền riêng nên không để một request kéo quá lâu.
 */
export const bulkIdsSchema = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, 'Chưa chọn mục nào để xoá.')
    .max(200, 'Mỗi lần chỉ xoá tối đa 200 mục.'),
});
export type BulkIdsInput = z.infer<typeof bulkIdsSchema>;
