import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest } from '../helpers/http';
import {
  assertCanEditChannel,
  assertCanEditPost,
  canEditPostRecord,
  isManagerOrOwner,
} from '../helpers/permissions';
import { invalidateReportCache } from './ReportController';
import type {
  BulkChannelMetricsInput,
  BulkPostMetricsInput,
  CreateChannelMetricInput,
  CreatePostMetricInput,
  MetricRangeQuery,
} from '../schemas/media';

/**
 * Số liệu lưu dạng snapshot: mỗi lần nhập là một ảnh chụp tại một thời điểm,
 * không ghi đè con số cũ. Nhờ vậy vẽ được đường tăng trưởng của từng bài.
 *
 * Nhập lại đúng cùng thời điểm (bài) hoặc cùng ngày (kênh) thì ghi đè bản cũ,
 * nên import một file CSV hai lần không sinh dữ liệu trùng.
 */

const COUNT_FIELDS = [
  'views', 'likes', 'comments', 'shares', 'reach', 'impressions', 'watch_time_seconds', 'clicks',
] as const;

type Counts = Partial<Record<(typeof COUNT_FIELDS)[number], number | null>>;

const pickCounts = (row: Counts) => {
  const out: Counts = {};
  for (const key of COUNT_FIELDS) {
    if (row[key] !== undefined) out[key] = row[key];
  }
  return out;
};

// `YYYY-MM-DD` -> Date của cột @db.Date. Cột Date không có giờ, nên lấy nửa
// đêm UTC để Prisma ghi đúng ngày đó.
const toDateColumn = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

// Ghi theo lô bằng INSERT ... ON CONFLICT: upsert từng dòng qua Prisma tốn
// một round-trip mỗi dòng, 5.000 dòng qua pooler Supabase là vài phút.
const BATCH_SIZE = 500;

const chunk = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

// Hai dòng cùng khoá trong một câu INSERT ... ON CONFLICT làm PostgreSQL báo
// lỗi "cannot affect row a second time". Gộp trước, dòng sau thắng.
const dedupeBy = <T>(items: T[], key: (item: T) => string): T[] => {
  const map = new Map<string, T>();
  for (const item of items) map.set(key(item), item);
  return [...map.values()];
};

const rangeFilter = ({ from, to }: MetricRangeQuery) => ({
  ...(from ? { gte: new Date(from) } : {}),
  ...(to ? { lte: new Date(to) } : {}),
});

// ─── SỐ LIỆU BÀI ĐĂNG ─────────────────────────────────────────────────────────

export const listPostMetrics = async (req: AuthRequest, res: Response) => {
  const postId = parseId(req.params.id);
  if (postId === null) throw badRequest('ID bài đăng không hợp lệ.');

  const range = validQuery<MetricRangeQuery>(req);
  const filter = rangeFilter(range);

  const metrics = await prisma.postMetric.findMany({
    where:   { post_id: postId, ...(Object.keys(filter).length ? { captured_at: filter } : {}) },
    orderBy: { captured_at: 'asc' },
    take:    1000,
  });

  res.json(metrics);
};

export const createPostMetric = async (req: AuthRequest, res: Response) => {
  const data = validBody<CreatePostMetricInput>(req);
  await assertCanEditPost(req.user!, data.post_id);

  const capturedAt = data.captured_at ? new Date(data.captured_at) : new Date();
  const counts = pickCounts(data);

  const metric = await prisma.postMetric.upsert({
    where:  { post_id_captured_at: { post_id: data.post_id, captured_at: capturedAt } },
    create: { post_id: data.post_id, captured_at: capturedAt, source: 'MANUAL', ...counts },
    update: { ...counts, source: 'MANUAL' },
  });

  invalidateReportCache();
  res.status(201).json(metric);
};

export const deletePostMetric = async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.metricId);
  if (id === null) throw badRequest('ID số liệu không hợp lệ.');

  const metric = await prisma.postMetric.findUnique({ where: { id }, select: { post_id: true } });
  if (!metric) return res.status(404).json({ error: 'Không tìm thấy số liệu.' });

  await assertCanEditPost(req.user!, metric.post_id);
  await prisma.postMetric.delete({ where: { id } });

  invalidateReportCache();
  res.json({ message: 'Đã xoá số liệu.' });
};

/**
 * Nhập hàng loạt từ CSV. Không dừng cả lô vì một dòng hỏng: dòng nào không
 * tìm thấy bài hoặc không có quyền thì bỏ qua và báo lại số dòng đó, để người
 * nhập sửa file rồi nhập lại phần còn thiếu.
 */
export const bulkPostMetrics = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { rows } = validBody<BulkPostMetricsInput>(req);

  const urls = [...new Set(rows.map((r) => r.post_url).filter((u): u is string => Boolean(u)))];
  const ids  = [...new Set(rows.map((r) => r.post_id).filter((i): i is number => Boolean(i)))];

  const posts = await prisma.post.findMany({
    where:  { OR: [{ id: { in: ids } }, { url: { in: urls } }] },
    select: { id: true, url: true, owner_id: true, assignees: { select: { user_id: true } } },
  });
  const byId  = new Map(posts.map((p) => [p.id, p]));
  const byUrl = new Map(posts.filter((p) => p.url).map((p) => [p.url as string, p]));

  const skipped: Array<{ row: number; reason: string }> = [];
  const now = new Date();
  const accepted: Array<{ postId: number; capturedAt: Date; counts: Counts }> = [];

  rows.forEach((row, index) => {
    const post = (row.post_id ? byId.get(row.post_id) : undefined) ?? (row.post_url ? byUrl.get(row.post_url) : undefined);

    if (!post) {
      skipped.push({ row: index + 1, reason: 'Không tìm thấy bài đăng.' });
      return;
    }
    if (!canEditPostRecord(user, post)) {
      skipped.push({ row: index + 1, reason: 'Không có quyền nhập số liệu cho bài này.' });
      return;
    }

    accepted.push({
      postId:     post.id,
      capturedAt: row.captured_at ? new Date(row.captured_at) : now,
      counts:     pickCounts(row),
    });
  });

  const unique = dedupeBy(accepted, (r) => `${r.postId}|${r.capturedAt.toISOString()}`);

  // Ô trống trong CSV giữ nguyên con số đã có (COALESCE), không xoá nó đi
  await prisma.$transaction(
    chunk(unique, BATCH_SIZE).map((batch) => prisma.$executeRaw`
      INSERT INTO post_metrics (post_id, captured_at, views, likes, comments, shares, reach, impressions, watch_time_seconds, clicks, source)
      VALUES ${Prisma.join(
        batch.map((r) => Prisma.sql`(
          ${r.postId}, ${r.capturedAt},
          ${r.counts.views ?? null}::bigint, ${r.counts.likes ?? null}::bigint,
          ${r.counts.comments ?? null}::bigint, ${r.counts.shares ?? null}::bigint,
          ${r.counts.reach ?? null}::bigint, ${r.counts.impressions ?? null}::bigint,
          ${r.counts.watch_time_seconds ?? null}::bigint, ${r.counts.clicks ?? null}::bigint,
          'CSV'::"MetricSource"
        )`)
      )}
      ON CONFLICT (post_id, captured_at) DO UPDATE SET
        views              = COALESCE(EXCLUDED.views, post_metrics.views),
        likes              = COALESCE(EXCLUDED.likes, post_metrics.likes),
        comments           = COALESCE(EXCLUDED.comments, post_metrics.comments),
        shares             = COALESCE(EXCLUDED.shares, post_metrics.shares),
        reach              = COALESCE(EXCLUDED.reach, post_metrics.reach),
        impressions        = COALESCE(EXCLUDED.impressions, post_metrics.impressions),
        watch_time_seconds = COALESCE(EXCLUDED.watch_time_seconds, post_metrics.watch_time_seconds),
        clicks             = COALESCE(EXCLUDED.clicks, post_metrics.clicks),
        source             = EXCLUDED.source`)
  );

  const saved = unique.length;

  invalidateReportCache();
  res.status(201).json({ saved, skipped });
};

// ─── SỐ LIỆU KÊNH ─────────────────────────────────────────────────────────────

export const listChannelMetrics = async (req: AuthRequest, res: Response) => {
  const channelId = parseId(req.params.id);
  if (channelId === null) throw badRequest('ID kênh không hợp lệ.');

  const range = validQuery<MetricRangeQuery>(req);
  const filter = rangeFilter(range);

  const metrics = await prisma.channelMetric.findMany({
    where:   { channel_id: channelId, ...(Object.keys(filter).length ? { date: filter } : {}) },
    orderBy: { date: 'asc' },
    take:    1000,
  });

  res.json(metrics);
};

export const createChannelMetric = async (req: AuthRequest, res: Response) => {
  const data = validBody<CreateChannelMetricInput>(req);
  await assertCanEditChannel(req.user!, data.channel_id);

  const date = toDateColumn(data.date);
  const counts = { followers: data.followers, reach: data.reach, engagement: data.engagement };

  const metric = await prisma.channelMetric.upsert({
    where:  { channel_id_date: { channel_id: data.channel_id, date } },
    create: { channel_id: data.channel_id, date, ...counts },
    update: counts,
  });

  invalidateReportCache();
  res.status(201).json(metric);
};

export const bulkChannelMetrics = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { rows } = validBody<BulkChannelMetricsInput>(req);

  const channels = await prisma.channel.findMany({ select: { id: true, name: true, owner_id: true } });
  const byId   = new Map(channels.map((c) => [c.id, c]));
  const byName = new Map(channels.map((c) => [c.name.trim().toLowerCase(), c]));

  const skipped: Array<{ row: number; reason: string }> = [];
  const accepted: Array<{ channelId: number; date: string; followers: number | null; reach: number | null; engagement: number | null }> = [];

  rows.forEach((row, index) => {
    const channel =
      (row.channel_id ? byId.get(row.channel_id) : undefined) ??
      (row.channel_name ? byName.get(row.channel_name.toLowerCase()) : undefined);

    if (!channel) {
      skipped.push({ row: index + 1, reason: 'Không tìm thấy kênh.' });
      return;
    }
    if (!isManagerOrOwner(user, channel.owner_id)) {
      skipped.push({ row: index + 1, reason: 'Không có quyền nhập số liệu cho kênh này.' });
      return;
    }

    accepted.push({
      channelId:  channel.id,
      date:       row.date,
      followers:  row.followers ?? null,
      reach:      row.reach ?? null,
      engagement: row.engagement ?? null,
    });
  });

  const unique = dedupeBy(accepted, (r) => `${r.channelId}|${r.date}`);

  await prisma.$transaction(
    chunk(unique, BATCH_SIZE).map((batch) => prisma.$executeRaw`
      INSERT INTO channel_metrics (channel_id, date, followers, reach, engagement)
      VALUES ${Prisma.join(
        batch.map((r) => Prisma.sql`(${r.channelId}, ${r.date}::date, ${r.followers}::int, ${r.reach}::bigint, ${r.engagement}::bigint)`)
      )}
      ON CONFLICT (channel_id, date) DO UPDATE SET
        followers  = COALESCE(EXCLUDED.followers, channel_metrics.followers),
        reach      = COALESCE(EXCLUDED.reach, channel_metrics.reach),
        engagement = COALESCE(EXCLUDED.engagement, channel_metrics.engagement)`)
  );

  const saved = unique.length;

  invalidateReportCache();
  res.status(201).json({ saved, skipped });
};
