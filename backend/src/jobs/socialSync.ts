import { Prisma } from '@prisma/client';
import { prismaBase } from '../config/db';
import { VN_OFFSET_MS, vnParts } from '../helpers/vnTime';
import { isSocialSyncConfigured } from '../helpers/socialSync/config';
import { runSocialSync } from '../helpers/socialSync/sync';
import { warnExpiringTokens } from '../helpers/socialSync/tokens';

const JOB = 'social-sync';
// 7h sáng giờ VN: Facebook đã có số của ngày trước (lần sau còn lấy lại 3 ngày)
const RUN_HOUR_VN = 7;

/**
 * Tự lấy số liệu Facebook / YouTube MỖI NGÀY MỘT LẦN, từ 7h sáng giờ VN.
 * Gọi từ vòng tick 60 giây của jobs/taskReminder.ts (đã giữ khoá Redis); bảng
 * job_runs chốt lượt chạy nên nhiều instance / khởi động lại cũng không chạy trùng.
 * Lượt đồng bộ chạy NỀN (không chờ) để không giữ vòng tick quá 60 giây.
 */
export const runSocialSyncTick = async (now: Date = new Date()): Promise<boolean> => {
  if (!isSocialSyncConfigured()) return false;
  const hour = new Date(now.getTime() + VN_OFFSET_MS).getUTCHours();
  if (hour < RUN_HOUR_VN) return false;

  const { y, m, d } = vnParts(now);
  const runKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  try {
    await prismaBase.jobRun.create({ data: { job: JOB, run_key: runKey } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false; // hôm nay đã chạy
    throw err;
  }

  void (async () => {
    await runSocialSync('job').catch((err) => console.error('[social-sync] Lượt tự lấy số liệu lỗi:', err instanceof Error ? err.message : err));
    await warnExpiringTokens(now).catch((err) => console.error('[social-sync] Lỗi kiểm tra token Facebook:', err instanceof Error ? err.message : err));
  })();
  return true;
};
