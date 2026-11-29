import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { validBody } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, notFound } from '../helpers/http';
import { hasPermission } from '../helpers/permissions';
import type { CreateSupportRequestInput, UpdateSupportRequestInput } from '../schemas/management';

const requireManager = (user: { role: string; permissions?: string[] }) => {
  if (!hasPermission(user, 'media.manage')) throw forbidden('Bạn chưa được cấp quyền chỉnh sửa mục cần hỗ trợ.');
};

export const list = async (_req: AuthRequest, res: Response) => {
  const items = await prisma.supportRequest.findMany({
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
  });
  res.json(items);
};

export const create = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const data = validBody<CreateSupportRequestInput>(req);
  const item = await prisma.supportRequest.create({
    data: {
      category: data.category,
      request:  data.request,
      status:   data.status,
    },
  });
  res.status(201).json(item);
};

export const update = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID yêu cầu hỗ trợ không hợp lệ.');

  const existing = await prisma.supportRequest.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound('Không tìm thấy yêu cầu hỗ trợ.');

  const data = validBody<UpdateSupportRequestInput>(req);
  const item = await prisma.supportRequest.update({
    where: { id },
    data: {
      category: data.category,
      request:  data.request,
      status:   data.status,
    },
  });
  res.json(item);
};

export const remove = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID yêu cầu hỗ trợ không hợp lệ.');

  const existing = await prisma.supportRequest.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound('Không tìm thấy yêu cầu hỗ trợ.');

  await prisma.supportRequest.delete({ where: { id } });
  res.json({ message: 'Đã xoá yêu cầu hỗ trợ.' });
};

