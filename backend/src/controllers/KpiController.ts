import { Response } from 'express';
import { PostType, Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, HttpError, notFound } from '../helpers/http';
import { hasPermission } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { vnMidnight, vnParts } from '../helpers/vnTime';
import type { CreateKpiInput, ListKpisQuery, UpdateKpiInput } from '../schemas/management';

const requireManager = (user: { role: string; permissions?: string[] }) => {
  if (!hasPermission(user, 'media.kpi')) throw forbidden('Bạn chưa được cấp quyền quản lý KPI tháng.');
};

export const parseMonthDate = (month?: string): { monthDate: Date; start: Date; end: Date; label: string } => {
  const { y: curY, m: curM } = vnParts();
  let y = curY;
  let m = curM; // 0-indexed
  if (month) {
    const [yy, mm] = month.split('-').map(Number);
    y = yy;
    m = mm - 1;
  }
  const monthDate = new Date(Date.UTC(y, m, 1));
  const start = vnMidnight(y, m, 1);
  const end = vnMidnight(y, m + 1, 1);
  const label = `${y}-${String(m + 1).padStart(2, '0')}`;
  return { monthDate, start, end, label };
};

const kpiInclude = {
  owner: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.KpiInclude;

/** Tính giá trị thực tế cho các KPI có source = 'AUTO' trong một tháng. */
export const resolveAutoKpisForMonth = async (month?: string) => {
  const { monthDate, start, end, label } = parseMonthDate(month);
  const rows = await prisma.kpi.findMany({
    where:   { month: monthDate },
    include: kpiInclude,
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });

  const autoKeys = [...new Set(rows.filter((r) => r.source === 'AUTO' && r.auto_key).map((r) => r.auto_key!))];
  const computedMap = new Map<string, number>();

  if (autoKeys.length > 0) {
    const [publishedByType, channelAgg] = await Promise.all([
      prisma.post.groupBy({
        by:     ['type'],
        where:  { status: 'PUBLISHED', published_at: { gte: start, lt: end } },
        _count: { _all: true },
      }),
      prisma.channelMetric.aggregate({
        where: {
          date: {
            gte: monthDate,
            lt:  new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 1)),
          },
        },
        _sum: {
          views:         true,
          engagement:    true,
          reach:         true,
          new_followers: true,
        },
      }),
    ]);

    const totalPublished = publishedByType.reduce((acc, g) => acc + g._count._all, 0);
    const byType = new Map<string, number>(publishedByType.map((g) => [g.type, g._count._all]));

    for (const key of autoKeys) {
      if (key === 'posts_published') {
        computedMap.set(key, totalPublished);
      } else if (key.startsWith('posts_published:')) {
        const postType = key.slice('posts_published:'.length) as PostType;
        computedMap.set(key, byType.get(postType) ?? 0);
      } else if (key === 'channel_views') {
        computedMap.set(key, Number(channelAgg._sum.views ?? 0));
      } else if (key === 'channel_engagement') {
        computedMap.set(key, Number(channelAgg._sum.engagement ?? 0));
      } else if (key === 'channel_reach') {
        computedMap.set(key, Number(channelAgg._sum.reach ?? 0));
      } else if (key === 'channel_new_followers') {
        computedMap.set(key, Number(channelAgg._sum.new_followers ?? 0));
      }
    }
  }

  const items = rows.map((r) => {
    const computed = r.source === 'AUTO' && r.auto_key ? (computedMap.get(r.auto_key) ?? null) : null;
    const actual = computed !== null ? computed : (r.actual !== null ? Number(r.actual) : null);
    const target = r.target !== null ? Number(r.target) : null;
    const progress_pct = target && target > 0 && actual !== null ? Math.round((actual / target) * 1000) / 10 : null;
    return {
      ...r,
      target,
      actual,
      progress_pct,
    };
  });

  return { month: label, items };
};

export const list = async (req: AuthRequest, res: Response) => {
  const q = validQuery<ListKpisQuery>(req);
  const result = await resolveAutoKpisForMonth(q.month);
  res.json(result);
};

export const create = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const data = validBody<CreateKpiInput>(req);
  const { monthDate } = parseMonthDate(data.month.slice(0, 7));

  const dup = await prisma.kpi.findUnique({
    where:  { month_name: { month: monthDate, name: data.name } },
    select: { id: true },
  });
  if (dup) throw new HttpError(409, `KPI "${data.name}" trong tháng này đã tồn tại.`);

  const kpi = await prisma.kpi.create({
    data: {
      month:      monthDate,
      name:       data.name,
      owner_id:   data.owner_id,
      target:     data.target,
      actual:     data.actual,
      unit:       data.unit,
      source:     data.source,
      auto_key:   data.auto_key,
      note:       data.note,
      sort_order: data.sort_order,
    },
    include: kpiInclude,
  });

  res.status(201).json(kpi);
};

export const update = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID KPI không hợp lệ.');

  const data = validBody<UpdateKpiInput>(req);
  const existing = await prisma.kpi.findUnique({ where: { id } });
  if (!existing) throw notFound('Không tìm thấy KPI.');

  const kpi = await prisma.kpi.update({
    where: { id },
    data: {
      month:      data.month ? parseMonthDate(data.month.slice(0, 7)).monthDate : undefined,
      name:       data.name,
      owner_id:   data.owner_id,
      target:     data.target,
      actual:     data.actual,
      unit:       data.unit,
      source:     data.source,
      auto_key:   data.auto_key,
      note:       data.note,
      sort_order: data.sort_order,
    },
    include: kpiInclude,
  });

  res.json(kpi);
};

export const remove = async (req: AuthRequest, res: Response) => {
  requireManager(req.user!);
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID KPI không hợp lệ.');

  const existing = await prisma.kpi.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound('Không tìm thấy KPI.');

  await prisma.kpi.delete({ where: { id } });
  res.json({ message: 'Đã xoá KPI.' });
};

