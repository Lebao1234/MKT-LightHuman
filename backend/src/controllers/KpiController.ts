import { Response } from 'express';
import { KpiPeriod, PostType, Prisma, TaskType } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, HttpError, notFound } from '../helpers/http';
import { hasPermission } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { vnMidnight, vnParts } from '../helpers/vnTime';
import type { CloneKpiInput, CreateKpiInput, ListKpisQuery, UpdateKpiInput } from '../schemas/management';
import type { BulkIdsInput } from '../schemas/common';
import { runBulkDelete } from '../helpers/bulk';

const isKpiManager = (user: { role: string; permissions?: string[] }) =>
  hasPermission(user, 'media.kpi');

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

export const parsePeriodRange = (periodType: KpiPeriod, periodStr?: string) => {
  if (periodType === 'MONTH') {
    const { monthDate, start, end, label } = parseMonthDate(periodStr?.slice(0, 7));
    const metricEnd = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 1));
    const prevDate = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() - 1, 1));
    const prevPeriodStr = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      periodDate: monthDate,
      start,
      end,
      metricStart: monthDate,
      metricEnd,
      label,
      prevPeriodStr,
    };
  }

  const { y: curY, m: curM, d: curD } = vnParts();
  let y = curY;
  let m = curM;
  let d = curD;
  if (periodStr && /^\d{4}-\d{2}-\d{2}$/.test(periodStr)) {
    const [yy, mm, dd] = periodStr.split('-').map(Number);
    y = yy;
    m = mm - 1;
    d = dd;
  }
  const ref = new Date(Date.UTC(y, m, d));
  const mondayOffset = (ref.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  const mondayUTC = new Date(Date.UTC(y, m, d - mondayOffset));
  const nextMondayUTC = new Date(Date.UTC(mondayUTC.getUTCFullYear(), mondayUTC.getUTCMonth(), mondayUTC.getUTCDate() + 7));
  const prevMondayUTC = new Date(Date.UTC(mondayUTC.getUTCFullYear(), mondayUTC.getUTCMonth(), mondayUTC.getUTCDate() - 7));

  return {
    periodDate:    mondayUTC,
    start:         vnMidnight(mondayUTC.getUTCFullYear(), mondayUTC.getUTCMonth(), mondayUTC.getUTCDate()),
    end:           vnMidnight(nextMondayUTC.getUTCFullYear(), nextMondayUTC.getUTCMonth(), nextMondayUTC.getUTCDate()),
    metricStart:   mondayUTC,
    metricEnd:     nextMondayUTC,
    label:         mondayUTC.toISOString().slice(0, 10),
    prevPeriodStr: prevMondayUTC.toISOString().slice(0, 10),
  };
};

const kpiInclude = {
  owner: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.KpiInclude;

/** Tính giá trị thực tế cho các KPI có source = 'AUTO' trong một kỳ (tuần hoặc tháng). */
export const resolveAutoKpisForPeriod = async (
  periodType: KpiPeriod,
  periodStr?: string,
  ownerId?: number,
) => {
  const { periodDate, start, end, metricStart, metricEnd, label } = parsePeriodRange(periodType, periodStr);
  const rows = await prisma.kpi.findMany({
    where: {
      period_type: periodType,
      month:       periodDate,
      ...(ownerId !== undefined ? { owner_id: ownerId } : {}),
    },
    include: kpiInclude,
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });

  const autoKeys = [...new Set(rows.filter((r) => r.source === 'AUTO' && r.auto_key).map((r) => r.auto_key!))];
  const computedMap = new Map<string, number>();

  const hasPostOrChannelKey = autoKeys.some((k) => k.startsWith('posts_published') || k.startsWith('channel_'));
  const taskKpiRows = rows.filter((r) => r.source === 'AUTO' && r.auto_key?.startsWith('tasks_done'));

  if (hasPostOrChannelKey) {
    const [publishedByType, channelAgg] = await Promise.all([
      prisma.post.groupBy({
        by:     ['type'],
        where:  { status: 'PUBLISHED', published_at: { gte: start, lt: end } },
        _count: { _all: true },
      }),
      prisma.channelMetric.aggregate({
        where: {
          date: {
            gte: metricStart,
            lt:  metricEnd,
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

  // Tính KPI công việc hoàn thành (hỗ trợ cả cả team lẫn từng cá nhân theo owner_id)
  const taskComputedByRowId = new Map<number, number>();
  if (taskKpiRows.length > 0) {
    const doneTasks = await prisma.task.findMany({
      where: {
        status: 'DONE',
        OR: [
          { completed_at: { gte: start, lt: end } },
          { completed_at: null, updated_at: { gte: start, lt: end } },
        ],
      },
      select: { type: true, owner_id: true, assignee_id: true },
    });

    for (const r of taskKpiRows) {
      const key = r.auto_key!;
      const taskType = key.startsWith('tasks_done:') ? (key.slice('tasks_done:'.length) as TaskType) : null;
      const count = doneTasks.filter((t) => {
        if (taskType && t.type !== taskType) return false;
        if (r.owner_id !== null) {
          const executorId = t.assignee_id ?? t.owner_id;
          if (executorId !== r.owner_id) return false;
        }
        return true;
      }).length;
      taskComputedByRowId.set(r.id, count);
    }
  }

  const items = rows.map((r) => {
    const computed = r.source === 'AUTO' && r.auto_key
      ? (r.auto_key.startsWith('tasks_done') ? (taskComputedByRowId.get(r.id) ?? null) : (computedMap.get(r.auto_key) ?? null))
      : null;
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

  return { period_type: periodType, month: label, items };
};

/** Giữ tương thích cho ReportController (monthly-overview). */
export const resolveAutoKpisForMonth = async (month?: string) => {
  const { month: label, items } = await resolveAutoKpisForPeriod('MONTH', month);
  return { month: label, items };
};

export const list = async (req: AuthRequest, res: Response) => {
  const q = validQuery<ListKpisQuery>(req);
  const result = await resolveAutoKpisForPeriod(q.period_type, q.month, q.owner_id);
  res.json(result);
};

export const create = async (req: AuthRequest, res: Response) => {
  const data = validBody<CreateKpiInput>(req);
  const manager = isKpiManager(req.user!);

  let ownerId = data.owner_id ?? null;
  if (!manager) {
    if (data.owner_id !== undefined && data.owner_id !== null && data.owner_id !== req.user!.id) {
      throw forbidden('Bạn chỉ có thể tạo KPI cho chính mình.');
    }
    ownerId = req.user!.id;
  }

  const { periodDate } = parsePeriodRange(data.period_type, data.month);

  const dup = await prisma.kpi.findFirst({
    where: {
      period_type: data.period_type,
      month:       periodDate,
      name:        data.name,
      owner_id:    ownerId,
    },
    select: { id: true },
  });
  if (dup) throw new HttpError(409, `KPI "${data.name}" trong kỳ này đã tồn tại.`);

  const kpi = await prisma.kpi.create({
    data: {
      period_type: data.period_type,
      month:       periodDate,
      name:        data.name,
      owner_id:    ownerId,
      target:      data.target,
      actual:      data.actual,
      unit:        data.unit,
      source:      data.source,
      auto_key:    data.auto_key,
      note:        data.note,
      sort_order:  data.sort_order,
    },
    include: kpiInclude,
  });

  res.status(201).json(kpi);
};

export const update = async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID KPI không hợp lệ.');

  const data = validBody<UpdateKpiInput>(req);
  const existing = await prisma.kpi.findUnique({ where: { id } });
  if (!existing) throw notFound('Không tìm thấy KPI.');

  const manager = isKpiManager(req.user!);
  if (!manager) {
    if (existing.owner_id !== req.user!.id) {
      throw forbidden('Bạn chỉ có thể chỉnh sửa KPI của chính mình.');
    }
    if (data.owner_id !== undefined && data.owner_id !== req.user!.id) {
      throw forbidden('Bạn không thể chuyển KPI sang người khác.');
    }
  }

  const nextPeriodType = data.period_type ?? existing.period_type;
  const nextMonth = data.month ? parsePeriodRange(nextPeriodType, data.month).periodDate : undefined;

  const kpi = await prisma.kpi.update({
    where: { id },
    data: {
      period_type: data.period_type,
      month:       nextMonth,
      name:        data.name,
      owner_id:    data.owner_id,
      target:      data.target,
      actual:      data.actual,
      unit:        data.unit,
      source:      data.source,
      auto_key:    data.auto_key,
      note:        data.note,
      sort_order:  data.sort_order,
    },
    include: kpiInclude,
  });

  res.json(kpi);
};

export const remove = async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID KPI không hợp lệ.');

  await deleteKpiById(req.user!, id);
  res.json({ message: 'Đã xoá KPI.' });
};

// POST /kpis/bulk-delete — từng KPI vẫn đi qua kiểm tra quyền của xoá đơn.
export const bulkRemove = async (req: AuthRequest, res: Response) => {
  const { ids } = validBody<BulkIdsInput>(req);
  res.json(await runBulkDelete(ids, (id) => deleteKpiById(req.user!, id)));
};

const deleteKpiById = async (user: NonNullable<AuthRequest['user']>, id: number) => {
  const existing = await prisma.kpi.findUnique({ where: { id }, select: { id: true, owner_id: true } });
  if (!existing) throw notFound('Không tìm thấy KPI.');

  if (!isKpiManager(user) && existing.owner_id !== user.id) {
    throw forbidden('Bạn chỉ có thể xoá KPI của chính mình.');
  }

  await prisma.kpi.delete({ where: { id } });
};

/** Sao chép danh sách KPI từ kỳ trước sang kỳ hiện tại (giữ mục tiêu, đặt thực tế = null). */
export const cloneFromPrevious = async (req: AuthRequest, res: Response) => {
  const data = validBody<CloneKpiInput>(req);
  const manager = isKpiManager(req.user!);

  const filterOwnerId = manager ? (data.owner_id ?? undefined) : req.user!.id;
  const targetRange = parsePeriodRange(data.period_type, data.target_period);
  const sourceStr = data.source_period ?? targetRange.prevPeriodStr;
  const sourceRange = parsePeriodRange(data.period_type, sourceStr);

  if (sourceRange.label === targetRange.label) {
    throw badRequest('Kỳ nguồn và kỳ đích không được trùng nhau.');
  }

  const [sourceRows, existingTargetRows] = await Promise.all([
    prisma.kpi.findMany({
      where: {
        period_type: data.period_type,
        month:       sourceRange.periodDate,
        ...(filterOwnerId !== undefined ? { owner_id: filterOwnerId } : {}),
      },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    }),
    prisma.kpi.findMany({
      where: {
        period_type: data.period_type,
        month:       targetRange.periodDate,
        ...(filterOwnerId !== undefined ? { owner_id: filterOwnerId } : {}),
      },
      select: { name: true, owner_id: true },
    }),
  ]);

  if (sourceRows.length === 0) {
    throw badRequest(`Kỳ trước (${sourceRange.label}) chưa có KPI nào để sao chép.`);
  }

  const existingKeys = new Set(existingTargetRows.map((r) => `${r.name}::${r.owner_id ?? ''}`));
  const toCreate = sourceRows.filter((r) => !existingKeys.has(`${r.name}::${r.owner_id ?? ''}`));

  if (toCreate.length > 0) {
    await prisma.kpi.createMany({
      data: toCreate.map((r) => ({
        period_type: data.period_type,
        month:       targetRange.periodDate,
        name:        r.name,
        owner_id:    r.owner_id,
        target:      r.target,
        actual:      null,
        unit:        r.unit,
        source:      r.source,
        auto_key:    r.auto_key,
        note:        r.note,
        sort_order:  r.sort_order,
      })),
    });
  }

  res.status(201).json({
    created_count: toCreate.length,
    skipped_count: sourceRows.length - toCreate.length,
    source_period: sourceRange.label,
    target_period: targetRange.label,
  });
};
