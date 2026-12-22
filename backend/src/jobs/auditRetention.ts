import { Prisma } from '@prisma/client';
import { prismaBase } from '../config/db';
import { AUDIT_RETENTION_DAYS } from '../helpers/audit';
import { DAY_MS, vnParts } from '../helpers/vnTime';

const JOB = 'audit-retention';

/**
 * Xoá nhật ký hoạt động cũ hơn AUDIT_RETENTION_DAYS. Chạy tối đa MỘT lần mỗi
 * ngày (giờ VN) — bảng job_runs chốt lượt chạy nên nhiều instance hay khởi
 * động lại cũng không chạy trùng. Trả về số dòng đã xoá.
 */
export const runAuditRetentionTick = async (now: Date = new Date()): Promise<number> => {
  const { y, m, d } = vnParts(now);
  const runKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  try {
    await prismaBase.jobRun.create({ data: { job: JOB, run_key: runKey } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 0; // hôm nay đã dọn
    throw err;
  }

  const cutoff = new Date(now.getTime() - AUDIT_RETENTION_DAYS * DAY_MS);
  const { count } = await prismaBase.auditLog.deleteMany({ where: { created_at: { lt: cutoff } } });
  if (count > 0) console.log(`[audit] Đã xoá ${count} dòng nhật ký cũ hơn ${AUDIT_RETENTION_DAYS} ngày`);
  return count;
};
