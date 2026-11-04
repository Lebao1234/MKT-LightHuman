import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { SimpleCache } from '../helpers/memoryCache';
import { bucketKeys, rangeWindow, VN_OFFSET_MS, type Unit } from '../helpers/vnTime';
import type { OverviewQuery } from '../schemas/media';

/* ==========================================================================
   DASHBOARD TRUYỀN THÔNG — GET /reports/overview
   --------------------------------------------------------------------------
   Cách tính:

   - "Số liệu của một bài" = snapshot MỚI NHẤT của bài đó (DISTINCT ON).
   - Hiệu quả của một kỳ = số liệu của các bài ĐĂNG TRONG KỲ (theo
     published_at). Câu trả lời cho "nội dung tháng này làm tốt tới đâu",
     không phải "tháng này kênh có thêm bao nhiêu view" — câu đó cần số liệu
     theo ngày của nền tảng, thứ chỉ có khi nối API.
   - Kỳ trước = cùng độ dài, nằm ngay trước kỳ này. Với "tháng/quý/năm này"
     chỉ tính phần đã trôi qua, để giữa tháng không bị so với nguyên tháng
     trước.
   - Tương tác = likes + comments + shares.
   - Follower: con số mới nhất của mỗi kênh tại cuối kỳ so với tại đầu kỳ.
   - Mọi mốc ngày theo giờ VN (helpers/vnTime).

   Dữ liệu là của cả team, mọi tài khoản đã duyệt đều xem cùng một con số.
   ========================================================================== */

const cache = new SimpleCache<unknown>(30_000, 200);

/** Gọi sau mỗi lần ghi số liệu / bài đăng để dashboard không trễ 30 giây. */
export const invalidateReportCache = () => cache.clear();

interface Totals {
  posts:       number;
  views:       number;
  engagement:  number;
  reach:       number;
}

const toNum = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

// Lọc bài theo kênh / chiến dịch đang chọn trên dashboard
const scopeFilter = (q: OverviewQuery) => Prisma.sql`
  ${q.channel_id ? Prisma.sql`AND p.channel_id = ${q.channel_id}` : Prisma.empty}
  ${q.campaign_id ? Prisma.sql`AND p.campaign_id = ${q.campaign_id}` : Prisma.empty}`;

const publishedBetween = (start: Date | null, end: Date) =>
  start
    ? Prisma.sql`p.published_at >= ${start} AND p.published_at < ${end}`
    : Prisma.sql`p.published_at IS NOT NULL AND p.published_at < ${end}`;

const LATEST = Prisma.sql`
  latest AS (
    SELECT DISTINCT ON (post_id) post_id, views, likes, comments, shares, reach
    FROM post_metrics
    ORDER BY post_id, captured_at DESC
  )`;

const loadTotals = async (q: OverviewQuery, start: Date | null, end: Date): Promise<Totals> => {
  const [row] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH ${LATEST}
    SELECT
      COUNT(*)::int                                                                  AS posts,
      COALESCE(SUM(l.views), 0)::bigint                                              AS views,
      COALESCE(SUM(COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0)), 0)::bigint AS engagement,
      COALESCE(SUM(l.reach), 0)::bigint                                              AS reach
    FROM posts p
    LEFT JOIN latest l ON l.post_id = p.id
    WHERE ${publishedBetween(start, end)} ${scopeFilter(q)}`;

  return { posts: toNum(row?.posts), views: toNum(row?.views), engagement: toNum(row?.engagement), reach: toNum(row?.reach) };
};

const pctChange = (cur: number, prev: number): number | null =>
  prev === 0 ? (cur === 0 ? 0 : null) : Math.round(((cur - prev) / prev) * 1000) / 10;

const computeOverview = async (q: OverviewQuery) => {
  const now = new Date();
  const win = rangeWindow(q.range, now);
  const end = win.end;
  let start = win.start;
  let unit: Unit = win.unit;

  // "Toàn thời gian": bắt đầu từ bài đăng đầu tiên; quá 24 tháng thì gom theo năm
  if (!start) {
    const [{ first }] = await prisma.$queryRaw<Array<{ first: Date | null }>>`
      SELECT MIN(p.published_at) AS first FROM posts p WHERE TRUE ${scopeFilter(q)}`;
    const f = new Date((first ?? now).getTime() + VN_OFFSET_MS);
    const months = (end.getTime() - f.getTime()) / (30 * 86_400_000);
    unit = months > 24 ? 'year' : 'month';
    start = new Date(Date.UTC(f.getUTCFullYear(), unit === 'year' ? 0 : f.getUTCMonth(), 1) - VN_OFFSET_MS);
  }

  // Kỳ hiện tại chỉ tính tới thời điểm này; kỳ trước cùng độ dài, ngay trước đó
  const effectiveEnd = end.getTime() > now.getTime() ? now : end;
  const span = effectiveEnd.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - span);
  const isAllTime = q.range === 'all';

  const [current, previous] = await Promise.all([
    loadTotals(q, start, end),
    isAllTime ? Promise.resolve(null) : loadTotals(q, prevStart, start),
  ]);

  // ── Xu hướng theo mốc thời gian ─────────────────────────────────────────
  const truncUnit = unit === 'day' ? 'day' : unit === 'month' ? 'month' : 'year';
  const trendRows = await prisma.$queryRaw<Array<{ bucket: string; posts: number; views: bigint; engagement: bigint }>>`
    WITH ${LATEST}
    SELECT
      to_char(date_trunc(${truncUnit}, p.published_at AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS bucket,
      COUNT(*)::int AS posts,
      COALESCE(SUM(l.views), 0)::bigint AS views,
      COALESCE(SUM(COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0)), 0)::bigint AS engagement
    FROM posts p
    LEFT JOIN latest l ON l.post_id = p.id
    WHERE ${publishedBetween(start, end)} ${scopeFilter(q)}
    GROUP BY 1`;
  const trendByKey = new Map(trendRows.map((r) => [r.bucket, r]));
  const trend = bucketKeys(start, end, unit).map((key) => {
    const r = trendByKey.get(key);
    return { bucket: key, posts: toNum(r?.posts), views: toNum(r?.views), engagement: toNum(r?.engagement) };
  });

  // ── Pipeline nội dung: mọi bài, không giới hạn theo kỳ ──────────────────
  const pipelineRows = await prisma.$queryRaw<Array<{ status: string; count: number }>>`
    SELECT p.status::text AS status, COUNT(*)::int AS count
    FROM posts p WHERE TRUE ${scopeFilter(q)}
    GROUP BY p.status`;

  // ── Theo kênh ───────────────────────────────────────────────────────────
  const byChannel = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH ${LATEST},
    followers_end AS (
      SELECT DISTINCT ON (channel_id) channel_id, followers
      FROM channel_metrics WHERE date < ${end}::date + 1
      ORDER BY channel_id, date DESC
    ),
    followers_start AS (
      SELECT DISTINCT ON (channel_id) channel_id, followers
      FROM channel_metrics WHERE date < ${start}::date + 1
      ORDER BY channel_id, date DESC
    )
    SELECT
      c.id, c.name, c.platform::text AS platform,
      COUNT(p.id)::int AS posts,
      COALESCE(SUM(l.views), 0)::bigint AS views,
      COALESCE(SUM(COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0)), 0)::bigint AS engagement,
      MAX(fe.followers) AS followers,
      MAX(fs.followers) AS followers_start
    FROM channels c
    LEFT JOIN posts p ON p.channel_id = c.id AND ${publishedBetween(start, end)}
      ${q.campaign_id ? Prisma.sql`AND p.campaign_id = ${q.campaign_id}` : Prisma.empty}
    LEFT JOIN latest l ON l.post_id = p.id
    LEFT JOIN followers_end fe ON fe.channel_id = c.id
    LEFT JOIN followers_start fs ON fs.channel_id = c.id
    WHERE c.is_active ${q.channel_id ? Prisma.sql`AND c.id = ${q.channel_id}` : Prisma.empty}
    GROUP BY c.id
    ORDER BY views DESC, c.name`;

  const channels = byChannel.map((r) => {
    const followers      = r.followers === null ? null : toNum(r.followers);
    const followersStart = r.followers_start === null ? null : toNum(r.followers_start);
    return {
      id:              toNum(r.id),
      name:            String(r.name),
      platform:        String(r.platform),
      posts:           toNum(r.posts),
      views:           toNum(r.views),
      engagement:      toNum(r.engagement),
      followers,
      follower_growth: followers !== null && followersStart !== null ? followers - followersStart : null,
    };
  });

  const followerGrowth = channels.reduce<number | null>(
    (sum, c) => (c.follower_growth === null ? sum : (sum ?? 0) + c.follower_growth),
    null
  );
  const totalFollowers = channels.reduce<number | null>(
    (sum, c) => (c.followers === null ? sum : (sum ?? 0) + c.followers),
    null
  );

  // ── Theo chiến dịch: chiến dịch có giao với kỳ đang xem ──────────────────
  const byCampaign = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH ${LATEST}
    SELECT
      cp.id, cp.name, cp.status::text AS status, cp.budget, cp.spent, cp.start_date, cp.end_date,
      COUNT(p.id)::int AS posts,
      COALESCE(SUM(l.views), 0)::bigint AS views,
      COALESCE(SUM(COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0)), 0)::bigint AS engagement
    FROM campaigns cp
    LEFT JOIN posts p ON p.campaign_id = cp.id
      ${q.channel_id ? Prisma.sql`AND p.channel_id = ${q.channel_id}` : Prisma.empty}
    LEFT JOIN latest l ON l.post_id = p.id
    WHERE (cp.start_date IS NULL OR cp.start_date < ${end})
      AND (cp.end_date IS NULL OR cp.end_date >= ${start})
      AND cp.status <> 'CANCELLED'
      ${q.campaign_id ? Prisma.sql`AND cp.id = ${q.campaign_id}` : Prisma.empty}
    GROUP BY cp.id
    ORDER BY views DESC, cp.name
    LIMIT 20`;

  const campaigns = byCampaign.map((r) => {
    const views = toNum(r.views);
    const spent = toNum(r.spent);
    const budget = r.budget === null ? null : toNum(r.budget);
    return {
      id:                toNum(r.id),
      name:              String(r.name),
      status:            String(r.status),
      start_date:        r.start_date,
      end_date:          r.end_date,
      budget,
      spent,
      budget_used_pct:   budget ? Math.round((spent / budget) * 1000) / 10 : null,
      posts:             toNum(r.posts),
      views,
      engagement:        toNum(r.engagement),
      cost_per_1k_views: views > 0 ? Math.round((spent / views) * 1000) : null,
    };
  });

  // ── Top bài trong kỳ ─────────────────────────────────────────────────────
  const topRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH ${LATEST}
    SELECT
      p.id, p.title, p.type::text AS type, p.url, p.published_at,
      c.name AS channel_name, c.platform::text AS platform,
      COALESCE(l.views, 0)::bigint AS views,
      (COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0))::bigint AS engagement
    FROM posts p
    LEFT JOIN latest l ON l.post_id = p.id
    LEFT JOIN channels c ON c.id = p.channel_id
    WHERE ${publishedBetween(start, end)} ${scopeFilter(q)}
    ORDER BY l.views DESC NULLS LAST, p.published_at DESC
    LIMIT 10`;

  const topPosts = topRows.map((r) => ({
    id:           toNum(r.id),
    title:        String(r.title),
    type:         String(r.type),
    url:          r.url ?? null,
    published_at: r.published_at,
    channel_name: r.channel_name ?? null,
    platform:     r.platform ?? null,
    views:        toNum(r.views),
    engagement:   toNum(r.engagement),
  }));

  const engagementRate = current.views > 0 ? Math.round((current.engagement / current.views) * 10000) / 100 : null;

  return {
    range:  q.range,
    period: { start, end, unit, previous_start: isAllTime ? null : prevStart },
    kpis: {
      posts_published: { value: current.posts, change_pct: previous ? pctChange(current.posts, previous.posts) : null },
      views:           { value: current.views, change_pct: previous ? pctChange(current.views, previous.views) : null },
      engagement:      { value: current.engagement, change_pct: previous ? pctChange(current.engagement, previous.engagement) : null },
      reach:           { value: current.reach, change_pct: previous ? pctChange(current.reach, previous.reach) : null },
      engagement_rate: engagementRate,
      followers:       totalFollowers,
      follower_growth: followerGrowth,
    },
    pipeline:  pipelineRows.map((r) => ({ status: r.status, count: toNum(r.count) })),
    trend,
    channels,
    campaigns,
    top_posts: topPosts,
    generated_at: now,
  };
};

export const overview = async (req: AuthRequest, res: Response) => {
  const q = validQuery<OverviewQuery>(req);
  const key = `overview:${q.range}:${q.channel_id ?? ''}:${q.campaign_id ?? ''}`;

  const cached = cache.get(key);
  if (cached) return res.json(cached);

  const data = await computeOverview(q);
  cache.set(key, data);
  res.json(data);
};
