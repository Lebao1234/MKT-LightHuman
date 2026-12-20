import type { Prisma, TaskStatus } from '@prisma/client';
import { vnParts, vnMidnight } from './vnTime';

export const OPEN_TASK_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW'];

/**
 * Việc trễ hạn tại thời điểm `at` (dùng chung cho danh sách, báo cáo QR team,
 * lịch tuần và email quá hạn): có hạn chót thì so với hạn chót; không có hạn
 * chót thì đã qua giờ bắt đầu và giờ kết thúc (nếu có). Việc đã bắt đầu nhưng
 * chưa tới hạn KHÔNG tính là trễ.
 */
export const overdueAt = (at: Date): Prisma.TaskWhereInput => ({
  OR: [
    { due_at: { lt: at } },
    { due_at: null, start_at: { lt: at }, OR: [{ end_at: null }, { end_at: { lt: at } }] },
  ],
});

/**
 * Mốc hạn thật của một việc, cùng quy tắc với `overdueAt`. Việc "cả ngày" thì
 * hạn là hết ngày đó (giờ VN), để không báo trễ ngay từ 0h sáng.
 */
export const taskDeadline = (t: {
  due_at: Date | null;
  end_at: Date | null;
  start_at: Date | null;
  all_day: boolean;
}): Date | null => {
  const d = t.due_at ?? t.end_at ?? t.start_at;
  if (!d) return null;
  if (!t.all_day) return d;
  const { y, m, d: day } = vnParts(d);
  return vnMidnight(y, m, day + 1);
};
