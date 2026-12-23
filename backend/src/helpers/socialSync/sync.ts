import { Prisma } from '@prisma/client';
import { prismaBase } from '../../config/db';
import { DAY_MS, vnMidnight, vnParts } from '../vnTime';
import { invalidateReportCache } from '../../controllers/ReportController';
import { facebookTokenFor, isSocialSyncConfigured, youtubeApiKey, type FacebookPageSource } from './config';
import { fetchPageDaily, fetchPagePosts, fetchPostCounts, numericTokens, type PostCounts } from './facebook';
import { fetchChannelStats, fetchVideoCounts, youtubeVideoId } from './youtube';
import { mapLimit, SourceError } from './http';

/**
 * ĐỒNG BỘ SỐ LIỆU KÊNH (Facebook / YouTube) → channel_metrics + post_metrics.
 *
 * Nguyên tắc:
 * 1. KHÔNG BAO GIỜ ghi đè số người nhập: dòng có source MANUAL/CSV giữ nguyên
 *    (ON CONFLICT … WHERE source = 'API').
 * 2. KHÔNG cộng trùng với số nhập tay cũ: số tuần nhập tay được ghi vào MỘT ngày
 *    (ngày cuối tuần), còn máy ghi theo TỪNG ngày. Nên máy chỉ ghi những ngày SAU
 *    ngày nhập tay gần nhất của kênh đó.
 * 3. Lấy lại 3 ngày gần nhất mỗi lần chạy: Facebook chốt số theo giờ Thái Bình
 *    Dương và còn cập nhật muộn, số của ngày hôm qua lúc 7h sáng VN chưa đủ.
 * 4. Ghi bằng client gốc (prismaBase, không qua nhật ký hoạt động): đây là dữ
 *    liệu máy lấy — giống job nền — bấm "Lấy ngay" không được sinh hàng chục
 *    dòng nhật ký.
 *
 * Mỗi lần chỉ chạy một lượt trong một tiến trình; gọi trong lúc đang chạy thì
 * nhận chung kết quả của lượt đó.
 */

const BACKFILL_DAYS = 30;   // kênh mới gắn: lấy lùi tối đa 30 ngày
const REFETCH_DAYS = 3;     // lấy lại 3 ngày gần nhất mỗi lượt
const POST_WINDOW_DAYS = 90; // chỉ cập nhật bài đăng trong 90 ngày gần đây
const MAX_POSTS_PER_CHANNEL = 300;

export interface ChannelSyncResult {
  channel_id: number;
  channel_name: string;
  platform: string;
  ok: boolean;
  /** Số ngày số liệu kênh đã ghi */
  days: number;
  /** Số bài đã cập nhật số liệu */
  posts: number;
  /** Bài có link nhưng không tìm thấy trên nền tảng */
  unmatched: number;
  error?: string;
  /** Lý do không ghi số liệu kênh (vd đã có số nhập tay tới hôm qua) */
  note?: string;
}

export interface SyncSummary {
  started_at: string;
  finished_at: string;
  trigger: 'job' | 'manual';
  results: ChannelSyncResult[];
}

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymdOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));
const maxYmd = (...days: Array<string | null>) => days.filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;

/** Hôm qua (YYYY-MM-DD) theo lịch VN — ngày gần nhất được ghi số. */
const vnYesterday = (now: Date) => {
  const { y, m, d } = vnParts(now);
  return ymdOf(new Date(Date.UTC(y, m, d - 1)));
};

/** Khoảng ngày cần lấy cho một kênh, hoặc null nếu không còn ngày nào được ghi. */
const dateWindow = async (channelId: number, yesterday: string) => {
  const [r] = await prismaBase.$queryRaw<Array<{ manual: Date | null; api: Date | null }>>`
    SELECT MAX(date) FILTER (WHERE source <> 'API') AS manual,
           MAX(date) FILTER (WHERE source = 'API')  AS api
    FROM channel_metrics WHERE channel_id = ${channelId}`;
  const manual = r?.manual ? ymdOf(r.manual) : null;
  const api = r?.api ? ymdOf(r.api) : null;
  const from = maxYmd(
    addDays(yesterday, -(BACKFILL_DAYS - 1)),
    api ? addDays(api, -(REFETCH_DAYS - 1)) : null,
    manual ? addDays(manual, 1) : null,
  )!;
  return { from, to: yesterday, manualUntil: manual, empty: from > yesterday };
};

type DayRow = {
  date: string;
  followers?: number | null;
  new_followers?: number | null;
  views?: number | null;
  engagement?: number | null;
  views_3s?: number | null;
  page_views?: number | null;
  extra?: Record<string, number> | null;
};

/** Ghi số liệu kênh theo ngày; dòng người nhập (MANUAL/CSV) không bị đụng tới. */
const writeChannelDays = async (channelId: number, rows: DayRow[]): Promise<number> => {
  if (!rows.length) return 0;
  const n = (v: number | null | undefined) => (v === undefined ? null : v);
  return prismaBase.$executeRaw`
    INSERT INTO channel_metrics (channel_id, date, followers, new_followers, views, engagement, views_3s, page_views, extra, source)
    VALUES ${Prisma.join(rows.map((r) => Prisma.sql`(
      ${channelId}, ${r.date}::date, ${n(r.followers)}::int, ${n(r.new_followers)}::int,
      ${n(r.views)}::bigint, ${n(r.engagement)}::bigint, ${n(r.views_3s)}::bigint, ${n(r.page_views)}::bigint,
      ${r.extra ? JSON.stringify(r.extra) : null}::jsonb, 'API'::"MetricSource"
    )`))}
    ON CONFLICT (channel_id, date) DO UPDATE SET
      followers     = EXCLUDED.followers,
      new_followers = EXCLUDED.new_followers,
      views         = EXCLUDED.views,
      engagement    = EXCLUDED.engagement,
      views_3s      = EXCLUDED.views_3s,
      page_views    = EXCLUDED.page_views,
      extra         = EXCLUDED.extra
    WHERE channel_metrics.source = 'API'`;
};

/** Ảnh chụp số liệu bài trong ngày (00:00 VN hôm nay); bản người nhập không bị ghi đè. */
const writePostSnapshots = async (snapshots: Map<number, PostCounts>, capturedAt: Date): Promise<void> => {
  const rows = [...snapshots.entries()];
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    await prismaBase.$executeRaw`
      INSERT INTO post_metrics (post_id, captured_at, views, likes, comments, shares, clicks, source)
      VALUES ${Prisma.join(batch.map(([postId, c]) => Prisma.sql`(
        ${postId}, ${capturedAt}, ${c.views}::bigint, ${c.likes}::bigint, ${c.comments}::bigint,
        ${c.shares}::bigint, ${c.clicks}::bigint, 'API'::"MetricSource"
      )`))}
      ON CONFLICT (post_id, captured_at) DO UPDATE SET
        views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments,
        shares = EXCLUDED.shares, clicks = EXCLUDED.clicks
      WHERE post_metrics.source = 'API'`;
  }
};

/** Bài của kênh có link, đăng trong 90 ngày gần đây. */
const recentPostLinks = async (channelId: number, now: Date) => {
  const since = new Date(now.getTime() - POST_WINDOW_DAYS * DAY_MS);
  return prismaBase.postChannel.findMany({
    where: {
      channel_id: channelId,
      url: { not: null },
      OR: [
        { published_at: { gte: since } },
        { published_at: null, post: { OR: [{ published_at: { gte: since } }, { published_at: null, created_at: { gte: since } }] } },
      ],
    },
    select: { post_id: true, url: true },
    orderBy: { id: 'desc' },
    take: MAX_POSTS_PER_CHANNEL,
  });
};

// Cộng dồn khi một bài đăng lên nhiều kênh cùng được tự lấy (mỗi bài một dòng snapshot)
const addCounts = (map: Map<number, PostCounts>, postId: number, c: PostCounts) => {
  const prev = map.get(postId);
  if (!prev) return void map.set(postId, { ...c });
  const plus = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  map.set(postId, {
    views: plus(prev.views, c.views), likes: plus(prev.likes, c.likes), comments: plus(prev.comments, c.comments),
    shares: plus(prev.shares, c.shares), clicks: plus(prev.clicks, c.clicks),
  });
};

type SyncChannel = { id: number; name: string; platform: string; external_id: string };

const syncFacebook = async (ch: SyncChannel, now: Date, yesterday: string, posts: Map<number, PostCounts>): Promise<ChannelSyncResult> => {
  const token = facebookTokenFor(ch.external_id);
  if (!token) throw new SourceError('Máy chủ chưa có token cho Fanpage này (biến FACEBOOK_PAGE_TOKENS).', 'auth');
  const src: FacebookPageSource = { pageId: ch.external_id, token };
  const result: ChannelSyncResult = { channel_id: ch.id, channel_name: ch.name, platform: ch.platform, ok: true, days: 0, posts: 0, unmatched: 0 };

  // ── Số liệu kênh theo ngày ──
  const win = await dateWindow(ch.id, yesterday);
  if (win.empty) {
    result.note = `Đã có số nhập tay tới ngày ${win.manualUntil} — không ghi đè.`;
  } else {
    const days = await fetchPageDaily(src, win.from, win.to);
    result.days = await writeChannelDays(ch.id, [...days.entries()].map(([date, v]) => ({ date, ...v })));
  }

  // ── Số liệu từng bài ──
  const links = await recentPostLinks(ch.id, now);
  if (links.length) {
    const graphPosts = await fetchPagePosts(src, new Date(now.getTime() - (POST_WINDOW_DAYS + 30) * DAY_MS));
    const byToken = new Map<string, string>();
    for (const p of graphPosts) {
      const own = p.id.split('_')[1];
      if (own) byToken.set(own, p.id);
      for (const t of numericTokens(p.permalink, src.pageId)) if (!byToken.has(t)) byToken.set(t, p.id);
    }
    const matched = links.map((l) => {
      const tokens = numericTokens(l.url ?? '', src.pageId);
      const graphId = tokens.map((t) => byToken.get(t)).find(Boolean);
      // Không có trong danh sách (vd reel không hiện ở /posts): thử thẳng <trang>_<id cuối của link>
      return { postId: l.post_id, graphId: graphId ?? (tokens.length ? `${src.pageId}_${tokens.at(-1)}` : null), guessed: !graphId };
    });
    await mapLimit(matched, 4, async (m) => {
      if (!m.graphId) return void result.unmatched++;
      try {
        addCounts(posts, m.postId, await fetchPostCounts(src, m.graphId));
        result.posts++;
      } catch (err) {
        // Link đoán sai / bài đã xoá → không khớp; lỗi token / hạn mức thì dừng cả kênh
        const notThere = err instanceof SourceError && (err.kind === 'not_found' || (m.guessed && err.kind === 'other'));
        if (notThere) return void result.unmatched++;
        throw err;
      }
    });
  }
  return result;
};

const syncYoutube = async (ch: SyncChannel, now: Date, yesterday: string, posts: Map<number, PostCounts>): Promise<ChannelSyncResult> => {
  const key = youtubeApiKey();
  if (!key) throw new SourceError('Máy chủ chưa cấu hình khoá YouTube (biến YOUTUBE_API_KEY).', 'auth');
  const result: ChannelSyncResult = { channel_id: ch.id, channel_name: ch.name, platform: ch.platform, ok: true, days: 0, posts: 0, unmatched: 0 };

  const stats = await fetchChannelStats(key, ch.external_id);
  const win = await dateWindow(ch.id, yesterday);
  if (win.empty) {
    result.note = `Đã có số nhập tay tới ngày ${win.manualUntil} — không ghi đè.`;
  } else {
    // Lượt xem của ngày = tổng hiện tại − tổng của lần chụp trước (máy lấy, ngày trước đó).
    // Server nghỉ vài ngày thì phần chênh dồn vào ngày được ghi — không chia đều.
    const [prev] = await prismaBase.$queryRaw<Array<{ total: string | null }>>`
      SELECT extra->>'total_views' AS total FROM channel_metrics
      WHERE channel_id = ${ch.id} AND source = 'API' AND date < ${yesterday}::date AND extra ? 'total_views'
      ORDER BY date DESC LIMIT 1`;
    const prevTotal = prev?.total != null ? Number(prev.total) : null;
    const views = stats.totalViews !== null && prevTotal !== null && Number.isFinite(prevTotal) ? Math.max(0, stats.totalViews - prevTotal) : null;
    const extra: Record<string, number> = {};
    if (stats.totalViews !== null) extra.total_views = stats.totalViews;
    if (stats.videoCount !== null) extra.video_count = stats.videoCount;
    result.days = await writeChannelDays(ch.id, [{ date: yesterday, followers: stats.subscribers, views, extra }]);
    if (views === null) result.note = 'Lần đầu lấy: lượt xem theo ngày có từ lần chạy sau (tính bằng chênh lệch tổng lượt xem).';
  }

  const links = await recentPostLinks(ch.id, now);
  const ids = new Map<number, string>();
  for (const l of links) {
    const vid = youtubeVideoId(l.url ?? '');
    if (vid) ids.set(l.post_id, vid);
    else result.unmatched++;
  }
  if (ids.size) {
    const counts = await fetchVideoCounts(key, [...new Set(ids.values())]);
    for (const [postId, vid] of ids) {
      const c = counts.get(vid);
      if (!c) { result.unmatched++; continue; }
      addCounts(posts, postId, c);
      result.posts++;
    }
  }
  return result;
};

let running: Promise<SyncSummary> | null = null;
let lastSummary: SyncSummary | null = null;

export const isSyncRunning = () => running !== null;
export const lastSyncSummary = () => lastSummary;

const doSync = async (trigger: SyncSummary['trigger']): Promise<SyncSummary> => {
  const started = new Date();
  const yesterday = vnYesterday(started);
  const { y, m, d } = vnParts(started);
  const capturedAt = vnMidnight(y, m, d);

  const channels = (await prismaBase.channel.findMany({
    where: { is_active: true, external_id: { not: null }, platform: { in: ['FACEBOOK', 'YOUTUBE'] } },
    select: { id: true, name: true, platform: true, external_id: true },
    orderBy: { id: 'asc' },
  })) as SyncChannel[];

  const posts = new Map<number, PostCounts>();
  const results: ChannelSyncResult[] = [];

  for (const ch of channels) {
    try {
      const r = ch.platform === 'FACEBOOK'
        ? await syncFacebook(ch, started, yesterday, posts)
        : await syncYoutube(ch, started, yesterday, posts);
      results.push(r);
      await prismaBase.channel.update({ where: { id: ch.id }, data: { last_synced_at: new Date(), sync_error: null } });
    } catch (err) {
      const message = err instanceof SourceError ? err.message : 'Lỗi không xác định khi lấy số liệu.';
      if (!(err instanceof SourceError)) console.error(`[social-sync] Kênh ${ch.id} lỗi:`, err instanceof Error ? err.message : err);
      results.push({ channel_id: ch.id, channel_name: ch.name, platform: ch.platform, ok: false, days: 0, posts: 0, unmatched: 0, error: message });
      await prismaBase.channel.update({ where: { id: ch.id }, data: { sync_error: message } }).catch(() => {});
    }
  }

  if (posts.size) await writePostSnapshots(posts, capturedAt);
  if (results.some((r) => r.days || r.posts)) invalidateReportCache();

  const summary: SyncSummary = { started_at: started.toISOString(), finished_at: new Date().toISOString(), trigger, results };
  lastSummary = summary;
  const ok = results.filter((r) => r.ok).length;
  console.log(`[social-sync] Xong (${trigger}): ${ok}/${results.length} kênh, ${results.reduce((s, r) => s + r.days, 0)} ngày, ${posts.size} bài.`);
  return summary;
};

/** Chạy một lượt đồng bộ (hoặc nhận kết quả của lượt đang chạy). */
export const runSocialSync = (trigger: SyncSummary['trigger']): Promise<SyncSummary> => {
  if (!isSocialSyncConfigured()) {
    return Promise.reject(new SourceError('Máy chủ chưa cấu hình khoá Facebook / YouTube.', 'auth'));
  }
  if (!running) running = doSync(trigger).finally(() => { running = null; });
  return running;
};
