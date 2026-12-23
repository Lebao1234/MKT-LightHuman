/**
 * Cấu hình TỰ LẤY SỐ LIỆU kênh (Facebook Page Insights + YouTube Data API).
 *
 * Khoá / token CHỈ nằm trong biến môi trường (backend/.env, Render → Environment),
 * không bao giờ lưu vào database, không trả ra API, không in ra log:
 *   FACEBOOK_PAGE_TOKENS = <id trang>:<token trang>,<id trang>:<token trang>,…
 *   YOUTUBE_API_KEY      = AIza…
 * Thiếu cả hai thì tính năng tự tắt, mọi thứ khác chạy bình thường.
 *
 * Token đi trong header Authorization / X-Goog-Api-Key, không nằm trong URL —
 * nên thông báo lỗi có kèm URL cũng không làm lộ token.
 */

export interface FacebookPageSource {
  pageId: string;
  token: string;
}

const PAGE_ID_RE = /^\d{5,25}$/;
export const YOUTUBE_CHANNEL_RE = /^UC[A-Za-z0-9_-]{22}$/;
export const FACEBOOK_PAGE_RE = PAGE_ID_RE;

// Phiên bản Graph API cố định: Meta bỏ / đổi chỉ số theo từng phiên bản, nên
// nâng phiên bản là một thay đổi có kiểm thử, không để tự trôi.
export const GRAPH_VERSION = 'v23.0';

let warned = false;

export const facebookPages = (): FacebookPageSource[] => {
  const raw = process.env.FACEBOOK_PAGE_TOKENS?.trim();
  if (!raw) return [];
  const out: FacebookPageSource[] = [];
  let invalid = 0;
  for (const part of raw.split(',')) {
    const s = part.trim();
    const i = s.indexOf(':');
    const pageId = i > 0 ? s.slice(0, i).trim() : '';
    const token = i > 0 ? s.slice(i + 1).trim() : '';
    if (PAGE_ID_RE.test(pageId) && token.length >= 20) out.push({ pageId, token });
    else if (s) invalid++;
  }
  if (invalid && !warned) {
    warned = true;
    console.warn(`[social-sync] FACEBOOK_PAGE_TOKENS có ${invalid} mục sai định dạng (cần <id trang>:<token>) — đã bỏ qua.`);
  }
  return out;
};

export const facebookTokenFor = (pageId: string): string | null =>
  facebookPages().find((p) => p.pageId === pageId)?.token ?? null;

export const youtubeApiKey = (): string | null => process.env.YOUTUBE_API_KEY?.trim() || null;

export const isSocialSyncConfigured = () => facebookPages().length > 0 || youtubeApiKey() !== null;

// Địa chỉ máy chủ nền tảng. Chỉ khi chạy test API mới được trỏ sang máy chủ giả
// (support/fake-social.ts) — production luôn gọi đúng địa chỉ thật.
const testOverride = (name: string, fallback: string) =>
  process.env.NODE_ENV === 'test' && process.env[name] ? String(process.env[name]) : fallback;

export const graphBase = () => `${testOverride('FACEBOOK_GRAPH_URL', 'https://graph.facebook.com')}/${GRAPH_VERSION}`;
export const youtubeBase = () => `${testOverride('YOUTUBE_API_URL', 'https://www.googleapis.com')}/youtube/v3`;
