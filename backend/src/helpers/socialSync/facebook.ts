import { DAY_MS } from '../vnTime';
import { graphBase, type FacebookPageSource } from './config';
import { fetchJson, redact, SourceError } from './http';

/**
 * Facebook Page Insights (Graph API). Cần token TRANG có quyền
 * pages_show_list + pages_read_engagement + read_insights.
 *
 * Từ 2025–2026 Meta đã bỏ nhóm "impressions / reach" của Page và thay bằng
 * "media view" — các tên chỉ số dưới đây là bộ còn dùng được (đã gọi thử thật).
 * Meta đổi tiếp thì chỉ cần sửa hai bảng PAGE_METRICS / POST_METRICS.
 */

/** Chỉ số theo ngày của Trang → cột trong channel_metrics */
export const PAGE_METRICS = {
  page_follows:              'followers',      // tổng người theo dõi (chốt cuối ngày)
  page_daily_follows_unique: 'new_followers',  // người theo dõi mới trong ngày
  page_media_view:           'views',          // lượt xem nội dung
  page_post_engagements:     'engagement',     // lượt tương tác với bài
  page_video_views:          'views_3s',       // lượt xem video ≥ 3 giây
  page_views_total:          'page_views',     // lượt xem trang
} as const;

export type PageField = (typeof PAGE_METRICS)[keyof typeof PAGE_METRICS];
export type PageDay = Partial<Record<PageField, number>>;

export interface PostCounts {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  clicks: number | null;
}

interface GraphError { code?: number; error_subcode?: number; message?: string }

const graphError = (status: number, e: GraphError | undefined): SourceError => {
  const code = e?.code;
  const msg = redact(e?.message ?? `HTTP ${status}`);
  if (code === 190 || code === 102) {
    return new SourceError('Token Facebook của trang đã hết hạn hoặc bị thu hồi — cần tạo lại token (xem docs/tu-lay-so-lieu.md).', 'auth');
  }
  if (code === 10 || code === 200 || (code !== undefined && code >= 200 && code < 300)) {
    return new SourceError('Token Facebook thiếu quyền (cần pages_read_engagement và read_insights) hoặc tài khoản tạo token không còn là quản trị viên trang.', 'auth');
  }
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80001) {
    return new SourceError('Facebook đang giới hạn số lần gọi — lần chạy sau sẽ thử lại.', 'quota');
  }
  if (code === 100 && /valid insights metric/i.test(msg)) return new SourceError(`Facebook không còn hỗ trợ chỉ số này: ${msg}`, 'invalid_metric');
  if (code === 100 && /does not exist|Unsupported get request/i.test(msg)) return new SourceError('Không tìm thấy đối tượng trên Facebook.', 'not_found');
  return new SourceError(`Facebook báo lỗi: ${msg}`, 'other');
};

const graphGet = async <T>(path: string, token: string, params: Record<string, string> = {}): Promise<T> => {
  const url = new URL(`${graphBase()}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const { status, body } = await fetchJson(url, { Authorization: `Bearer ${token}` });
  const b = body as { error?: GraphError } | null;
  if (status >= 400 || !b || b.error) throw graphError(status, b?.error);
  return b as T;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));

interface InsightsResponse {
  data: Array<{ name: string; values?: Array<{ value?: unknown; end_time?: string }> }>;
}

/**
 * Số liệu theo ngày của Trang trong [from, to] (YYYY-MM-DD).
 *
 * Giá trị ngày D trả về với end_time = đầu ngày D+1 theo giờ Thái Bình Dương
 * (múi giờ Meta dùng cho Insights), nên ngày của một giá trị = end_time − 1 ngày.
 * Một chỉ số bị Meta bỏ làm hỏng cả câu gọi gộp → khi đó gọi lẻ từng chỉ số và
 * bỏ qua chỉ số hỏng, để các số còn lại vẫn về được.
 */
export const fetchPageDaily = async (src: FacebookPageSource, from: string, to: string): Promise<Map<string, PageDay>> => {
  const params = { period: 'day', since: from, until: addDays(to, 2) };
  const names = Object.keys(PAGE_METRICS) as Array<keyof typeof PAGE_METRICS>;

  let responses: InsightsResponse[];
  try {
    responses = [await graphGet<InsightsResponse>(`${src.pageId}/insights`, src.token, { ...params, metric: names.join(',') })];
  } catch (err) {
    if (!(err instanceof SourceError) || err.kind !== 'invalid_metric') throw err;
    responses = [];
    for (const metric of names) {
      try {
        responses.push(await graphGet<InsightsResponse>(`${src.pageId}/insights`, src.token, { ...params, metric }));
      } catch (inner) {
        if (inner instanceof SourceError && inner.kind === 'invalid_metric') {
          console.warn(`[social-sync] Facebook bỏ chỉ số ${metric} — bỏ qua chỉ số này.`);
          continue;
        }
        throw inner;
      }
    }
  }

  const days = new Map<string, PageDay>();
  for (const res of responses) {
    for (const series of res.data ?? []) {
      const field = PAGE_METRICS[series.name as keyof typeof PAGE_METRICS];
      if (!field) continue;
      for (const v of series.values ?? []) {
        if (typeof v.value !== 'number' || !v.end_time) continue;
        const end = Date.parse(v.end_time);
        if (Number.isNaN(end)) continue;
        const day = ymd(new Date(end - DAY_MS));
        if (day < from || day > to) continue;
        days.set(day, { ...days.get(day), [field]: Math.max(0, Math.round(v.value)) });
      }
    }
  }
  return days;
};

interface PostsResponse {
  data: Array<{ id: string; permalink_url?: string }>;
  paging?: { cursors?: { after?: string }; next?: string };
}

/** Bài trên Trang từ `since` tới nay (tối đa 500 bài): id Graph + link gốc. */
export const fetchPagePosts = async (src: FacebookPageSource, since: Date): Promise<Array<{ id: string; permalink: string }>> => {
  const out: Array<{ id: string; permalink: string }> = [];
  let after: string | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await graphGet<PostsResponse>(`${src.pageId}/posts`, src.token, {
      fields: 'id,permalink_url',
      since: String(Math.floor(since.getTime() / 1000)),
      limit: '100',
      ...(after ? { after } : {}),
    });
    for (const p of res.data ?? []) out.push({ id: p.id, permalink: p.permalink_url ?? '' });
    after = res.paging?.cursors?.after;
    if (!res.paging?.next || !after) break;
  }
  return out;
};

/** Các dãy số đủ dài trong link (ID bài, ID video…) — để khớp link LightHuman với bài trên Graph. */
export const numericTokens = (url: string, exclude?: string) =>
  (url.match(/\d{8,}/g) ?? []).filter((t) => t !== exclude);

const POST_METRICS = ['post_media_view', 'post_clicks', 'post_reactions_by_type_total', 'post_activity_by_action_type'];

const sumValues = (v: unknown) =>
  v && typeof v === 'object' ? Object.values(v as Record<string, unknown>).reduce<number>((s, x) => s + (typeof x === 'number' ? x : 0), 0) : null;

/** Số liệu hiện tại của một bài (id Graph dạng <id trang>_<id bài>). */
export const fetchPostCounts = async (src: FacebookPageSource, postId: string): Promise<PostCounts> => {
  const res = await graphGet<InsightsResponse>(`${postId}/insights`, src.token, { metric: POST_METRICS.join(',') });
  const value = (name: string) => res.data?.find((d) => d.name === name)?.values?.[0]?.value;
  const num = (v: unknown) => (typeof v === 'number' ? Math.max(0, Math.round(v)) : null);
  const activity = value('post_activity_by_action_type') as Record<string, unknown> | undefined;
  return {
    views:    num(value('post_media_view')),
    clicks:   num(value('post_clicks')),
    likes:    sumValues(value('post_reactions_by_type_total')),
    comments: num(activity?.comment) ?? (activity ? 0 : null),
    shares:   num(activity?.share) ?? (activity ? 0 : null),
  };
};

export interface TokenInfo {
  name: string | null;
  /** null = không kiểm tra được lúc này (mất mạng, Facebook quá tải…) */
  valid: boolean | null;
  /** null = không bao giờ hết hạn */
  expiresAt: Date | null;
  /** Meta bắt xác nhận lại quyền đọc dữ liệu định kỳ (~90 ngày) */
  dataAccessExpiresAt: Date | null;
  error?: string;
}

/** Tình trạng token của một Trang (hợp lệ? còn bao lâu?). Không ném lỗi. */
export const inspectPageToken = async (src: FacebookPageSource): Promise<TokenInfo> => {
  try {
    const dbg = await graphGet<{ data?: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number } }>(
      'debug_token', src.token, { input_token: src.token },
    );
    const d = dbg.data ?? {};
    const toDate = (s?: number) => (s ? new Date(s * 1000) : null);
    let name: string | null = null;
    if (d.is_valid) {
      name = (await graphGet<{ name?: string }>(src.pageId, src.token, { fields: 'name' }).catch(() => ({ name: undefined }))).name ?? null;
    }
    return { name, valid: Boolean(d.is_valid), expiresAt: toDate(d.expires_at), dataAccessExpiresAt: toDate(d.data_access_expires_at) };
  } catch (err) {
    const message = err instanceof SourceError ? err.message : 'Không kiểm tra được token.';
    const valid = err instanceof SourceError && err.kind === 'auth' ? false : null;
    return { name: null, valid, expiresAt: null, dataAccessExpiresAt: null, error: message };
  }
};
