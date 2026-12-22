import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { DAY_MS, vnMidnight } from '../helpers/vnTime';
import type { ListAuditLogsQuery } from '../schemas/audit';

/** `YYYY-MM-DD` (lịch VN) → mốc 0h VN của ngày đó. */
const vnDayStart = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return vnMidnight(y, m - 1, d);
};

/**
 * GET /audit-logs — nhật ký hoạt động, mới nhất trước.
 * Quyền xem gắn ở route (admin, trưởng nhóm, Ban lãnh đạo).
 */
export const list = async (req: AuthRequest, res: Response) => {
  const q = validQuery<ListAuditLogsQuery>(req);

  const created: Prisma.DateTimeFilter = {};
  if (q.from) created.gte = vnDayStart(q.from);
  if (q.to) created.lt = new Date(vnDayStart(q.to).getTime() + DAY_MS);

  const where: Prisma.AuditLogWhereInput = {
    ...(q.actor_id ? { actor_id: q.actor_id } : {}),
    ...(q.entity?.length ? { entity: { in: q.entity } } : {}),
    ...(q.entity_id ? { entity_id: q.entity_id } : {}),
    ...(q.action?.length ? { action: { in: q.action } } : {}),
    ...(q.from || q.to ? { created_at: created } : {}),
    ...(q.cursor ? { id: { lt: q.cursor } } : {}),
  };

  // Lấy dư một dòng để biết còn trang sau không
  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { id: 'desc' },
    take: q.limit + 1,
    select: {
      id: true,
      action: true,
      entity: true,
      entity_id: true,
      entity_label: true,
      changes: true,
      created_at: true,
      actor: { select: USER_SUMMARY_SELECT },
    },
  });

  const hasMore = rows.length > q.limit;
  const items = hasMore ? rows.slice(0, q.limit) : rows;
  res.json({ items, next_cursor: hasMore ? items[items.length - 1].id : null });
};
