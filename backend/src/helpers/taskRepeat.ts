import type { TaskRepeat } from '@prisma/client';
import { DAY_MS, VN_OFFSET_MS, vnToday } from './vnTime';

/* ==========================================================================
   VIỆC LẶP LẠI — tính mốc của lần kế tiếp
   --------------------------------------------------------------------------
   Lịch tính theo giờ Việt Nam (UTC+7, không có giờ mùa hè): dịch mốc sang
   "giờ VN dạng UTC", cộng ngày / tháng bằng các hàm getUTC*, rồi dịch về.
   Cả start_at, end_at, due_at của một việc được dời CÙNG một khoảng (theo
   mốc chính = start_at, không có thì due_at) để giữ nguyên độ dài khung giờ.
   ========================================================================== */

const toVn = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS);
const fromVn = (d: Date) => new Date(d.getTime() - VN_OFFSET_MS);

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Mốc kế tiếp của `date` theo chu kỳ (giữ nguyên giờ phút). */
export const stepOnce = (rule: TaskRepeat, date: Date): Date => {
  const v = toVn(date);
  switch (rule) {
    case 'DAILY':
      return new Date(date.getTime() + DAY_MS);
    case 'WEEKLY':
      return new Date(date.getTime() + 7 * DAY_MS);
    case 'WEEKDAYS': {
      // Thứ Sáu → thứ Hai; thứ Bảy → thứ Hai; còn lại +1 ngày
      const dow = v.getUTCDay(); // 0 = Chủ nhật
      const add = dow === 5 ? 3 : dow === 6 ? 2 : 1;
      return new Date(date.getTime() + add * DAY_MS);
    }
    case 'MONTHLY': {
      // Ngày 31 sang tháng 30 ngày thì về ngày cuối tháng (không tràn sang tháng sau)
      const y = v.getUTCFullYear();
      const m = v.getUTCMonth() + 1;
      const ny = y + Math.floor(m / 12);
      const nm = m % 12;
      const day = Math.min(v.getUTCDate(), daysInMonth(ny, nm));
      const next = new Date(Date.UTC(ny, nm, day, v.getUTCHours(), v.getUTCMinutes(), v.getUTCSeconds(), v.getUTCMilliseconds()));
      return fromVn(next);
    }
  }
};

export interface RepeatSource {
  repeat_rule: TaskRepeat | null;
  repeat_until: Date | null;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
}

export interface NextDates {
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
}

/** Giới hạn vòng đuổi kịp: việc DAILY bị bỏ quên lâu nhất ~3 năm vẫn tính được. */
const MAX_STEPS = 1200;

/**
 * Mốc của lần kế tiếp, hoặc null nếu không còn lặp (không có chu kỳ, không có
 * ngày nào để dời, hoặc đã quá repeat_until).
 *
 * Xong trễ thì nhảy tới lần gần nhất chưa qua (mốc chính ≥ đầu ngày hôm nay,
 * giờ VN), để không sinh ra một việc đã quá hạn ngay khi vừa tạo.
 */
export const nextOccurrence = (task: RepeatSource, now: Date = new Date()): NextDates | null => {
  const rule = task.repeat_rule;
  const anchor = task.start_at ?? task.due_at;
  if (!rule || !anchor) return null;

  const todayStart = vnToday(now).start.getTime();
  let next = stepOnce(rule, anchor);
  for (let i = 0; next.getTime() < todayStart && i < MAX_STEPS; i++) next = stepOnce(rule, next);

  if (task.repeat_until && next.getTime() > endOfVnDay(task.repeat_until).getTime()) return null;

  const shift = next.getTime() - anchor.getTime();
  const move = (d: Date | null) => (d ? new Date(d.getTime() + shift) : null);
  return { start_at: move(task.start_at), end_at: move(task.end_at), due_at: move(task.due_at) };
};

/** repeat_until là "đến hết ngày đó" theo giờ VN. */
const endOfVnDay = (d: Date) => {
  const v = toVn(d);
  return fromVn(new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), 23, 59, 59, 999)));
};
