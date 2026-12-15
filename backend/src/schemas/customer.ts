import { z } from 'zod';
import {
  blank,
  enumListQuery,
  optionalHttpUrl,
  optionalId,
  optionalText,
  pageQuery,
  requiredText,
  searchQuery,
} from './common';

/* ==========================================================================
   KHÁCH HÀNG
   --------------------------------------------------------------------------
   Ba phần: thông tin doanh nghiệp (customers), người liên hệ
   (customer_contacts) và file đính kèm (customer_documents — upload qua
   multipart, không có schema body). Quy ước ô trống giống schemas/common:
   vắng mặt = giữ nguyên, null hoặc '' = xoá giá trị.
   ========================================================================== */

export const CUSTOMER_TYPES    = ['INDIVIDUAL', 'BUSINESS'] as const;
export const CUSTOMER_STATUSES = ['ACTIVE', 'PAUSED', 'INACTIVE'] as const;
export const CUSTOMER_STAGES   = ['LEAD', 'CONTACTED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;

/** Ô tuỳ chọn có kiểm tra định dạng: chỉ kiểm tra khi có giá trị. */
const optionalPattern = (max: number, pattern: RegExp, message: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : blank(v) ? null : String(v).trim()))
    .refine((v) => v == null || (v.length <= max && pattern.test(v)), { message });

// MST Việt Nam: 10 số (doanh nghiệp) hoặc 10 số + 3 số chi nhánh ("0101234567-001")
const taxCode = optionalPattern(14, /^\d{10}(-\d{3})?$/, 'Mã số thuế gồm 10 số, hoặc 10 số + "-" + 3 số chi nhánh.');
const phone = optionalPattern(20, /^\+?[\d\s.()-]{8,20}$/, 'Số điện thoại không hợp lệ.');
const email = optionalPattern(254, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email không hợp lệ.');

// ─── NGƯỜI LIÊN HỆ ────────────────────────────────────────────────────────────

const contactFields = {
  name:       requiredText(200, 'Tên người liên hệ là bắt buộc.'),
  position:   optionalText(200),
  phone,
  email,
  is_primary: z.boolean().optional(),
  note:       optionalText(2000),
};

export const createContactSchema = z.object(contactFields).strict();
export const updateContactSchema = z.object(contactFields).partial().strict();

// ─── KHÁCH HÀNG ───────────────────────────────────────────────────────────────

const customerFields = {
  name:           requiredText(300, 'Tên khách hàng là bắt buộc.'),
  customer_type:  z.enum(CUSTOMER_TYPES).optional(),
  industry:       optionalText(200),
  business_field: optionalText(200),
  address:        optionalText(500),
  tax_code:       taxCode,
  status:         z.enum(CUSTOMER_STATUSES).optional(),
  stage:          z.enum(CUSTOMER_STAGES).optional(),
  website:        optionalHttpUrl(),
  note:           optionalText(5000),
  owner_id:       optionalId,
};

const onePrimary = (d: { contacts?: { is_primary?: boolean }[] }) =>
  (d.contacts ?? []).filter((c) => c.is_primary).length <= 1;

// Tạo khách hàng kèm luôn danh sách người liên hệ ban đầu (tuỳ chọn)
export const createCustomerSchema = z
  .object({
    ...customerFields,
    contacts: z.array(createContactSchema).max(20, 'Tối đa 20 người liên hệ mỗi lần tạo.').optional(),
  })
  .strict()
  .refine(onePrimary, { message: 'Chỉ chọn một người liên hệ chính.', path: ['contacts'] });

export const updateCustomerSchema = z.object(customerFields).partial().strict();

export const listCustomersQuerySchema = z.object({
  ...pageQuery(50, 200),
  search:        searchQuery,
  status:        enumListQuery(CUSTOMER_STATUSES),
  stage:         enumListQuery(CUSTOMER_STAGES),
  customer_type: z.enum(CUSTOMER_TYPES).optional(),
  owner_id:      z.coerce.number().int().positive().optional(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type ListCustomersQuery  = z.infer<typeof listCustomersQuerySchema>;
export type CreateContactInput  = z.infer<typeof createContactSchema>;
export type UpdateContactInput  = z.infer<typeof updateContactSchema>;
