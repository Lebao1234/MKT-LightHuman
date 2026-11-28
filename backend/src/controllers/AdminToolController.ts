import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, notFound } from '../helpers/http';
import { isManager } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import type {
  CheckAdminToolInput,
  CreateAdminToolInput,
  ListAdminToolsQuery,
  UpdateAdminToolInput,
} from '../schemas/management';

const requireManager = (user: { role: string }) => {
  if (!isManager(user)) throw forbidden('Chỉ quản lý (admin, trưởng nhóm) mới có quyền quản lý trang quản trị.');
};

const toolInclude = {
  checker: { select: USER_SUMMARY_SELECT },
  channel: { select: { id: true, name: true, platform: true } },
} satisfies Prisma.AdminToolInclude;

export const list = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const q = validQuery<ListAdminToolsQuery>(req);

  const where: Prisma.AdminToolWhereInput = {
    ...(q.platform ? { platform: { equals: q.platform, mode: 'insensitive' } } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.checker_id ? { checker_id: q.checker_id } : {}),
  };

  const tools = await prisma.adminTool.findMany({
    where,
    include: toolInclude,
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });

  res.json(
    tools.map((t) => ({
      ...t,
      can_edit:  isManager(user),
      can_check: isManager(user) || t.checker_id === user.id,
    }))
  );
};

export const create = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const data = validBody<CreateAdminToolInput>(req);

  const tool = await prisma.adminTool.create({
    data: {
      platform:        data.platform,
      name:            data.name,
      purpose:         data.purpose,
      login_url:       data.login_url,
      page_url:        data.page_url,
      primary_admin:   data.primary_admin,
      secondary_admin: data.secondary_admin,
      checklist:       data.checklist,
      frequency:       data.frequency,
      checker_id:      data.checker_id,
      status:          data.status,
      note:            data.note,
      channel_id:      data.channel_id,
      sort_order:      data.sort_order,
    },
    include: toolInclude,
  });

  res.status(201).json(tool);
};

export const update = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID trang quản trị không hợp lệ.');

  const existing = await prisma.adminTool.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound('Không tìm thấy trang quản trị.');

  const data = validBody<UpdateAdminToolInput>(req);
  const tool = await prisma.adminTool.update({
    where: { id },
    data: {
      platform:        data.platform,
      name:            data.name,
      purpose:         data.purpose,
      login_url:       data.login_url,
      page_url:        data.page_url,
      primary_admin:   data.primary_admin,
      secondary_admin: data.secondary_admin,
      checklist:       data.checklist,
      frequency:       data.frequency,
      checker_id:      data.checker_id,
      status:          data.status,
      note:            data.note,
      channel_id:      data.channel_id,
      sort_order:      data.sort_order,
    },
    include: toolInclude,
  });

  res.json(tool);
};

export const markChecked = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID trang quản trị không hợp lệ.');

  const existing = await prisma.adminTool.findUnique({ where: { id } });
  if (!existing) throw notFound('Không tìm thấy trang quản trị.');

  if (!isManager(user) && existing.checker_id !== user.id) {
    throw forbidden('Chỉ quản lý hoặc người được giao check mới được xác nhận kiểm tra.');
  }

  const data = validBody<CheckAdminToolInput>(req);
  const tool = await prisma.adminTool.update({
    where: { id },
    data: {
      last_checked_at: new Date(),
      status:          data.status,
      ...(data.note !== undefined ? { note: data.note } : {}),
    },
    include: toolInclude,
  });

  res.json({
    ...tool,
    can_edit:  isManager(user),
    can_check: true,
  });
};

export const remove = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID trang quản trị không hợp lệ.');

  const existing = await prisma.adminTool.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound('Không tìm thấy trang quản trị.');

  await prisma.adminTool.delete({ where: { id } });
  res.json({ message: 'Đã xoá trang quản trị.' });
};

