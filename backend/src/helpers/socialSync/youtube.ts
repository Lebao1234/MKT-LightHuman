import { youtubeBase } from './config';
import { fetchJson, redact, SourceError } from './http';
import type { PostCounts } from './facebook';

/**
 * YouTube Data API v3 — chỉ đọc số CÔNG KHAI bằng khoá API (không cần đăng
 * nhập kênh). Mỗi lần gọi `channels` / `videos` tốn 1 đơn vị trong hạn mức
 * 10.000 đơn vị/ngày miễn phí — một lượt đồng bộ chỉ dùng vài đơn vị.
 *
 * API chỉ trả TỔNG hiện tại (tổng lượt xem từ trước tới nay, số người đăng ký),
 * không có số theo ngày → lượt xem của ngày = chênh lệch giữa hai lần chụp.
 * Số người đăng ký trên 1.000 bị YouTube làm tròn 3 chữ số có nghĩa.
 */

interface YtError { error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> } }

const ytGet = async <T>(path: string, key: string, params: Record<string, string>): Promise<T> => {
  const url = new URL(`${youtubeBase()}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const { status, body } = await fetchJson(url, { 'X-Goog-Api-Key': key });
  const err = (body as YtError | null)?.error;
  if (status >= 400 || !body || err) {
    const reason = err?.errors?.[0]?.reason ?? '';
    if (/quota|rateLimit/i.test(reason)) throw new SourceError('Đã dùng hết hạn mức YouTube API hôm nay — lần chạy sau sẽ thử lại.', 'quota');
    if (status === 400 && /keyInvalid|badRequest/i.test(reason) && /key/i.test(err?.message ?? '')) {
      throw new SourceError('Khoá YouTube API không hợp lệ — kiểm tra lại YOUTUBE_API_KEY.', 'auth');
    }
    if (status === 403) {
      throw new SourceError(`Khoá YouTube API bị từ chối (${reason || 'forbidden'}) — kiểm tra đã bật "YouTube Data API v3" và giới hạn của khoá.`, 'auth');
    }
    throw new SourceError(`YouTube báo lỗi: ${redact(err?.message ?? `HTTP ${status}`)}`, 'other');
  }
  return body as T;
};

const toNum = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

export interface ChannelStats {
  title: string | null;
  subscribers: number | null;
  totalViews: number | null;
  videoCount: number | null;
}

export const fetchChannelStats = async (key: string, channelId: string): Promise<ChannelStats> => {
  const res = await ytGet<{ items?: Array<{ snippet?: { title?: string }; statistics?: Record<string, unknown> }> }>(
    'channels', key, { part: 'snippet,statistics', id: channelId },
  );
  const item = res.items?.[0];
  if (!item) throw new SourceError('Không tìm thấy kênh YouTube với mã này — kiểm tra lại "ID trên nền tảng".', 'not_found');
  const st = item.statistics ?? {};
  return {
    title:       item.snippet?.title ?? null,
    // Kênh ẩn số người đăng ký thì API không trả trường này
    subscribers: st.hiddenSubscriberCount === true ? null : toNum(st.subscriberCount),
    totalViews:  toNum(st.viewCount),
    videoCount:  toNum(st.videoCount),
  };
};

/** Số liệu hiện tại của nhiều video (mỗi lần gọi tối đa 50 video). */
export const fetchVideoCounts = async (key: string, ids: string[]): Promise<Map<string, PostCounts>> => {
  const out = new Map<string, PostCounts>();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const res = await ytGet<{ items?: Array<{ id: string; statistics?: Record<string, unknown> }> }>(
      'videos', key, { part: 'statistics', id: batch.join(',') },
    );
    for (const v of res.items ?? []) {
      const st = v.statistics ?? {};
      out.set(v.id, { views: toNum(st.viewCount), likes: toNum(st.likeCount), comments: toNum(st.commentCount), shares: null, clicks: null });
    }
  }
  return out;
};

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** ID video từ link YouTube: watch?v=, youtu.be/, /shorts/, /live/, /embed/. null nếu không nhận ra. */
export const youtubeVideoId = (raw: string): string | null => {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const [, first, second] = u.pathname.split('/');
    if (first === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'live', 'embed', 'v'].includes(first ?? '')) id = second ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
};
