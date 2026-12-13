import type { KpiPeriod } from '@prisma/client';
import { badRequest } from '../http';
import { vnMidnight, vnParts } from '../vnTime';

/* ── KỲ KPI (THÁNG / TUẦN) ──────────────────────────────────────────────────
   Đổi chuỗi kỳ ('YYYY-MM' hoặc 'YYYY-MM-DD') thành các mốc thời gian.
   Hai kiểu mốc, đừng dùng lẫn:
   - start / end           : 0h giờ VN, dùng lọc cột timestamp (published_at,
                             completed_at…).
   - metricStart/metricEnd : 0h UTC, dùng lọc cột @db.Date (channel_metrics.date,
                             kpis.month) vì Prisma đọc/ghi cột Date ở 0h UTC.
   Tháng (m) luôn bắt đầu từ 0, giống Date.UTC.                              */

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM' của một mốc UTC. */
const toMonthLabel = (date: Date) => `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
/** 'YYYY-MM-DD' của một mốc UTC. */
const toDayLabel = (date: Date) => date.toISOString().slice(0, 10);

/** Ngày (y, m, d) có thật trên lịch không — chặn 2026-13, 2026-02-31… */
export const isRealDate = (y: number, m: number, d = 1): boolean => {
  const date = new Date(Date.UTC(y, m, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d;
};

/** Chuỗi 'YYYY-MM' hoặc 'YYYY-MM-DD' có phải ngày có thật không (dùng cho schema Zod). */
export const isRealPeriodString = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  return isRealDate(Number(y), Number(m) - 1, d ? Number(d) : 1);
};

export interface MonthRange {
  /** Ngày 1 của tháng, 0h UTC (giá trị lưu ở kpis.month). */
  monthDate: Date;
  /** [start, end): 0h VN ngày 1 tháng này → 0h VN ngày 1 tháng sau. */
  start: Date;
  end: Date;
  /** 'YYYY-MM' */
  label: string;
}

/** Mốc của một tháng; bỏ trống = tháng hiện tại theo giờ VN. */
export const parseMonthDate = (month?: string): MonthRange => {
  let { y, m } = vnParts();
  if (month) {
    const [yy, mm] = month.split('-').map(Number);
    if (!isRealDate(yy, mm - 1)) throw badRequest(`Tháng "${month}" không hợp lệ.`);
    y = yy;
    m = mm - 1;
  }
  const monthDate = new Date(Date.UTC(y, m, 1));
  return {
    monthDate,
    start: vnMidnight(y, m, 1),
    end: vnMidnight(y, m + 1, 1),
    label: toMonthLabel(monthDate),
  };
};

export interface PeriodRange {
  /** Ngày đầu kỳ, 0h UTC — giá trị lưu ở kpis.month. */
  periodDate: Date;
  /** Lọc timestamp theo giờ VN: [start, end). */
  start: Date;
  end: Date;
  /** Lọc cột @db.Date: [metricStart, metricEnd). */
  metricStart: Date;
  metricEnd: Date;
  /** Nhãn kỳ: 'YYYY-MM' (tháng) hoặc 'YYYY-MM-DD' của thứ Hai (tuần). */
  label: string;
  /** Nhãn của kỳ liền trước (dùng khi sao chép KPI). */
  prevPeriodStr: string;
}

const monthRange = (periodStr?: string): PeriodRange => {
  const { monthDate, start, end, label } = parseMonthDate(periodStr?.slice(0, 7));
  const y = monthDate.getUTCFullYear();
  const m = monthDate.getUTCMonth();
  return {
    periodDate: monthDate,
    start,
    end,
    metricStart: monthDate,
    metricEnd: new Date(Date.UTC(y, m + 1, 1)),
    label,
    prevPeriodStr: toMonthLabel(new Date(Date.UTC(y, m - 1, 1))),
  };
};

const weekRange = (periodStr?: string): PeriodRange => {
  let { y, m, d } = vnParts();
  if (periodStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStr)) {
      throw badRequest('KPI tuần cần ngày dạng YYYY-MM-DD (một ngày bất kỳ trong tuần).');
    }
    const [yy, mm, dd] = periodStr.split('-').map(Number);
    if (!isRealDate(yy, mm - 1, dd)) throw badRequest(`Ngày "${periodStr}" không hợp lệ.`);
    y = yy;
    m = mm - 1;
    d = dd;
  }

  // Lùi về thứ Hai của tuần chứa ngày đó (Mon=0 … Sun=6).
  const sinceMonday = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(y, m, d - sinceMonday));
  const my = monday.getUTCFullYear();
  const mm = monday.getUTCMonth();
  const md = monday.getUTCDate();

  return {
    periodDate: monday,
    start: vnMidnight(my, mm, md),
    end: vnMidnight(my, mm, md + 7),
    metricStart: monday,
    metricEnd: new Date(Date.UTC(my, mm, md + 7)),
    label: toDayLabel(monday),
    prevPeriodStr: toDayLabel(new Date(Date.UTC(my, mm, md - 7))),
  };
};

/**
 * Mốc của một kỳ KPI. Bỏ trống `periodStr` = kỳ hiện tại theo giờ VN.
 * - MONTH: nhận 'YYYY-MM' hoặc 'YYYY-MM-DD' (chỉ lấy phần tháng).
 * - WEEK : nhận 'YYYY-MM-DD' bất kỳ, quy về thứ Hai của tuần đó.
 * Chuỗi sai lịch → 400.
 */
export const parsePeriodRange = (periodType: KpiPeriod, periodStr?: string): PeriodRange =>
  periodType === 'MONTH' ? monthRange(periodStr) : weekRange(periodStr);
