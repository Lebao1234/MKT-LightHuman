/**
 * Mốc thời gian theo giờ Việt Nam (UTC+7, không có giờ mùa hè).
 *
 * Cột thời gian trong cơ sở dữ liệu lưu UTC, còn máy chủ Render chạy ở UTC.
 * Dùng `setHours(0, 0, 0, 0)` theo giờ máy chủ thì "hôm nay" bắt đầu lúc 7h
 * sáng giờ VN, và mọi việc tạo trước 7h sáng bị tính sang ngày hôm trước.
 * Mọi phép tính "hôm nay / tuần này / tháng này" phải đi qua file này.
 */

export const VN_OFFSET_MS = 7 * 3600_000;
export const DAY_MS = 86_400_000;

export const RANGES = ['7d', '30d', 'month', 'quarter', 'year', 'all'] as const;
export type Range = (typeof RANGES)[number];
export type Unit = 'day' | 'month' | 'year';

// Mốc 0h giờ VN của ngày (y, m, d), đổi về thời điểm UTC tương ứng.
// m bắt đầu từ 0 và d được phép tràn (d = 0, d = 32...) giống Date.UTC.
export const vnMidnight = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m, d) - VN_OFFSET_MS);

// Năm / tháng / ngày / thứ của một thời điểm, nhìn theo lịch VN.
export const vnParts = (now = new Date()) => {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return {
    y: vn.getUTCFullYear(),
    m: vn.getUTCMonth(),
    d: vn.getUTCDate(),
    /** 0 = Chủ nhật */
    weekday: vn.getUTCDay(),
  };
};

/** [0h hôm nay, 0h ngày mai) theo giờ VN. */
export const vnToday = (now = new Date()): { start: Date; end: Date } => {
  const { y, m, d } = vnParts(now);
  return { start: vnMidnight(y, m, d), end: vnMidnight(y, m, d + 1) };
};

/** 0h thứ Hai của tuần chứa `now`, theo giờ VN. */
export const vnWeekStart = (now = new Date()): Date => {
  const { y, m, d, weekday } = vnParts(now);
  const sinceMonday = weekday === 0 ? 6 : weekday - 1;
  return vnMidnight(y, m, d - sinceMonday);
};

export const rangeWindow = (
  range: Range,
  now = new Date()
): { start: Date | null; end: Date; unit: Unit } => {
  const { y, m, d } = vnParts(now);
  const tomorrow = vnMidnight(y, m, d + 1);

  switch (range) {
    case '7d':
      return { start: vnMidnight(y, m, d - 6), end: tomorrow, unit: 'day' };
    case '30d':
      return { start: vnMidnight(y, m, d - 29), end: tomorrow, unit: 'day' };
    case 'month':
      return { start: vnMidnight(y, m, 1), end: vnMidnight(y, m + 1, 1), unit: 'day' };
    case 'quarter': {
      const q = Math.floor(m / 3) * 3;
      return { start: vnMidnight(y, q, 1), end: vnMidnight(y, q + 3, 1), unit: 'month' };
    }
    case 'year':
      return { start: vnMidnight(y, 0, 1), end: vnMidnight(y + 1, 0, 1), unit: 'month' };
    default:
      return { start: null, end: tomorrow, unit: 'month' };
  }
};

// Danh sách khoá mốc (YYYY-MM-DD theo giờ VN) từ start tới trước end.
export const bucketKeys = (start: Date, end: Date, unit: Unit) => {
  const keys: string[] = [];
  const cur = new Date(start.getTime() + VN_OFFSET_MS);
  const stop = end.getTime() + VN_OFFSET_MS;
  while (cur.getTime() < stop && keys.length < 400) {
    keys.push(cur.toISOString().slice(0, 10));
    if (unit === 'day') cur.setUTCDate(cur.getUTCDate() + 1);
    else if (unit === 'month') cur.setUTCMonth(cur.getUTCMonth() + 1);
    else cur.setUTCFullYear(cur.getUTCFullYear() + 1);
  }
  return keys;
};
