import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { supabase } from '../config/supabase';
import { parseId } from '../helpers/parseId';
import { formatPaginated } from '../helpers/pagination';
import { cleanFileNameForStorage } from '../helpers/fileUtils';
import { badRequest, forbidden, HttpError, notFound } from '../helpers/http';
import { assertCanEditCustomer, canEditCustomerRecord, isCustomerManager } from '../helpers/permissions';
import { USER_MINIMAL_SELECT, USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { runBulkDelete } from '../helpers/bulk';
import type { BulkIdsInput } from '../schemas/common';
import type {
  CreateContactInput,
  CreateCustomerInput,
  ListCustomersQuery,
  UpdateContactInput,
  UpdateCustomerInput,
} from '../schemas/customer';

/* ==========================================================================
   KHÁCH HÀNG
   --------------------------------------------------------------------------
   Ai có quyền customers.view thì xem được mọi khách hàng và thêm khách mới.
   Sửa / xoá (kể cả người liên hệ và file): người phụ trách, hoặc quản lý
   (admin, leader, người được bật customers.manage) — xem helpers/permissions.
   ========================================================================== */

const BUCKET = 'attachments';

type AuthUser = NonNullable<AuthRequest['user']>;

const listInclude = {
  owner:    { select: USER_SUMMARY_SELECT },
  // Người liên hệ chính (hoặc người đầu tiên) để hiện ngay trên bảng
  contacts: { orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }], take: 1 },
  _count:   { select: { contacts: true, documents: true } },
} satisfies Prisma.CustomerInclude;

const detailInclude = {
  owner:     { select: USER_SUMMARY_SELECT },
  contacts:  { orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }] },
  documents: { orderBy: { created_at: 'desc' }, include: { uploader: { select: USER_MINIMAL_SELECT } } },
  _count:    { select: { contacts: true, documents: true } },
} satisfies Prisma.CustomerInclude;

const requireId = (raw: string, what = 'khách hàng') => {
  const id = parseId(raw);
  if (id === null) throw badRequest(`ID ${what} không hợp lệ.`);
  return id;
};

const withAccess = <T extends { owner_id: number | null }>(user: AuthUser, c: T) => ({
  ...c,
  can_edit: canEditCustomerRecord(user, c.owner_id),
});

// Người thường chỉ tự nhận phụ trách; giao cho người khác phải là quản lý
const resolveOwner = async (user: AuthUser, ownerId: number | null | undefined) => {
  if (ownerId === undefined) return undefined;
  if (ownerId !== null && ownerId !== user.id && !isCustomerManager(user)) {
    throw forbidden('Chỉ quản lý được giao khách hàng cho người khác.');
  }
  if (ownerId !== null) {
    const exists = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true } });
    if (!exists) throw notFound('Không tìm thấy người phụ trách.');
  }
  return ownerId;
};

// Báo trùng MST bằng tên khách đã có, thay vì lỗi 409 chung của Prisma
const assertTaxCodeUnique = async (taxCode: string | null | undefined, excludeId?: number) => {
  if (!taxCode) return;
  const existing = await prisma.customer.findFirst({
    where:  { tax_code: taxCode, ...(excludeId !== undefined ? { id: { not: excludeId } } : {}) },
    select: { name: true },
  });
  if (existing) throw new HttpError(409, `Mã số thuế ${taxCode} đã thuộc khách hàng "${existing.name}".`);
};

const storagePathOf = (fileUrl: string): string | null => {
  const raw = fileUrl.split(`/${BUCKET}/`)[1]?.split('?')[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

const removeStorageFiles = async (fileUrls: string[]) => {
  const paths = fileUrls.map(storagePathOf).filter((p): p is string => Boolean(p));
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) console.warn('Không xoá được tệp khách hàng trên Supabase:', error.message);
};

// ─── DANH SÁCH / CHI TIẾT ─────────────────────────────────────────────────────

export const list = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { page, limit, search, status, stage, customer_type, owner_id } = validQuery<ListCustomersQuery>(req);

  const text = search ? { contains: search, mode: 'insensitive' as const } : undefined;
  const where: Prisma.CustomerWhereInput = {
    ...(status ? { status: { in: status } } : {}),
    ...(stage ? { stage: { in: stage } } : {}),
    ...(customer_type ? { customer_type } : {}),
    ...(owner_id ? { owner_id } : {}),
    // Tìm theo tên, MST, ngành nghề, hoặc tên / SĐT / email người liên hệ
    ...(text
      ? {
          OR: [
            { name: text },
            { tax_code: text },
            { industry: text },
            { contacts: { some: { OR: [{ name: text }, { phone: text }, { email: text }] } } },
          ],
        }
      : {}),
  };

  const [customers, total] = await prisma.$transaction([
    prisma.customer.findMany({
      where,
      include: listInclude,
      orderBy: [{ updated_at: 'desc' }],
      skip:    (page - 1) * limit,
      take:    limit,
    }),
    prisma.customer.count({ where }),
  ]);

  res.json(formatPaginated(customers.map((c) => withAccess(user, c)), total, { page, limit }));
};

export const getById = async (req: AuthRequest, res: Response) => {
  const id = requireId(req.params.id);
  const customer = await prisma.customer.findUnique({ where: { id }, include: detailInclude });
  if (!customer) throw notFound('Không tìm thấy khách hàng.');
  res.json(withAccess(req.user!, customer));
};

// ─── TẠO / SỬA / XOÁ ──────────────────────────────────────────────────────────

export const create = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { contacts = [], ...data } = validBody<CreateCustomerInput>(req);
  await assertTaxCodeUnique(data.tax_code);
  const ownerId = (await resolveOwner(user, data.owner_id)) ?? user.id;

  // Có người liên hệ mà chưa chọn ai là chính thì lấy người đầu tiên
  const hasPrimary = contacts.some((c) => c.is_primary);
  const customer = await prisma.customer.create({
    data: {
      name:           data.name,
      customer_type:  data.customer_type,
      industry:       data.industry,
      business_field: data.business_field,
      address:        data.address,
      tax_code:       data.tax_code,
      status:         data.status,
      stage:          data.stage,
      website:        data.website,
      note:           data.note,
      owner_id:       ownerId,
      contacts: {
        create: contacts.map((c, i) => ({ ...c, is_primary: hasPrimary ? Boolean(c.is_primary) : i === 0 })),
      },
    },
    include: detailInclude,
  });

  res.status(201).json(withAccess(user, customer));
};

export const update = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditCustomer(user, id);

  const data = validBody<UpdateCustomerInput>(req);
  await assertTaxCodeUnique(data.tax_code, id);
  const ownerId = await resolveOwner(user, data.owner_id);

  const customer = await prisma.customer.update({
    where: { id },
    data:  { ...data, owner_id: ownerId },
    include: detailInclude,
  });
  res.json(withAccess(user, customer));
};

// Xoá khách hàng: người liên hệ và bản ghi file xoá theo (Cascade), sau đó dọn
// file trên Storage. Xoá DB trước để lỗi Storage không chặn được thao tác.
const deleteCustomerById = async (user: AuthUser, id: number) => {
  await assertCanEditCustomer(user, id);
  const docs = await prisma.customerDocument.findMany({ where: { customer_id: id }, select: { file_url: true } });
  await prisma.customer.delete({ where: { id } });
  await removeStorageFiles(docs.map((d) => d.file_url));
};

export const remove = async (req: AuthRequest, res: Response) => {
  await deleteCustomerById(req.user!, requireId(req.params.id));
  res.json({ message: 'Đã xoá khách hàng.' });
};

export const bulkRemove = async (req: AuthRequest, res: Response) => {
  const { ids } = validBody<BulkIdsInput>(req);
  res.json(await runBulkDelete(ids, (id) => deleteCustomerById(req.user!, id)));
};

// ─── NGƯỜI LIÊN HỆ ────────────────────────────────────────────────────────────

/** Mỗi khách hàng tối đa một người liên hệ chính. */
const clearOtherPrimary = (customerId: number, keepId: number) =>
  prisma.customerContact.updateMany({
    where: { customer_id: customerId, id: { not: keepId }, is_primary: true },
    data:  { is_primary: false },
  });

const loadContact = async (req: AuthRequest) => {
  const customerId = requireId(req.params.id);
  const contactId = requireId(req.params.contactId, 'người liên hệ');
  await assertCanEditCustomer(req.user!, customerId);
  const contact = await prisma.customerContact.findFirst({ where: { id: contactId, customer_id: customerId } });
  if (!contact) throw notFound('Không tìm thấy người liên hệ.');
  return contact;
};

export const addContact = async (req: AuthRequest, res: Response) => {
  const customerId = requireId(req.params.id);
  await assertCanEditCustomer(req.user!, customerId);
  const data = validBody<CreateContactInput>(req);

  // Người liên hệ đầu tiên tự thành người chính
  const isFirst = (await prisma.customerContact.count({ where: { customer_id: customerId } })) === 0;
  const contact = await prisma.$transaction(async (tx) => {
    const created = await tx.customerContact.create({
      data: { ...data, customer_id: customerId, is_primary: isFirst || Boolean(data.is_primary) },
    });
    if (created.is_primary) {
      await tx.customerContact.updateMany({
        where: { customer_id: customerId, id: { not: created.id }, is_primary: true },
        data:  { is_primary: false },
      });
    }
    return created;
  });
  await prisma.customer.update({ where: { id: customerId }, data: { updated_at: new Date() } });
  res.status(201).json(contact);
};

export const updateContact = async (req: AuthRequest, res: Response) => {
  const contact = await loadContact(req);
  const data = validBody<UpdateContactInput>(req);

  const updated = await prisma.customerContact.update({ where: { id: contact.id }, data });
  if (data.is_primary) await clearOtherPrimary(contact.customer_id, contact.id);
  res.json(updated);
};

export const removeContact = async (req: AuthRequest, res: Response) => {
  const contact = await loadContact(req);
  await prisma.customerContact.delete({ where: { id: contact.id } });

  // Xoá người chính thì chuyển "chính" sang người còn lại lâu nhất
  if (contact.is_primary) {
    const next = await prisma.customerContact.findFirst({
      where:   { customer_id: contact.customer_id },
      orderBy: { created_at: 'asc' },
      select:  { id: true },
    });
    if (next) await prisma.customerContact.update({ where: { id: next.id }, data: { is_primary: true } });
  }
  res.json({ message: 'Đã xoá người liên hệ.' });
};

// ─── FILE ĐÍNH KÈM ────────────────────────────────────────────────────────────

export const uploadDocument = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditCustomer(user, id);

  const file = req.file;
  if (!file) throw badRequest('Không tìm thấy tệp để tải lên.');

  // Multer giải mã tên tệp theo latin1; đổi lại UTF-8 để giữ dấu tiếng Việt
  const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const filePath = `customers/${id}/${Date.now()}_${cleanFileNameForStorage(fileName)}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, file.buffer, { contentType: file.mimetype, cacheControl: '3600', upsert: false });
  if (uploadError) {
    console.error('Lỗi upload tệp khách hàng lên Supabase:', uploadError);
    throw new HttpError(502, 'Không thể tải tệp lên Cloud Storage.');
  }

  const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(filePath);

  try {
    const document = await prisma.customerDocument.create({
      data:    { customer_id: id, file_name: fileName, file_url: publicUrl, uploaded_by: user.id },
      include: { uploader: { select: USER_MINIMAL_SELECT } },
    });
    res.status(201).json(document);
  } catch (dbErr) {
    await supabase.storage.from(BUCKET).remove([filePath]).catch((cleanErr) => {
      console.warn('Không dọn được tệp tạm trên Supabase:', cleanErr);
    });
    throw dbErr;
  }
};

export const deleteDocument = async (req: AuthRequest, res: Response) => {
  const customerId = requireId(req.params.id);
  const docId = requireId(req.params.documentId, 'tệp');
  await assertCanEditCustomer(req.user!, customerId);

  const document = await prisma.customerDocument.findFirst({ where: { id: docId, customer_id: customerId } });
  if (!document) throw notFound('Không tìm thấy tệp đính kèm.');

  await prisma.customerDocument.delete({ where: { id: docId } });
  await removeStorageFiles([document.file_url]);
  res.json({ message: 'Đã xoá tệp đính kèm.' });
};
