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
  ChannelMetricAggregateQuery,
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

const CHANNEL_INT_FIELDS = ['followers', 'new_followers'] as const;
const CHANNEL_BIGINT_FIELDS = [
  'reach', 'engagement', 'views', 'views_organic', 'views_paid', 'viewers',
  'views_3s', 'impressions', 'watch_time_seconds', 'likes', 'comments',
  'shares', 'page_views', 'unique_visitors', 'clicks', 'searches',
] as const;

type ChannelMetricPayload = Partial<
  Record<(typeof CHANNEL_INT_FIELDS)[number] | (typeof CHANNEL_BIGINT_FIELDS)[number], number | null>
> & {
  extra?: Record<string, number | Record<string, string>> | null;
  note?: string | null;
};

const pickChannelFields = (row: ChannelMetricPayload) => {
  const out: Record<string, unknown> = {};
  for (const key of [...CHANNEL_INT_FIELDS, ...CHANNEL_BIGINT_FIELDS]) {
    if (row[key] !== undefined) out[key] = row[key];
  }
  if (row.extra !== undefined) out.extra = row.extra === null ? Prisma.JsonNull : row.extra;
  if (row.note !== undefined) out.note = row.note;
  return out;
};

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

export const aggregateChannelMetrics = async (req: AuthRequest, res: Response) => {
  const channelId = parseId(req.params.id);
  if (channelId === null) throw badRequest('ID kênh không hợp lệ.');

  const q = validQuery<ChannelMetricAggregateQuery>(req);
  const truncUnit = q.period === 'month' ? 'month' : 'week';

  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT
      to_char(date_trunc(${truncUnit}, date), 'YYYY-MM-DD') AS period_start,
      (ARRAY_AGG(followers ORDER BY date DESC) FILTER (WHERE followers IS NOT NULL))[1]::int AS followers,
      COALESCE(SUM(new_followers), 0)::int       AS new_followers,
      COALESCE(SUM(reach), 0)::bigint            AS reach,
      COALESCE(SUM(engagement), 0)::bigint       AS engagement,
      COALESCE(SUM(views), 0)::bigint            AS views,
      COALESCE(SUM(views_organic), 0)::bigint    AS views_organic,
      COALESCE(SUM(views_paid), 0)::bigint       AS views_paid,
      COALESCE(SUM(viewers), 0)::bigint          AS viewers,
      COALESCE(SUM(views_3s), 0)::bigint         AS views_3s,
      COALESCE(SUM(impressions), 0)::bigint      AS impressions,
      COALESCE(SUM(watch_time_seconds), 0)::bigint AS watch_time_seconds,
      COALESCE(SUM(likes), 0)::bigint            AS likes,
      COALESCE(SUM(comments), 0)::bigint         AS comments,
      COALESCE(SUM(shares), 0)::bigint           AS shares,
      COALESCE(SUM(page_views), 0)::bigint       AS page_views,
      COALESCE(SUM(unique_visitors), 0)::bigint  AS unique_visitors,
      COALESCE(SUM(clicks), 0)::bigint           AS clicks,
      COALESCE(SUM(searches), 0)::bigint         AS searches,
      COUNT(*)::int                              AS days_count
    FROM channel_metrics
    WHERE channel_id = ${channelId}
      ${q.from ? Prisma.sql`AND date >= ${new Date(q.from)}::date` : Prisma.empty}
      ${q.to   ? Prisma.sql`AND date <= ${new Date(q.to)}::date`   : Prisma.empty}
    GROUP BY 1
    ORDER BY 1 ASC`;

  res.json(rows);
};

export const summaryAllChannels = async (req: AuthRequest, res: Response) => {
  const q = validQuery<ChannelMetricAggregateQuery>(req);
  const truncUnit = q.period === 'month' ? 'month' : 'week';

  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT
      to_char(date_trunc(${truncUnit}, cm.date), 'YYYY-MM-DD') AS period_start,
      c.id AS channel_id,
      c.name AS channel_name,
      c.platform::text AS platform,
      (ARRAY_AGG(cm.followers ORDER BY cm.date DESC) FILTER (WHERE cm.followers IS NOT NULL))[1]::int AS followers,
      COALESCE(SUM(cm.new_followers), 0)::int AS new_followers,
      COALESCE(SUM(cm.views), 0)::bigint AS views,
      COALESCE(SUM(COALESCE(cm.engagement, COALESCE(cm.likes, 0) + COALESCE(cm.comments, 0) + COALESCE(cm.shares, 0))), 0)::bigint AS engagement,
      COALESCE(SUM(cm.reach), 0)::bigint AS reach,
      COALESCE(SUM(cm.impressions), 0)::bigint AS impressions,
      COALESCE(SUM(cm.watch_time_seconds), 0)::bigint AS watch_time_seconds
    FROM channel_metrics cm
    JOIN channels c ON c.id = cm.channel_id
    WHERE c.is_active = TRUE
      ${q.from ? Prisma.sql`AND cm.date >= ${new Date(q.from)}::date` : Prisma.empty}
      ${q.to   ? Prisma.sql`AND cm.date <= ${new Date(q.to)}::date`   : Prisma.empty}
    GROUP BY 1, c.id, c.name, c.platform
    ORDER BY 1 DESC, c.name ASC`;

  res.json(rows);
};

export const createChannelMetric = async (req: AuthRequest, res: Response) => {
  const data = validBody<CreateChannelMetricInput>(req);
  await assertCanEditChannel(req.user!, data.channel_id);

  const date = toDateColumn(data.date);
  const fields = pickChannelFields(data);

  const metric = await prisma.channelMetric.upsert({
    where:  { channel_id_date: { channel_id: data.channel_id, date } },
    // Người sửa tay một ngày máy đã lấy → ngày đó thành số người nhập, máy không ghi đè nữa
    create: { channel_id: data.channel_id, date, ...fields, source: 'MANUAL' },
    update: { ...fields, source: 'MANUAL' },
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
  type AcceptedRow = {
    channelId: number;
    date: string;
    followers: number | null;
    new_followers: number | null;
    reach: number | null;
    engagement: number | null;
    views: number | null;
    views_organic: number | null;
    views_paid: number | null;
    viewers: number | null;
    views_3s: number | null;
    impressions: number | null;
    watch_time_seconds: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    page_views: number | null;
    unique_visitors: number | null;
    clicks: number | null;
    searches: number | null;
    extra: string | null;
    note: string | null;
  };
  const accepted: AcceptedRow[] = [];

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
      channelId:          channel.id,
      date:               row.date,
      followers:          row.followers ?? null,
      new_followers:      row.new_followers ?? null,
      reach:              row.reach ?? null,
      engagement:         row.engagement ?? null,
      views:              row.views ?? null,
      views_organic:      row.views_organic ?? null,
      views_paid:         row.views_paid ?? null,
      viewers:            row.viewers ?? null,
      views_3s:           row.views_3s ?? null,
      impressions:        row.impressions ?? null,
      watch_time_seconds: row.watch_time_seconds ?? null,
      likes:              row.likes ?? null,
      comments:           row.comments ?? null,
      shares:             row.shares ?? null,
      page_views:         row.page_views ?? null,
      unique_visitors:    row.unique_visitors ?? null,
      clicks:             row.clicks ?? null,
      searches:           row.searches ?? null,
      extra:              row.extra ? JSON.stringify(row.extra) : null,
      note:               row.note ?? null,
    });
  });

  const unique = dedupeBy(accepted, (r) => `${r.channelId}|${r.date}`);

  await prisma.$transaction(
    chunk(unique, BATCH_SIZE).map((batch) => prisma.$executeRaw`
      INSERT INTO channel_metrics (
        channel_id, date, followers, new_followers, reach, engagement,
        views, views_organic, views_paid, viewers, views_3s, impressions,
        watch_time_seconds, likes, comments, shares, page_views, unique_visitors,
        clicks, searches, extra, note, source
      )
      VALUES ${Prisma.join(
        batch.map((r) => Prisma.sql`(
          ${r.channelId}, ${r.date}::date, ${r.followers}::int, ${r.new_followers}::int,
          ${r.reach}::bigint, ${r.engagement}::bigint,
          ${r.views}::bigint, ${r.views_organic}::bigint, ${r.views_paid}::bigint,
          ${r.viewers}::bigint, ${r.views_3s}::bigint, ${r.impressions}::bigint,
          ${r.watch_time_seconds}::bigint, ${r.likes}::bigint, ${r.comments}::bigint,
          ${r.shares}::bigint, ${r.page_views}::bigint, ${r.unique_visitors}::bigint,
          ${r.clicks}::bigint, ${r.searches}::bigint, ${r.extra}::jsonb, ${r.note},
          'CSV'::"MetricSource"
        )`)
      )}
      ON CONFLICT (channel_id, date) DO UPDATE SET
        followers          = COALESCE(EXCLUDED.followers, channel_metrics.followers),
        new_followers      = COALESCE(EXCLUDED.new_followers, channel_metrics.new_followers),
        reach              = COALESCE(EXCLUDED.reach, channel_metrics.reach),
        engagement         = COALESCE(EXCLUDED.engagement, channel_metrics.engagement),
        views              = COALESCE(EXCLUDED.views, channel_metrics.views),
        views_organic      = COALESCE(EXCLUDED.views_organic, channel_metrics.views_organic),
        views_paid         = COALESCE(EXCLUDED.views_paid, channel_metrics.views_paid),
        viewers            = COALESCE(EXCLUDED.viewers, channel_metrics.viewers),
        views_3s           = COALESCE(EXCLUDED.views_3s, channel_metrics.views_3s),
        impressions        = COALESCE(EXCLUDED.impressions, channel_metrics.impressions),
        watch_time_seconds = COALESCE(EXCLUDED.watch_time_seconds, channel_metrics.watch_time_seconds),
        likes              = COALESCE(EXCLUDED.likes, channel_metrics.likes),
        comments           = COALESCE(EXCLUDED.comments, channel_metrics.comments),
        shares             = COALESCE(EXCLUDED.shares, channel_metrics.shares),
        page_views         = COALESCE(EXCLUDED.page_views, channel_metrics.page_views),
        unique_visitors    = COALESCE(EXCLUDED.unique_visitors, channel_metrics.unique_visitors),
        clicks             = COALESCE(EXCLUDED.clicks, channel_metrics.clicks),
        searches           = COALESCE(EXCLUDED.searches, channel_metrics.searches),
        extra              = COALESCE(EXCLUDED.extra, channel_metrics.extra),
        note               = COALESCE(EXCLUDED.note, channel_metrics.note),
        source             = EXCLUDED.source`)
  );

  const saved = unique.length;

  invalidateReportCache();
  res.status(201).json({ saved, skipped });
};
