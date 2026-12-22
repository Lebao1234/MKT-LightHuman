import { Response } from 'express';
import { Prisma, TaskStatus } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { SimpleCache } from '../helpers/memoryCache';
import { hasPermission } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import { bucketKeys, DAY_MS, rangeWindow, VN_OFFSET_MS, vnMidnight, vnParts, vnToday, vnWeekStart, type Unit } from '../helpers/vnTime';
import { resolveAutoKpisForMonth } from './KpiController';
import { parseMonthDate } from '../helpers/kpi';
import type { OverviewQuery } from '../schemas/media';
import type { LeaderWeeklyQuery, MonthlyOverviewQuery, TasksByDueQuery } from '../schemas/management';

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
  ${q.channel_id ? Prisma.sql`AND (p.channel_id = ${q.channel_id} OR EXISTS (SELECT 1 FROM post_channels pc WHERE pc.post_id = p.id AND pc.channel_id = ${q.channel_id}))` : Prisma.empty}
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

/* --------------------------------------------------------------------------
   Lượt xem / tương tác cấp KÊNH (channel_metrics)
   --------------------------------------------------------------------------
   Đội nhập số liệu mỗi tuần theo kênh (sheet "Số liệu tuần"), không nhập theo
   từng bài, nên post_metrics gần như trống. Trước đây thẻ KPI chỉ cộng từ
   post_metrics → hiện "0" ngay cạnh bảng "Theo kênh" ghi 12,9N lượt xem.

   Quy tắc: nếu kỳ đang xem có số liệu kênh thì lấy lượt xem / tương tác / biểu
   đồ từ channel_metrics; không có thì dùng số liệu theo bài như cũ. Số liệu kênh
   không gắn với chiến dịch nên khi lọc theo chiến dịch vẫn dùng số liệu theo bài.
   -------------------------------------------------------------------------- */

interface ChannelTotals { views: number; engagement: number; reach: number }

const CHANNEL_ENGAGEMENT = Prisma.sql`COALESCE(cm.engagement, COALESCE(cm.likes, 0) + COALESCE(cm.comments, 0) + COALESCE(cm.shares, 0))`;

const channelScope = (q: OverviewQuery) =>
  q.channel_id ? Prisma.sql`AND cm.channel_id = ${q.channel_id}` : Prisma.empty;

// Chuyển mốc UTC (đại diện 00:00 giờ VN) về YYYY-MM-DD lịch VN để so sánh đúng với cột DATE
const vnYmd = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** null = kỳ này không có dòng số liệu kênh nào (hoặc đang lọc theo chiến dịch). */
const loadChannelTotals = async (q: OverviewQuery, start: Date, end: Date): Promise<ChannelTotals | null> => {
  if (q.campaign_id) return null;
  const startYmd = vnYmd(start);
  const endYmd = vnYmd(end);
  const [row] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT
      COUNT(*)::int                                          AS n,
      COALESCE(SUM(cm.views), 0)::bigint                     AS views,
      COALESCE(SUM(${CHANNEL_ENGAGEMENT}), 0)::bigint        AS engagement,
      COALESCE(SUM(cm.reach), 0)::bigint                     AS reach
    FROM channel_metrics cm
    JOIN channels c ON c.id = cm.channel_id AND c.is_active
    WHERE cm.date >= ${startYmd}::date AND cm.date < ${endYmd}::date ${channelScope(q)}`;
  if (!row || toNum(row.n) === 0) return null;
  return { views: toNum(row.views), engagement: toNum(row.engagement), reach: toNum(row.reach) };
};

const loadChannelTrend = async (q: OverviewQuery, start: Date, end: Date, truncUnit: string) => {
  const startYmd = vnYmd(start);
  const endYmd = vnYmd(end);
  const rows = await prisma.$queryRaw<Array<{ bucket: string; views: bigint; engagement: bigint }>>`
    SELECT
      to_char(date_trunc(${truncUnit}, cm.date::timestamp), 'YYYY-MM-DD') AS bucket,
      COALESCE(SUM(cm.views), 0)::bigint                                  AS views,
      COALESCE(SUM(${CHANNEL_ENGAGEMENT}), 0)::bigint                     AS engagement
    FROM channel_metrics cm
    JOIN channels c ON c.id = cm.channel_id AND c.is_active
    WHERE cm.date >= ${startYmd}::date AND cm.date < ${endYmd}::date ${channelScope(q)}
    GROUP BY 1`;
  return new Map(rows.map((r) => [r.bucket, r]));
};

const pctChange = (cur: number, prev: number): number | null =>
  prev === 0 ? (cur === 0 ? 0 : null) : Math.round(((cur - prev) / prev) * 1000) / 10;

/** Cửa sổ của một tháng cụ thể (giờ VN), dùng cho báo cáo tháng. */
const monthWindow = (ym: string): { start: Date; end: Date; unit: Unit } => {
  const [y, m] = ym.split('-').map(Number);
  return { start: vnMidnight(y, m - 1, 1), end: vnMidnight(y, m, 1), unit: 'day' };
};

const computeOverview = async (q: OverviewQuery) => {
  const now = new Date();
  const win = q.month ? monthWindow(q.month) : rangeWindow(q.range, now);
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
  // Báo cáo một tháng đã qua: so với TRỌN tháng liền trước (11/2026 ↔ 10/2026), không
  // phải một khoảng cùng số ngày — đúng cách đọc báo cáo tháng. Tháng đang chạy thì
  // vẫn so cùng độ dài như các kỳ khác.
  const fullPastMonth = Boolean(q.month) && end.getTime() <= now.getTime();
  const prevStart = fullPastMonth
    ? vnMidnight(Number(q.month!.slice(0, 4)), Number(q.month!.slice(5, 7)) - 2, 1)
    : new Date(start.getTime() - span);
  const isAllTime = !q.month && q.range === 'all';

  const [currentPosts, previousPosts, currentChannel, previousChannel] = await Promise.all([
    loadTotals(q, start, end),
    isAllTime ? Promise.resolve(null) : loadTotals(q, prevStart, start),
    loadChannelTotals(q, start, end),
    isAllTime ? Promise.resolve(null) : loadChannelTotals(q, prevStart, start),
  ]);

  // Kỳ này có số liệu kênh → cả hai kỳ cùng lấy từ kênh (kỳ trước thiếu thì là 0,
  // không trộn hai nguồn khác nhau rồi tính % thay đổi).
  const useChannel = currentChannel !== null;
  const overlay = (posts: Totals, ch: ChannelTotals | null): Totals => ({
    ...posts,
    views:      ch?.views ?? 0,
    engagement: ch?.engagement ?? 0,
    reach:      ch?.reach ?? 0,
  });
  const current  = useChannel ? overlay(currentPosts, currentChannel) : currentPosts;
  const previous = previousPosts && (useChannel ? overlay(previousPosts, previousChannel) : previousPosts);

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
  const channelTrendByKey = useChannel ? await loadChannelTrend(q, start, end, truncUnit) : null;
  const trend = bucketKeys(start, end, unit).map((key) => {
    const r = trendByKey.get(key);
    const c = channelTrendByKey?.get(key);
    return {
      bucket:     key,
      posts:      toNum(r?.posts),
      views:      channelTrendByKey ? toNum(c?.views) : toNum(r?.views),
      engagement: channelTrendByKey ? toNum(c?.engagement) : toNum(r?.engagement),
    };
  });

  // ── Pipeline nội dung: mọi bài, không giới hạn theo kỳ ──────────────────
  const pipelineRows = await prisma.$queryRaw<Array<{ status: string; count: number }>>`
    SELECT p.status::text AS status, COUNT(*)::int AS count
    FROM posts p WHERE TRUE ${scopeFilter(q)}
    GROUP BY p.status`;

  // ── Theo kênh (lượt xem & tương tác cộng từ channel_metrics như sheet "Số liệu tuần") ──
  const endYmd = vnYmd(end);
  const startYmd = start ? vnYmd(start) : null;
  const byChannel = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    WITH cm_period AS (
      SELECT
        channel_id,
        COALESCE(SUM(views), 0)::bigint AS views,
        COALESCE(SUM(COALESCE(engagement, COALESCE(likes, 0) + COALESCE(comments, 0) + COALESCE(shares, 0))), 0)::bigint AS engagement,
        COALESCE(SUM(reach), 0)::bigint AS reach
      FROM channel_metrics
      WHERE date < ${endYmd}::date ${startYmd ? Prisma.sql`AND date >= ${startYmd}::date` : Prisma.empty}
      GROUP BY channel_id
    ),
    followers_end AS (
      SELECT DISTINCT ON (channel_id) channel_id, followers
      FROM channel_metrics WHERE date < ${endYmd}::date
      ORDER BY channel_id, date DESC
    ),
    followers_start AS (
      SELECT DISTINCT ON (channel_id) channel_id, followers
      FROM channel_metrics WHERE ${startYmd ? Prisma.sql`date < ${startYmd}::date` : Prisma.sql`FALSE`}
      ORDER BY channel_id, date DESC
    )
    SELECT
      c.id, c.name, c.platform::text AS platform,
      COUNT(DISTINCT p.id)::int AS posts,
      COALESCE(MAX(cm.views), 0)::bigint AS views,
      COALESCE(MAX(cm.engagement), 0)::bigint AS engagement,
      COALESCE(MAX(cm.reach), 0)::bigint AS reach,
      MAX(fe.followers) AS followers,
      MAX(fs.followers) AS followers_start
    FROM channels c
    LEFT JOIN posts p ON (
      p.channel_id = c.id
      OR EXISTS (SELECT 1 FROM post_channels pc WHERE pc.post_id = p.id AND pc.channel_id = c.id)
    )
      AND ${publishedBetween(start, end)}
      ${q.campaign_id ? Prisma.sql`AND p.campaign_id = ${q.campaign_id}` : Prisma.empty}
    LEFT JOIN cm_period cm ON cm.channel_id = c.id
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

  // ── Xu hướng kỳ trước (so sánh tương tác trên biểu đồ đường) ─────────────
  const prevTrendRows = !isAllTime
    ? await prisma.$queryRaw<Array<{ bucket: string; posts: number; views: bigint; engagement: bigint }>>`
        WITH ${LATEST}
        SELECT
          to_char(date_trunc(${truncUnit}, p.published_at AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS bucket,
          COUNT(*)::int AS posts,
          COALESCE(SUM(l.views), 0)::bigint AS views,
          COALESCE(SUM(COALESCE(l.likes,0) + COALESCE(l.comments,0) + COALESCE(l.shares,0)), 0)::bigint AS engagement
        FROM posts p
        LEFT JOIN latest l ON l.post_id = p.id
        WHERE ${publishedBetween(prevStart, start)} ${scopeFilter(q)}
        GROUP BY 1`
    : [];
  const prevTrendByKey = new Map(prevTrendRows.map((r) => [r.bucket, r]));
  const prevChannelTrendByKey = useChannel && !isAllTime ? await loadChannelTrend(q, prevStart, start, truncUnit) : null;
  const previousTrend = !isAllTime
    ? bucketKeys(prevStart, start, unit).map((key) => {
        const r = prevTrendByKey.get(key);
        const c = prevChannelTrendByKey?.get(key);
        return {
          bucket:     key,
          posts:      toNum(r?.posts),
          views:      prevChannelTrendByKey ? toNum(c?.views) : toNum(r?.views),
          engagement: prevChannelTrendByKey ? toNum(c?.engagement) : toNum(r?.engagement),
        };
      })
    : [];

  // ── Kế hoạch tháng tới ──────────────────────────────────────────────────
  // Trang Tổng quan truyền thông chỉ tổng hợp số liệu TRUYỀN THÔNG. Số liệu công việc
  // (tiến độ, trễ hạn…) nằm ở nhóm trang Công việc — không tính lại ở đây, để hai
  // nơi không bao giờ hiện hai con số khác nhau cho cùng một việc.
  const { y: curY, m: curM } = vnParts(now);
  const nextMonthStart = vnMidnight(curY, curM + 1, 1);
  const monthAfterNextStart = vnMidnight(curY, curM + 2, 1);
  const todayStart = vnToday(now).start;

  const upcomingCampaigns = await prisma.campaign.findMany({
    where: {
      status: { not: 'CANCELLED' },
      OR: [
        { start_date: { gte: nextMonthStart, lt: monthAfterNextStart } },
        { AND: [{ start_date: { lt: monthAfterNextStart } }, { end_date: { gte: nextMonthStart } }] },
        { AND: [{ start_date: null }, { status: { in: ['PLANNED', 'PENDING_REVIEW'] } }] },
      ],
    },
    include: { owner: { select: USER_SUMMARY_SELECT } },
    orderBy: [{ start_date: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }],
    take: 20,
  });

  // ── Cần chú ý (toàn hệ thống, không phụ thuộc kỳ / bộ lọc đang xem) ─────────
  // "Bài đến hạn" = ngày đăng dự kiến ≤ hôm nay mà chưa đăng / huỷ — cùng định nghĩa
  // với dòng "Bài / video đến hạn đăng" của bảng tính tổng quan.
  const endOfToday = vnToday(now).end;
  const [postsDue, postsReview, campaignsOverdue, campaignsReview] = await Promise.all([
    prisma.post.count({
      where: { status: { notIn: ['PUBLISHED', 'ARCHIVED', 'CANCELLED'] }, scheduled_at: { lt: endOfToday } },
    }),
    prisma.post.count({ where: { status: 'REVIEW' } }),
    prisma.campaign.count({
      where: { status: { in: ['PLANNED', 'ACTIVE', 'PAUSED', 'PENDING_REVIEW'] }, end_date: { lt: todayStart } },
    }),
    prisma.campaign.count({ where: { status: 'PENDING_REVIEW' } }),
  ]);

  return {
    range:  q.range,
    period: { start, end, unit, previous_start: isAllTime ? null : prevStart },
    kpis: {
      posts_published: { value: current.posts, change_pct: previous ? pctChange(current.posts, previous.posts) : null },
      views:           { value: current.views, change_pct: previous ? pctChange(current.views, previous.views) : null },
      engagement:      { value: current.engagement, change_pct: previous ? pctChange(current.engagement, previous.engagement) : null },
      previous_engagement: previous ? previous.engagement : null,
      reach:           { value: current.reach, change_pct: previous ? pctChange(current.reach, previous.reach) : null },
      engagement_rate: engagementRate,
      followers:       totalFollowers,
      follower_growth: followerGrowth,
    },
    alerts: {
      posts_due:         postsDue,
      posts_review:      postsReview,
      campaigns_overdue: campaignsOverdue,
      campaigns_review:  campaignsReview,
    },
    pipeline:           pipelineRows.map((r) => ({ status: r.status, count: toNum(r.count) })),
    trend,
    previous_trend:     previousTrend,
    channels,
    campaigns,
    upcoming_campaigns: upcomingCampaigns,
    top_posts:          topPosts,
    generated_at:       now,
  };
};

export const overview = async (req: AuthRequest, res: Response) => {
  const q = validQuery<OverviewQuery>(req);
  const key = `overview:${q.month ?? q.range}:${q.channel_id ?? ''}:${q.campaign_id ?? ''}`;

  const cached = cache.get(key);
  if (cached) return res.json(cached);

  const data = await computeOverview(q);
  cache.set(key, data);
  res.json(data);
};

// ─── GIAI ĐOẠN 4: TASK THEO HẠN ──────────────────────────────────────────────

const OPEN_TASK_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW'];

export const tasksByDue = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const q = validQuery<TasksByDueQuery>(req);

  const targetUserId = hasPermission(user, 'tasks.team') ? q.user_id : user.id;
  const userFilter: Prisma.TaskWhereInput = targetUserId
    ? { OR: [{ assignee_id: targetUserId }, { owner_id: targetUserId, assignee_id: null }] }
    : {};

  const tasks = await prisma.task.findMany({
    where: {
      status: { in: OPEN_TASK_STATUSES },
      ...userFilter,
    },
    include: {
      owner:         { select: USER_SUMMARY_SELECT },
      assignee:      { select: USER_SUMMARY_SELECT },
      collaborators: { select: { user_id: true, user: { select: USER_SUMMARY_SELECT } } },
      post:          { select: { id: true, title: true } },
      campaign:      { select: { id: true, name: true } },
    },
    orderBy: [{ due_at: { sort: 'asc', nulls: 'last' } }, { start_at: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }],
    take: 500,
  });

  const now = new Date();
  const { start: todayStart, end: todayEnd } = vnToday(now);
  const thisWeekStart = vnWeekStart(now);
  const nextWeekStart = new Date(thisWeekStart.getTime() + 7 * DAY_MS);
  const nextWeekEnd   = new Date(nextWeekStart.getTime() + 7 * DAY_MS);

  const groups = {
    overdue:   [] as typeof tasks,
    today:     [] as typeof tasks,
    this_week: [] as typeof tasks,
    next_week: [] as typeof tasks,
    later:     [] as typeof tasks,
    no_due:    [] as typeof tasks,
  };

  for (const t of tasks) {
    const due = t.due_at ?? t.start_at;
    if (!due) {
      groups.no_due.push(t);
    } else if (due.getTime() < todayStart.getTime()) {
      groups.overdue.push(t);
    } else if (due.getTime() < todayEnd.getTime()) {
      groups.today.push(t);
    } else if (due.getTime() < nextWeekStart.getTime()) {
      groups.this_week.push(t);
    } else if (due.getTime() < nextWeekEnd.getTime()) {
      groups.next_week.push(t);
    } else {
      groups.later.push(t);
    }
  }

  res.json({
    counts: {
      overdue:   groups.overdue.length,
      today:     groups.today.length,
      this_week: groups.this_week.length,
      next_week: groups.next_week.length,
      later:     groups.later.length,
      no_due:    groups.no_due.length,
      total:     tasks.length,
    },
    groups,
  });
};

// ─── GIAI ĐOẠN 4: BẢNG LEADER THEO TUẦN ────────────────────────────────────────

export const leaderWeekly = async (req: AuthRequest, res: Response) => {
  const q = validQuery<LeaderWeeklyQuery>(req);
  const now = new Date();
  const weekStart = q.week_start
    ? new Date(`${q.week_start}T00:00:00+07:00`)
    : vnWeekStart(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS);

  const users = await prisma.user.findMany({
    where:   { approved: true },
    select:  { id: true, name: true, email: true, role: true, avatar_url: true },
    orderBy: { name: 'asc' },
  });

  const [tasks, publishedPosts] = await Promise.all([
    prisma.task.findMany({
      where: {
        OR: [
          { start_at: { gte: weekStart, lt: weekEnd } },
          { due_at:   { gte: weekStart, lt: weekEnd } },
          { created_at: { gte: weekStart, lt: weekEnd } },
          { status: { in: OPEN_TASK_STATUSES }, due_at: { lt: weekStart } },
        ],
      },
      select: { id: true, owner_id: true, assignee_id: true, status: true, due_at: true, start_at: true },
    }),
    prisma.post.findMany({
      where:  { status: 'PUBLISHED', published_at: { gte: weekStart, lt: weekEnd } },
      select: { id: true, owner_id: true, assignees: { select: { user_id: true } } },
    }),
  ]);

  const rows = users.map((u) => {
    const myTasks = tasks.filter((t) => (t.assignee_id ?? t.owner_id) === u.id);
    const done = myTasks.filter((t) => t.status === 'DONE').length;
    const review = myTasks.filter((t) => t.status === 'REVIEW').length;
    const overdue = myTasks.filter((t) => {
      if (!OPEN_TASK_STATUSES.includes(t.status)) return false;
      const due = t.due_at ?? t.start_at;
      return due ? due.getTime() < now.getTime() : false;
    }).length;
    const myPosts = publishedPosts.filter(
      (p) => p.owner_id === u.id || p.assignees.some((a) => a.user_id === u.id)
    ).length;

    return {
      user:            u,
      total_tasks:     myTasks.length,
      done_tasks:      done,
      review_tasks:    review,
      overdue_tasks:   overdue,
      posts_published: myPosts,
    };
  });

  res.json({
    week_start: weekStart,
    week_end:   weekEnd,
    rows,
  });
};

// ─── GIAI ĐOẠN 4: TỔNG QUAN THÁNG ──────────────────────────────────────────────

export const monthlyOverview = async (req: AuthRequest, res: Response) => {
  // Trang chủ (Bảng điều hành) cho cả team xem, kể cả tiến độ từng người — quyết định
  // minh bạch của team (22/12/2026). Quyền vào vẫn là media.view/media.manage ở route.

  const q = validQuery<MonthlyOverviewQuery>(req);
  const { start, end, label } = parseMonthDate(q.month);
  const now = new Date();
  const dueCutoff = end.getTime() < now.getTime() ? end : now;

  const todayStart = vnToday(now).start;
  const endOfToday = vnToday(now).end;

  const [kpiResult, users, monthTasks, monthPosts, dueUnpublished, overdueOpenTasks, postsDueCount, postsReview, campaignsOverdue, campaignsReview] = await Promise.all([
    resolveAutoKpisForMonth(label),
    prisma.user.findMany({
      where:   { approved: true },
      select:  { id: true, name: true, email: true, role: true, avatar_url: true },
      orderBy: { name: 'asc' },
    }),
    prisma.task.findMany({
      where: {
        OR: [
          { due_at:   { gte: start, lt: end } },
          { start_at: { gte: start, lt: end } },
          { completed_at: { gte: start, lt: end } },
        ],
      },
      select: { id: true, owner_id: true, assignee_id: true, status: true },
    }),
    prisma.post.findMany({
      where:  { status: 'PUBLISHED', published_at: { gte: start, lt: end } },
      select: { id: true, owner_id: true, assignees: { select: { user_id: true } } },
    }),
    prisma.post.findMany({
      where: {
        scheduled_at: { not: null, lte: dueCutoff },
        status:       { notIn: ['PUBLISHED', 'CANCELLED', 'ARCHIVED'] },
      },
      include: {
        channel:  { select: { id: true, name: true, platform: true } },
        owner:    { select: USER_SUMMARY_SELECT },
        campaign: { select: { id: true, name: true } },
      },
      orderBy: { scheduled_at: 'asc' },
      take: 100,
    }),
    // Việc còn mở mà hạn đã qua (trước 0h hôm nay), mọi tháng: việc trễ từ tháng trước vẫn cần thấy.
    prisma.task.findMany({
      where:  { status: { in: ['TODO', 'IN_PROGRESS', 'REVIEW'] }, due_at: { lt: todayStart } },
      select: { owner_id: true, assignee_id: true },
    }),
    // "Bài đến hạn" = ngày đăng dự kiến ≤ hôm nay mà chưa đăng / huỷ (không giới hạn 100 như danh sách)
    prisma.post.count({
      where: { status: { notIn: ['PUBLISHED', 'ARCHIVED', 'CANCELLED'] }, scheduled_at: { lt: endOfToday } },
    }),
    prisma.post.count({ where: { status: 'REVIEW' } }),
    prisma.campaign.count({
      where: { status: { in: ['PLANNED', 'ACTIVE', 'PAUSED', 'PENDING_REVIEW'] }, end_date: { lt: todayStart } },
    }),
    prisma.campaign.count({ where: { status: 'PENDING_REVIEW' } }),
  ]);

  // Việc đã Hủy không tính vào tổng — khớp cách bảng tính tổng quan đếm (Hùng 16/19)
  const counted = monthTasks.filter((t) => t.status !== 'CANCELLED');
  const nTasks = (st: TaskStatus) => counted.filter((t) => t.status === st).length;
  const tasks = {
    total:           counted.length,
    done:            nTasks('DONE'),
    in_progress:     nTasks('IN_PROGRESS'),
    todo:            nTasks('TODO'),
    review:          nTasks('REVIEW'),
    overdue:         overdueOpenTasks.length,
    completion_rate: counted.length > 0 ? Math.round((nTasks('DONE') / counted.length) * 1000) / 10 : null,
  };

  // Người có việc nhưng tài khoản chưa được duyệt vẫn phải hiện ra: việc của họ đã nằm
  // trong tổng ở trên, bỏ họ khỏi bảng thì tổng từng người không cộng ra tổng.
  const knownIds = new Set(users.map((u) => u.id));
  const extraIds = [...new Set([...monthTasks, ...overdueOpenTasks].map((t) => t.assignee_id ?? t.owner_id))]
    .filter((id) => !knownIds.has(id));
  const extraUsers = extraIds.length
    ? await prisma.user.findMany({
        where:  { id: { in: extraIds } },
        select: { id: true, name: true, email: true, role: true, avatar_url: true },
      })
    : [];
  const progressUsers = [...users, ...extraUsers].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'vi'));

  const member_progress = progressUsers
    .map((u) => {
      const uTasks = counted.filter((t) => (t.assignee_id ?? t.owner_id) === u.id);
      const doneTasks = uTasks.filter((t) => t.status === 'DONE').length;
      const postsPublished = monthPosts.filter(
        (p) => p.owner_id === u.id || p.assignees.some((a) => a.user_id === u.id)
      ).length;

      return {
        user:              u,
        total_tasks:       uTasks.length,
        done_tasks:        doneTasks,
        review_tasks:      uTasks.filter((t) => t.status === 'REVIEW').length,
        in_progress_tasks: uTasks.filter((t) => t.status === 'IN_PROGRESS').length,
        overdue_tasks:     overdueOpenTasks.filter((t) => (t.assignee_id ?? t.owner_id) === u.id).length,
        completion_rate:   uTasks.length > 0 ? Math.round((doneTasks / uTasks.length) * 1000) / 10 : null,
        posts_published:   postsPublished,
      };
    })
    .filter((m) => m.total_tasks > 0 || m.posts_published > 0 || m.overdue_tasks > 0);

  res.json({
    month:                 label,
    kpis:                  kpiResult.items,
    tasks,
    alerts: {
      tasks_overdue:     tasks.overdue,
      tasks_review:      tasks.review,
      posts_due:         postsDueCount,
      posts_review:      postsReview,
      campaigns_overdue: campaignsOverdue,
      campaigns_review:  campaignsReview,
    },
    member_progress,
    due_unpublished_posts: dueUnpublished,
  });
};
