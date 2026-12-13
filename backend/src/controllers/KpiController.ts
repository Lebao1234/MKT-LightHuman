import { Response } from 'express';
import { KpiPeriod, Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, HttpError, notFound } from '../helpers/http';
import { hasPermission } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import {
  computePostAndChannelValues,
  countDoneTasks,
  isTaskKey,
  needsPostOrChannelData,
  parsePeriodRange,
  progressPercent,
  resolveActual,
  toNumberOrNull,
} from '../helpers/kpi';
import type { CloneKpiInput, CreateKpiInput, ListKpisQuery, UpdateKpiInput } from '../schemas/management';
import type { BulkIdsInput } from '../schemas/common';
import { runBulkDelete } from '../helpers/bulk';

const isKpiManager = (user: { role: string; permissions?: string[] }) =>
  hasPermission(user, 'media.kpi');

const kpiInclude = {
  owner: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.KpiInclude;

/** Lấy KPI của một kỳ (tuần hoặc tháng) kèm thực tế / % hoàn thành; KPI 'AUTO' được tính từ dữ liệu hệ thống. */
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

  const autoRows = rows.filter((r) => r.source === 'AUTO' && r.auto_key);
  const autoKeys = [...new Set(autoRows.map((r) => r.auto_key!))];
  const taskRows = autoRows.filter((r) => isTaskKey(r.auto_key!));

  // Bài đăng + số liệu kênh: tính theo key (giống nhau cho mọi KPI cùng key)
  let valueByKey = new Map<string, number>();
  if (needsPostOrChannelData(autoKeys)) {
    const [publishedByType, channelAgg] = await Promise.all([
      prisma.post.groupBy({
        by:     ['type'],
        where:  { status: 'PUBLISHED', published_at: { gte: start, lt: end } },
        _count: { _all: true },
      }),
      prisma.channelMetric.aggregate({
        where: { date: { gte: metricStart, lt: metricEnd } },
        _sum:  { views: true, engagement: true, reach: true, new_followers: true },
      }),
    ]);
    valueByKey = computePostAndChannelValues(autoKeys, publishedByType, channelAgg._sum);
  }

  // Việc hoàn thành: tính theo từng KPI vì phụ thuộc owner_id
  const taskValueByRowId = new Map<number, number>();
  if (taskRows.length > 0) {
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
    for (const r of taskRows) {
      taskValueByRowId.set(r.id, countDoneTasks(r.auto_key!, r.owner_id, doneTasks));
    }
  }

  const items = rows.map((r) => {
    const computed = r.source === 'AUTO' && r.auto_key
      ? (isTaskKey(r.auto_key) ? taskValueByRowId.get(r.id) : valueByKey.get(r.auto_key)) ?? null
      : null;
    const actual = resolveActual(computed, r.actual);
    const target = toNumberOrNull(r.target);
    return { ...r, target, actual, progress_pct: progressPercent(actual, target) };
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
