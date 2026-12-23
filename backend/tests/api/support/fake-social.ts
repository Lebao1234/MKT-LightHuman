/* ==========================================================================
   MÁY CHỦ GIẢ FACEBOOK GRAPH + YOUTUBE DATA API (chỉ dùng khi chạy test API)
   --------------------------------------------------------------------------
   Backend test được trỏ vào đây qua FACEBOOK_GRAPH_URL / YOUTUBE_API_URL (chỉ có
   hiệu lực khi NODE_ENV=test) → test không bao giờ gọi Facebook / Google thật.
   Số trả về cố định để test so được kết quả.
   ========================================================================== */
import http from 'http';

export const FAKE_SOCIAL_PORT = Number(process.env.TEST_FAKE_SOCIAL_PORT ?? 55991);
export const FAKE_PAGE_ID = '111111111111';
export const FAKE_PAGE_TOKEN = 'gia-lap-token-fanpage-chi-de-test';
export const FAKE_YT_KEY = 'gia-lap-khoa-youtube-chi-de-test';
export const FAKE_YT_CHANNEL = 'UCabcdefghijklmnopqrstuv';
export const FAKE_YT_TOTAL_VIEWS = 1000;

const DAY = 86_400_000;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

// Chỉ số "đã bị Meta bỏ" — gọi gộp có nó thì Graph báo lỗi #100 như thật
const DEPRECATED = 'page_views_total';
const PAGE_VALUES: Record<string, (i: number) => number> = {
  page_follows: (i) => 1000 + i,
  page_daily_follows_unique: () => 1,
  page_media_view: () => 100,
  page_post_engagements: () => 10,
  page_video_views: () => 5,
};

const send = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const graphErr = (res: http.ServerResponse, status: number, code: number, message: string) =>
  send(res, status, { error: { code, message, type: 'OAuthException' } });

const graph = (url: URL, req: http.IncomingMessage, res: http.ServerResponse) => {
  if (req.headers.authorization !== `Bearer ${FAKE_PAGE_TOKEN}`) return graphErr(res, 400, 190, 'Invalid OAuth access token.');
  const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
  const q = url.searchParams;

  if (path === 'debug_token') {
    return send(res, 200, { data: { is_valid: true, type: 'PAGE', expires_at: 0, data_access_expires_at: Math.floor((Date.now() + 10 * DAY) / 1000) } });
  }
  if (path === FAKE_PAGE_ID) return send(res, 200, { id: FAKE_PAGE_ID, name: 'Trang Test' });

  if (path === `${FAKE_PAGE_ID}/insights`) {
    const metrics = (q.get('metric') ?? '').split(',');
    if (metrics.includes(DEPRECATED)) return graphErr(res, 400, 100, '(#100) The value must be a valid insights metric');
    const since = Date.parse(`${q.get('since')}T00:00:00Z`);
    const until = Date.parse(`${q.get('until')}T00:00:00Z`);
    return send(res, 200, {
      data: metrics.filter((m) => PAGE_VALUES[m]).map((name) => ({
        name,
        period: 'day',
        values: Array.from({ length: Math.round((until - since) / DAY) }, (_, i) => ({
          value: PAGE_VALUES[name](i),
          // Giá trị ngày D có end_time = D+1 lúc 08:00 UTC (0h giờ Thái Bình Dương)
          end_time: `${ymd(since + (i + 1) * DAY)}T08:00:00+0000`,
        })),
      })),
    });
  }

  if (path === `${FAKE_PAGE_ID}/posts`) {
    return send(res, 200, {
      data: [
        { id: `${FAKE_PAGE_ID}_5550001111`, permalink_url: `https://www.facebook.com/${FAKE_PAGE_ID}/posts/5550001111` },
        { id: `${FAKE_PAGE_ID}_5550002222`, permalink_url: 'https://www.facebook.com/reel/7770002222' },
      ],
      paging: { cursors: { before: 'a', after: 'b' } },
    });
  }

  const post = path.match(/^(\d+_\d+)\/insights$/);
  if (post) {
    if (![`${FAKE_PAGE_ID}_5550001111`, `${FAKE_PAGE_ID}_5550002222`].includes(post[1])) {
      return graphErr(res, 400, 100, `Unsupported get request. Object with ID '${post[1]}' does not exist`);
    }
    return send(res, 200, {
      data: [
        { name: 'post_media_view', values: [{ value: 50 }] },
        { name: 'post_clicks', values: [{ value: 3 }] },
        { name: 'post_reactions_by_type_total', values: [{ value: { like: 4, love: 1 } }] },
        { name: 'post_activity_by_action_type', values: [{ value: { comment: 2, share: 1, like: 5 } }] },
      ],
    });
  }
  return graphErr(res, 400, 100, 'Unsupported get request.');
};

const youtube = (url: URL, req: http.IncomingMessage, res: http.ServerResponse) => {
  if (req.headers['x-goog-api-key'] !== FAKE_YT_KEY) {
    return send(res, 400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }] } });
  }
  const ids = (url.searchParams.get('id') ?? '').split(',').filter(Boolean);
  if (url.pathname.endsWith('/channels')) {
    return send(res, 200, {
      items: ids.filter((id) => id === FAKE_YT_CHANNEL).map((id) => ({
        id, snippet: { title: 'Kênh Test' },
        statistics: { subscriberCount: '321', viewCount: String(FAKE_YT_TOTAL_VIEWS), videoCount: '12', hiddenSubscriberCount: false },
      })),
    });
  }
  if (url.pathname.endsWith('/videos')) {
    return send(res, 200, {
      items: ids.filter((id) => id === 'abcdefghijk').map((id) => ({ id, statistics: { viewCount: '77', likeCount: '6', commentCount: '1' } })),
    });
  }
  return send(res, 404, { error: { code: 404, message: 'Not found' } });
};

export const startFakeSocial = () =>
  new Promise<http.Server>((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${FAKE_SOCIAL_PORT}`);
      if (url.pathname.startsWith('/youtube/v3/')) return youtube(url, req, res);
      return graph(url, req, res);
    });
    server.listen(FAKE_SOCIAL_PORT, '127.0.0.1', () => resolve(server));
  });
