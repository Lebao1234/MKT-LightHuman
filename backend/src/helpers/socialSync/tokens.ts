import { Prisma } from '@prisma/client';
import { prisma, prismaBase } from '../../config/db';
import { SimpleCache } from '../memoryCache';
import { DAY_MS, vnMidnight, vnParts } from '../vnTime';
import { sendRealtimeNotification } from '../../sockets/socketManager';
import { facebookPages } from './config';
import { inspectPageToken, type TokenInfo } from './facebook';
import { mapLimit } from './http';

/**
 * Theo dõi token Fanpage: hết hạn / bị thu hồi / sắp tới hạn xác nhận lại quyền
 * đọc dữ liệu (Meta bắt làm lại mỗi ~90 ngày) → báo admin TRƯỚC 14 ngày, mỗi
 * tuần tối đa một lần cho mỗi trang (chốt bằng job_runs).
 */

const WARN_BEFORE_DAYS = 14;
const cache = new SimpleCache<TokenInfo>(60 * 60_000, 50);

export interface PageTokenStatus extends TokenInfo {
  page_id: string;
}

export const pageTokenStatuses = async (refresh = false): Promise<PageTokenStatus[]> =>
  mapLimit(facebookPages(), 3, async (src) => {
    let info = refresh ? undefined : cache.get(src.pageId);
    if (!info) {
      info = await inspectPageToken(src);
      // Lỗi tạm thời (mạng…) thì giữ ngắn để lần sau kiểm lại
      cache.set(src.pageId, info, info.valid === null ? 60_000 : undefined);
    }
    return { page_id: src.pageId, ...info };
  });

/** Mốc phải làm lại token sớm nhất (hết hạn token hoặc hết hạn quyền đọc dữ liệu). */
export const tokenDeadline = (t: TokenInfo): Date | null =>
  [t.expiresAt, t.dataAccessExpiresAt].filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;

const fmt = (d: Date) => d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

export const warnExpiringTokens = async (now: Date = new Date()): Promise<number> => {
  const statuses = await pageTokenStatuses(true);
  const { y, m, d } = vnParts(now);
  const week = Math.floor(vnMidnight(y, m, d).getTime() / (7 * DAY_MS));
  let sent = 0;

  for (const s of statuses) {
    const deadline = tokenDeadline(s);
    const soon = deadline !== null && deadline.getTime() - now.getTime() < WARN_BEFORE_DAYS * DAY_MS;
    if (s.valid !== false && !soon) continue;

    try {
      await prismaBase.jobRun.create({ data: { job: 'fb-token-warn', run_key: `${s.page_id}:${week}` } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue; // tuần này đã báo
      throw err;
    }

    const page = s.name ?? `Fanpage ${s.page_id}`;
    const title = s.valid === false ? `Token Facebook của "${page}" không còn dùng được` : `Token Facebook của "${page}" sắp hết hạn`;
    const content = s.valid === false
      ? 'Hệ thống không tự lấy được số liệu Fanpage này nữa. Cần tạo lại token theo docs/tu-lay-so-lieu.md rồi cập nhật FACEBOOK_PAGE_TOKENS trên Render.'
      : `Hạn ${fmt(deadline!)}. Tạo lại token theo docs/tu-lay-so-lieu.md (khoảng 5 phút) rồi cập nhật FACEBOOK_PAGE_TOKENS trên Render.`;

    const admins = await prisma.user.findMany({ where: { role: 'admin', approved: true }, select: { id: true } });
    for (const a of admins) {
      const n = await prisma.notification.create({
        data: { user_id: a.id, type: 'system', title, content, ref_type: 'channel', ref_title: page, is_read: false },
      });
      sendRealtimeNotification(String(a.id), n);
      sent++;
    }
  }
  return sent;
};
