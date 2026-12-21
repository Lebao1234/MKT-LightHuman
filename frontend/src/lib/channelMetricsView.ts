import type { ChannelMetric, Platform } from '../types/media';
import type { MetricField } from './weeklyMetricsSheet';
import { formatNumber } from '../utils/formatters';

/* ==========================================================================
   SỐ LIỆU KÊNH THEO THÁNG — CHỈ SỐ RIÊNG TỪNG NỀN TẢNG
   --------------------------------------------------------------------------
   Mỗi nền tảng một bộ chỉ số, đúng như các khối A–D của sheet "Số liệu tuần":
   Facebook tách lượt xem theo nguồn, LinkedIn có Impressions / Page views,
   YouTube có thời gian xem... Số lưu theo ngày được gom về 4 tuần của tháng
   (1–7, 8–14, 15–21, 22–cuối tháng) — cùng cách chia của sheet và file CSV.
   ========================================================================== */

export type MetricFormat = 'number' | 'duration';

export interface MetricRowDef {
  label: string;
  /** Cột thật của bảng, hoặc khoá trong `extra` */
  source: { field: MetricField | 'reach' } | { extra: string };
  /** sum: cộng các ngày; last: số chốt cuối kỳ (người theo dõi) */
  agg: 'sum' | 'last';
  format?: MetricFormat;
  /** Dòng con thụt vào, như "Từ nguồn tự nhiên" dưới "Lượt xem" */
  sub?: boolean;
}

const sum = (label: string, field: MetricField | 'reach', format?: MetricFormat): MetricRowDef => ({ label, source: { field }, agg: 'sum', format });
const last = (label: string, field: MetricField): MetricRowDef => ({ label, source: { field }, agg: 'last' });
const subField = (label: string, field: MetricField): MetricRowDef => ({ label, source: { field }, agg: 'sum', sub: true });
const subExtra = (label: string, extra: string, format?: MetricFormat): MetricRowDef => ({ label, source: { extra }, agg: 'sum', format, sub: true });

const FACEBOOK: MetricRowDef[] = [
  sum('Lượt xem', 'views'),
  subField('Từ nguồn tự nhiên', 'views_organic'),
  subField('Từ quảng cáo', 'views_paid'),
  subField('Người xem', 'viewers'),
  sum('Lượt xem tối thiểu 3 giây', 'views_3s'),
  subExtra('Từ người theo dõi', 'views_3s_followers'),
  subExtra('Từ người chưa theo dõi', 'views_3s_non_followers'),
  subExtra('Từ nguồn tự nhiên', 'views_3s_organic'),
  subExtra('Từ quảng cáo', 'views_3s_paid'),
  sum('Lượt tương tác với nội dung', 'engagement'),
  subExtra('Từ người theo dõi', 'engagement_followers'),
  subExtra('Từ người chưa theo dõi', 'engagement_non_followers'),
  sum('Thời gian xem', 'watch_time_seconds', 'duration'),
  subExtra('Từ người theo dõi', 'watch_time_followers_seconds', 'duration'),
  subExtra('Từ người chưa theo dõi', 'watch_time_non_followers_seconds', 'duration'),
  sum('Tiếp cận', 'reach'),
  sum('Người theo dõi mới', 'new_followers'),
  last('Người theo dõi', 'followers'),
];

const LINKEDIN: MetricRowDef[] = [
  sum('Impressions', 'impressions'),
  sum('Reactions', 'likes'),
  sum('Comments', 'comments'),
  sum('Reposts', 'shares'),
  sum('Tương tác (Reactions + Comments + Reposts)', 'engagement'),
  sum('Page views', 'page_views'),
  sum('Unique visitors', 'unique_visitors'),
  sum('Custom button clicks', 'clicks'),
  sum('Page searches', 'searches'),
  last('Total followers', 'followers'),
  { label: 'New followers (30 ngày gần nhất)', source: { extra: 'new_followers_30d' }, agg: 'last' },
];

const YOUTUBE: MetricRowDef[] = [
  sum('Số lượt xem', 'views'),
  sum('Lượt xem có tương tác', 'engagement'),
  sum('Thời gian xem', 'watch_time_seconds', 'duration'),
  sum('Lượt thích', 'likes'),
  sum('Bình luận', 'comments'),
  sum('Chia sẻ', 'shares'),
  sum('Người đăng ký mới', 'new_followers'),
  last('Người đăng ký', 'followers'),
];

// TikTok, Instagram, Zalo... chưa có khối riêng trên sheet: bộ chỉ số chung
const GENERIC: MetricRowDef[] = [
  sum('Lượt xem', 'views'),
  sum('Tiếp cận', 'reach'),
  sum('Tương tác', 'engagement'),
  sum('Lượt thích', 'likes'),
  sum('Bình luận', 'comments'),
  sum('Chia sẻ', 'shares'),
  sum('Thời gian xem', 'watch_time_seconds', 'duration'),
  sum('Người theo dõi mới', 'new_followers'),
  last('Người theo dõi', 'followers'),
];

export const metricRowsFor = (platform: Platform): MetricRowDef[] =>
  platform === 'FACEBOOK' ? FACEBOOK : platform === 'LINKEDIN' ? LINKEDIN : platform === 'YOUTUBE' ? YOUTUBE : GENERIC;

/** Các ô nhập tay theo nền tảng — chỉ những chỉ số có cột thật (không gồm dòng con trong extra). */
export const manualFieldsFor = (platform: Platform) =>
  metricRowsFor(platform).flatMap((r) => ('field' in r.source ? [{ field: r.source.field, label: r.label, format: r.format ?? 'number' }] : []));

// ─── THÁNG & TUẦN ─────────────────────────────────────────────────────────────

export interface MonthRef {
  year: number;
  month: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export const lastDay = ({ year, month }: MonthRef) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const shiftMonth = ({ year, month }: MonthRef, delta: number): MonthRef => {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
};
export const monthStart = (m: MonthRef) => `${m.year}-${pad(m.month)}-01`;
export const monthEnd = (m: MonthRef) => `${m.year}-${pad(m.month)}-${pad(lastDay(m))}`;
const monthKey = (ymd: string) => ymd.slice(0, 7);

export const WEEKS = [1, 2, 3, 4] as const;

/** Ngày 1–7 → tuần 1, …, 22–cuối tháng → tuần 4 */
export const weekOfDay = (day: number) => Math.min(Math.ceil(day / 7), 4);

export const weekRangeLabel = (m: MonthRef, week: number) => {
  const from = (week - 1) * 7 + 1;
  const to = week === 4 ? lastDay(m) : week * 7;
  return `${pad(from)}–${pad(to)}/${pad(m.month)}`;
};

// ─── GOM SỐ ───────────────────────────────────────────────────────────────────

const valueOf = (row: ChannelMetric, def: MetricRowDef): number | null => {
  if ('field' in def.source) {
    const v = row[def.source.field];
    return typeof v === 'number' ? v : null;
  }
  const v = row.extra?.[def.source.extra];
  return typeof v === 'number' ? v : null;
};

/** Gom các dòng (đã sắp theo ngày tăng dần) theo một chỉ số. null = không có số nào. */
const aggregate = (rows: ChannelMetric[], def: MetricRowDef): number | null => {
  let result: number | null = null;
  for (const r of rows) {
    const v = valueOf(r, def);
    if (v === null) continue;
    result = def.agg === 'last' ? v : (result ?? 0) + v;
  }
  return result;
};

export interface MetricLine {
  def: MetricRowDef;
  weeks: Array<number | null>;
  total: number | null;
  prevTotal: number | null;
}

/** Bảng số của một kênh trong tháng: mỗi chỉ số một dòng, bỏ chỉ số không có số nào ở cả hai tháng. */
export const buildChannelTable = (platform: Platform, rows: ChannelMetric[], m: MonthRef): MetricLine[] => {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const cur = sorted.filter((r) => monthKey(r.date) === monthKey(monthStart(m)));
  const prev = sorted.filter((r) => monthKey(r.date) === monthKey(monthStart(shiftMonth(m, -1))));
  const byWeek = WEEKS.map((w) => cur.filter((r) => weekOfDay(Number(r.date.slice(8, 10))) === w));

  return metricRowsFor(platform)
    .map((def) => ({
      def,
      weeks: byWeek.map((wr) => aggregate(wr, def)),
      total: aggregate(cur, def),
      prevTotal: aggregate(prev, def),
    }))
    .filter((line) => line.total !== null || line.prevTotal !== null);
};

export const fmtDuration = (seconds: number) => {
  if (!seconds) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
};

export const fmtMetric = (v: number | null, format: MetricFormat = 'number') =>
  v === null ? '—' : format === 'duration' ? fmtDuration(v) : formatNumber(v);

/** % thay đổi; null khi không so được (kỳ trước trống hoặc bằng 0). */
export const percentChange = (now: number | null, before: number | null): number | null =>
  now === null || before === null || before === 0 ? null : Math.round(((now - before) / before) * 1000) / 10;

// ─── TỔNG HỢP TẤT CẢ KÊNH (mục E của sheet) ───────────────────────────────────

export interface OverallLine {
  key: 'views' | 'engagement' | 'new_followers';
  label: string;
  weeks: number[];
  total: number;
  prevTotal: number | null;
}

const OVERALL: Array<Pick<OverallLine, 'key' | 'label'>> = [
  { key: 'views', label: 'Tổng lượt xem' },
  { key: 'engagement', label: 'Tổng tương tác' },
  { key: 'new_followers', label: 'Người theo dõi mới' },
];

export const buildOverall = (rows: ChannelMetric[], m: MonthRef): OverallLine[] => {
  const curKey = monthKey(monthStart(m));
  const prevKey = monthKey(monthStart(shiftMonth(m, -1)));
  const cur = rows.filter((r) => monthKey(r.date) === curKey);
  const prev = rows.filter((r) => monthKey(r.date) === prevKey);
  const add = (list: ChannelMetric[], key: OverallLine['key']) => list.reduce((s, r) => s + (r[key] ?? 0), 0);

  return OVERALL.map(({ key, label }) => ({
    key,
    label,
    weeks: WEEKS.map((w) => add(cur.filter((r) => weekOfDay(Number(r.date.slice(8, 10))) === w), key)),
    total: add(cur, key),
    prevTotal: prev.length ? add(prev, key) : null,
  }));
};
