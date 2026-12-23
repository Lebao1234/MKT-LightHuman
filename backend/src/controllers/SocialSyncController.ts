import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { prisma } from '../config/db';
import { HttpError, badRequest, forbidden } from '../helpers/http';
import { isMediaManager } from '../helpers/permissions';
import { facebookPages, isSocialSyncConfigured, youtubeApiKey } from '../helpers/socialSync/config';
import { SourceError } from '../helpers/socialSync/http';
import { isSyncRunning, lastSyncSummary, runSocialSync } from '../helpers/socialSync/sync';
import { pageTokenStatuses, tokenDeadline } from '../helpers/socialSync/tokens';

/**
 * Tự lấy số liệu kênh — trạng thái + nút "Lấy ngay".
 * Không bao giờ trả token / khoá: chỉ trả ID trang, tên, tình trạng và hạn.
 */

const MANUAL_COOLDOWN_MS = 60_000;

export const status = async (_req: AuthRequest, res: Response) => {
  const [channels, tokens] = await Promise.all([
    prisma.channel.findMany({
      where: { external_id: { not: null } },
      select: { id: true, name: true, platform: true, external_id: true, is_active: true, last_synced_at: true, sync_error: true },
      orderBy: { name: 'asc' },
    }),
    pageTokenStatuses(),
  ]);

  const byPage = new Map(channels.filter((c) => c.platform === 'FACEBOOK').map((c) => [c.external_id, c]));
  res.json({
    configured: isSocialSyncConfigured(),
    running:    isSyncRunning(),
    last_run:   lastSyncSummary(),
    youtube:    { configured: youtubeApiKey() !== null },
    facebook_pages: tokens.map((t) => ({
      page_id:                t.page_id,
      name:                   t.name,
      token_valid:            t.valid,
      token_error:            t.error ?? null,
      expires_at:             t.expiresAt,
      data_access_expires_at: t.dataAccessExpiresAt,
      renew_before:           tokenDeadline(t),
      channel:                byPage.get(t.page_id) ? { id: byPage.get(t.page_id)!.id, name: byPage.get(t.page_id)!.name } : null,
    })),
    facebook_pages_configured: facebookPages().length,
    channels,
  });
};

export const run = async (req: AuthRequest, res: Response) => {
  if (!isMediaManager(req.user!)) throw forbidden('Chỉ quản lý mới chạy lấy số liệu được.');
  if (!isSocialSyncConfigured()) throw badRequest('Máy chủ chưa cấu hình khoá Facebook / YouTube.');

  const last = lastSyncSummary();
  if (!isSyncRunning() && last && Date.now() - Date.parse(last.finished_at) < MANUAL_COOLDOWN_MS) {
    throw new HttpError(429, 'Vừa lấy số liệu xong — vui lòng thử lại sau 1 phút.');
  }

  try {
    res.json(await runSocialSync('manual'));
  } catch (err) {
    if (err instanceof SourceError) throw badRequest(err.message);
    throw err;
  }
};
