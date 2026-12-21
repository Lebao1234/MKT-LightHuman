import type { Platform } from '../types/media';

/* ==========================================================================
   ĐỌC FILE CSV "SỐ LIỆU TUẦN"
   --------------------------------------------------------------------------
   Sheet của team có bố cục cố định: mỗi kênh một khối (A. FACEBOOK…, B. …),
   dòng tiêu đề "Nhóm | Chỉ số | Tuần 1 = … | Tuần 2 = … | Tổng T12", cột
   "Nhóm" để trống nghĩa là cùng nhóm với dòng trên. Mục E là số tự tính nên
   bỏ qua; mục F chỉ lấy "Follower mới" của các khối Facebook (ô nhập tay).

   Mỗi tuần thành MỘT dòng số liệu đặt vào ngày cuối tuần (07, 14, 21, cuối
   tháng) — đúng quy ước của backend/scripts/importSheetT12.ts, nên nhập lại
   tuần đã có thì ghi đè đúng dòng cũ thay vì sinh dòng mới.
   ========================================================================== */

/** Các cột số của bảng channel_metrics mà sheet có thể điền. */
export const METRIC_FIELDS = [
  'views', 'views_organic', 'views_paid', 'viewers', 'views_3s', 'engagement',
  'watch_time_seconds', 'impressions', 'likes', 'comments', 'shares', 'page_views',
  'unique_visitors', 'clicks', 'searches', 'followers', 'new_followers',
] as const;

export type MetricField = (typeof METRIC_FIELDS)[number];

export type ExtraValue = number | Record<string, string>;

export interface WeekValues {
  week: number;
  /** Tiêu đề cột trên sheet, vd "Tuần 2 = 08/12–14/12" */
  label: string;
  /** Ngày lưu (YYYY-MM-DD): ngày cuối tuần */
  date: string;
  fields: Partial<Record<MetricField, number>>;
  extra: Record<string, ExtraValue>;
}

export interface SheetSection {
  /** Chữ cái của khối: A, B, C, D */
  key: string;
  title: string;
  platform: Platform | null;
  /** Chỉ những tuần có ít nhất một ô số */
  weeks: WeekValues[];
}

export interface SheetPeriod {
  year: number;
  month: number;
}

export interface ParsedSheet {
  sections: SheetSection[];
  warnings: string[];
  /** Số cột tuần tìm thấy ở dòng tiêu đề */
  weekCount: number;
}

// ─── CSV ──────────────────────────────────────────────────────────────────────

/** CSV theo RFC 4180: ô trong ngoặc kép được chứa dấu phẩy, xuống dòng và "" (dấu nháy). */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
};

// ─── CHUẨN HOÁ CHỮ & SỐ ───────────────────────────────────────────────────────

/** "Lượt xem tối thiểu  trong 3 giây" -> "luot xem toi thieu trong 3 giay" */
export const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/\s+/g, ' ').trim();

const EMPTY = new Set(['', '-', '--', 'x', 'n/a']);

/** Bỏ phần "(tăng 29.7%)" và lấy cụm số đầu tiên. */
const firstToken = (raw: string): string | null => {
  const head = raw.replace(/\(.*$/s, '').trim();
  return head.match(/-?\d[\d.,]*/)?.[0] ?? null;
};

/** Số đếm: "3.599" / "1,246" là hàng nghìn; "50,0" là thập phân. Làm tròn về số nguyên. */
export const parseCount = (raw: string): number | null => {
  const token = firstToken(raw);
  if (!token) return null;
  const n = /^-?\d{1,3}([.,]\d{3})+$/.test(token)
    ? Number(token.replace(/[.,]/g, ''))
    : Number(token.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** Số giờ thập phân ("1,41") -> giây. */
const parseHours = (raw: string): number | null => {
  const token = firstToken(raw);
  if (!token) return null;
  const n = Number(token.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 3600) : null;
};

/** "25 phút 1 giây", "1 giờ", "3 giờ 5 phút", "1:02:03" -> giây. */
export const parseDuration = (raw: string): number | null => {
  const s = norm(raw);
  const clock = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (clock) {
    const [a, b, c] = [Number(clock[1]), Number(clock[2]), clock[3] ? Number(clock[3]) : null];
    return c === null ? a * 60 + b : a * 3600 + b * 60 + c;
  }
  const unit = (re: RegExp) => Number(s.match(re)?.[1]?.replace(',', '.') ?? 0);
  const h = unit(/(\d+(?:[.,]\d+)?)\s*(?:gio|h)\b/);
  const m = unit(/(\d+(?:[.,]\d+)?)\s*(?:phut|p|m)\b/);
  const sec = unit(/(\d+(?:[.,]\d+)?)\s*(?:giay|s)\b/);
  if (!/(gio|phut|giay|\d\s*[hpms]\b)/.test(s)) return null;
  return Math.round(h * 3600 + m * 60 + sec);
};

/** "(tăng 29.7%)" -> "+29.7%", "(Giảm 50,4%)" -> "-50.4%" */
const parseChange = (raw: string): string | null => {
  const m = norm(raw).match(/\(\s*(tang|giam)\s*([\d.,]+)\s*%/);
  if (!m) return null;
  return `${m[1] === 'tang' ? '+' : '-'}${m[2].replace(',', '.')}%`;
};

// ─── BẢNG ÁNH XẠ CHỈ SỐ ───────────────────────────────────────────────────────
// Khoá = "nhóm|chỉ số" đã chuẩn hoá. Mỗi chỉ số đổ vào một hoặc nhiều đích:
// cột thật của bảng hoặc khoá trong `extra` (chỉ số riêng chưa có cột).

type Kind = 'count' | 'duration' | 'hours';
type Target = { field: MetricField } | { extra: string };

interface MetricSpec {
  kind: Kind;
  targets: Target[];
  /** Tổng tháng = cộng các tuần (để đối chiếu với cột "Tổng T…") */
  additive: boolean;
  /** Khoá lưu phần "(tăng/giảm x%)" trong extra.change_vs_prev */
  changeKey?: string;
}

const f = (field: MetricField): Target => ({ field });
const x = (extra: string): Target => ({ extra });
const spec = (kind: Kind, targets: Target[], additive = true, changeKey?: string): MetricSpec => ({ kind, targets, additive, changeKey });

// Các dòng con "Từ người theo dõi / chưa theo dõi / nguồn tự nhiên / quảng cáo"
const SPLITS: Record<string, string> = {
  'tu nguoi theo doi': 'followers',
  'tu nguoi chua theo doi': 'non_followers',
  'tu nguon tu nhien': 'organic',
  'tu quang cao': 'paid',
};

const SPECS: Record<string, MetricSpec> = {
  // Facebook
  'luot xem|tong':              spec('count', [f('views')]),
  'luot xem|tu nguon tu nhien': spec('count', [f('views_organic')]),
  'luot xem|tu quang cao':      spec('count', [f('views_paid')]),
  'luot xem|nguoi xem':         spec('count', [f('viewers')]),
  'luot xem toi thieu trong 3 giay|tong':     spec('count', [f('views_3s')]),
  'luot tuong tac voi noi dung|tong':         spec('count', [f('engagement')]),
  'thoi gian|tong':                           spec('duration', [f('watch_time_seconds')], false),
  // LinkedIn — như sheet: lượt xem = Impressions, tương tác = Reactions + Comments + Reposts (cộng ở dưới)
  'content|impressions':        spec('count', [f('impressions'), f('views')], true, 'impressions'),
  'content|reactions':          spec('count', [f('likes')], true, 'reactions'),
  'content|comments':           spec('count', [f('comments')], true, 'comments'),
  'content|reposts':            spec('count', [f('shares')], true, 'reposts'),
  'visitors|page views':        spec('count', [f('page_views')], true, 'page_views'),
  'visitors|unique visitors':   spec('count', [f('unique_visitors')], true, 'unique_visitors'),
  'visitors|custom button clicks': spec('count', [f('clicks')], true, 'clicks'),
  // Số tại thời điểm cuối kỳ, không cộng dồn
  'follower|total followers':   spec('count', [f('followers')], false, 'followers'),
  // Đếm trên 30 ngày gần nhất chứ không phải trong tuần -> không đưa vào follower mới
  'follower|new followers in the last 30 days': spec('count', [x('new_followers_30d')], false, 'new_followers_30d'),
  'search appearances|page searches': spec('count', [f('searches')], true, 'searches'),
  // YouTube — tổng tương tác của sheet tính bằng "Lượt xem có tương tác"
  'luot xem|so luot xem':           spec('count', [f('views')]),
  'luot xem|luot xem co tuong tac': spec('count', [f('engagement'), x('engaged_views')]),
  'luot xem|thoi gian xem (gio)':   spec('hours', [f('watch_time_seconds')], false),
  'luot xem|so nguoi dang ky':      spec('count', [f('new_followers')]),
  'luot xem|luot thich':            spec('count', [f('likes')]),
};

// Dòng con tách theo nguồn của các nhóm Facebook -> extra
const SPLIT_PREFIX: Record<string, (split: string) => string> = {
  'luot xem toi thieu trong 3 giay': (s) => `views_3s_${s}`,
  'luot tuong tac voi noi dung':     (s) => `engagement_${s}`,
  'thoi gian':                       (s) => `watch_time_${s}_seconds`,
};

const resolveSpec = (group: string, metric: string): MetricSpec | null => {
  const direct = SPECS[`${group}|${metric}`];
  if (direct) return direct;
  const split = SPLITS[metric];
  const prefix = SPLIT_PREFIX[group];
  if (split && prefix) return spec(group === 'thoi gian' ? 'duration' : 'count', [x(prefix(split))], group !== 'thoi gian');
  return null;
};

const parseValue = (kind: Kind, raw: string) =>
  kind === 'duration' ? parseDuration(raw) : kind === 'hours' ? parseHours(raw) : parseCount(raw);

// ─── KỲ & NGÀY ────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = ({ year, month }: SheetPeriod) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Ngày lưu của tuần N: 07, 14, 21…; tuần cuối cùng luôn là ngày cuối tháng. */
export const weekEndDate = (period: SheetPeriod, week: number, weekCount: number): string => {
  const last = lastDayOf(period);
  const day = week >= weekCount ? last : Math.min(week * 7, last);
  return `${period.year}-${pad(period.month)}-${pad(day)}`;
};

/** Tháng/năm lấy từ tên file ("…THÁNG 12_2026…"); không có thì lấy tháng từ cột "Tổng T12". */
export const detectPeriod = (fileName: string, rows: string[][]): SheetPeriod | null => {
  const fromName = norm(fileName).match(/thang\s*(\d{1,2})\D{1,3}(\d{4})/);
  if (fromName) {
    const month = Number(fromName[1]);
    if (month >= 1 && month <= 12) return { year: Number(fromName[2]), month };
  }
  for (const row of rows) {
    for (const cell of row) {
      const m = norm(cell).match(/^tong t(\d{1,2})$/);
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return { year: new Date().getFullYear(), month: Number(m[1]) };
    }
  }
  return null;
};

const platformOf = (title: string): Platform | null => {
  const t = norm(title);
  if (t.includes('facebook')) return 'FACEBOOK';
  if (t.includes('linkedin')) return 'LINKEDIN';
  if (t.includes('youtube')) return 'YOUTUBE';
  if (t.includes('tiktok')) return 'TIKTOK';
  if (t.includes('instagram')) return 'INSTAGRAM';
  if (t.includes('zalo')) return 'ZALO';
  if (t.includes('threads')) return 'THREADS';
  return null;
};

// ─── ĐỌC SHEET ────────────────────────────────────────────────────────────────

interface Columns {
  weeks: Array<{ col: number; week: number; label: string }>;
  total: number | null;
}

/** Đọc dòng tiêu đề: vị trí các cột "Tuần N" và cột "Tổng T…". */
const readHeader = (row: string[]): Columns | null => {
  const weeks: Columns['weeks'] = [];
  let total: number | null = null;
  row.forEach((cell, col) => {
    const n = norm(cell);
    const w = n.match(/^tuan\s*(\d+)/);
    if (w) weeks.push({ col, week: Number(w[1]), label: cell.trim().replace(/\s+/g, ' ') });
    else if (/^tong t\d{1,2}$/.test(n)) total = col;
  });
  return weeks.length > 0 ? { weeks, total } : null;
};

const SECTION_RE = /^([A-Z])\.\s+(.+)$/;

export const parseWeeklySheet = (rows: string[][], period: SheetPeriod): ParsedSheet => {
  const warnings: string[] = [];
  const sections: Array<SheetSection & { byWeek: Map<number, WeekValues> }> = [];
  let current: (typeof sections)[number] | null = null;
  // Mục E (tự tính) và F (chi tiết theo kênh) không phải khối kênh
  let mode: 'channel' | 'skip' | 'detail' = 'skip';
  let cols: Columns | null = null;
  let group = '';
  let weekCount = 0;

  const weekOf = (sec: (typeof sections)[number], week: number, label: string) => {
    let w = sec.byWeek.get(week);
    if (!w) {
      w = { week, label, date: '', fields: {}, extra: {} };
      sec.byWeek.set(week, w);
    }
    return w;
  };

  for (const raw of rows) {
    const row = raw.map((c) => c ?? '');
    const first = row[0]?.trim() ?? '';
    const filled = row.filter((c) => c.trim() !== '').length;

    // Tiêu đề khối: "A. FACEBOOK FANPAGE - …" (các ô còn lại trống)
    const sec = filled === 1 ? first.match(SECTION_RE) : null;
    if (sec) {
      const title = sec[2].trim();
      const t = norm(title);
      cols = null;
      group = '';
      if (t.startsWith('tong hop')) { mode = 'skip'; current = null; }
      else if (t.startsWith('chi tiet theo kenh')) { mode = 'detail'; current = null; }
      else {
        mode = 'channel';
        current = { key: sec[1], title, platform: platformOf(title), weeks: [], byWeek: new Map() };
        sections.push(current);
      }
      continue;
    }
    if (mode === 'skip' || filled === 0) continue;

    const header = readHeader(row);
    if (header) {
      cols = header;
      weekCount = Math.max(weekCount, header.weeks.length);
      continue;
    }
    if (!cols) continue;

    // Mục F: chỉ lấy "Follower mới" của khối được trỏ tới "(mục X)" — ô nhập tay
    if (mode === 'detail') {
      if (norm(first) !== 'follower moi') continue;
      const ref = norm(row[1] ?? '').match(/\(muc ([a-z])\)/);
      const target = ref && sections.find((s) => s.key.toLowerCase() === ref[1]);
      if (!target) continue;
      for (const w of cols.weeks) {
        const value = parseCount(row[w.col] ?? '');
        if (value === null) continue;
        const wk = weekOf(target, w.week, w.label);
        if (wk.fields.new_followers === undefined) wk.fields.new_followers = value;
      }
      continue;
    }

    if (!current) continue;
    if (first) group = norm(first);
    const metricLabel = (row[1] ?? '').trim();
    const metric = norm(metricLabel);
    if (!metric) continue;

    const specFor = resolveSpec(group, metric);
    const hasValue = cols.weeks.some((w) => !EMPTY.has(norm(row[w.col] ?? '')));
    if (!specFor) {
      if (hasValue) warnings.push(`Khối ${current.key}: không nhận ra chỉ số "${first || group} › ${metricLabel}" — đã bỏ qua.`);
      continue;
    }

    let sum = 0;
    let counted = 0;
    for (const w of cols.weeks) {
      const cell = (row[w.col] ?? '').trim();
      if (EMPTY.has(norm(cell))) continue;
      const value = parseValue(specFor.kind, cell);
      if (value === null) {
        warnings.push(`Khối ${current.key} · ${w.label}: không đọc được "${cell.replace(/\s+/g, ' ')}" ở chỉ số ${metricLabel}.`);
        continue;
      }
      const wk = weekOf(current, w.week, w.label);
      for (const t of specFor.targets) {
        if ('field' in t) wk.fields[t.field] = value;
        else wk.extra[t.extra] = value;
      }
      const change = specFor.changeKey ? parseChange(cell) : null;
      if (change && specFor.changeKey) {
        const prev = (wk.extra.change_vs_prev as Record<string, string> | undefined) ?? {};
        wk.extra.change_vs_prev = { ...prev, [specFor.changeKey]: change };
      }
      sum += value;
      counted++;
    }

    // Đối chiếu với cột "Tổng T…" để bắt số gõ nhầm
    if (specFor.additive && counted > 0 && cols.total !== null) {
      const total = parseValue(specFor.kind, (row[cols.total] ?? '').trim());
      if (total !== null && total !== sum) {
        warnings.push(`Khối ${current.key}: ${metricLabel} — cộng các tuần ra ${sum.toLocaleString('vi-VN')} nhưng cột tổng ghi ${total.toLocaleString('vi-VN')}.`);
      }
    }
  }

  const result = sections.map(({ byWeek, ...sec }) => {
    const weeks = [...byWeek.values()]
      .filter((w) => Object.keys(w.fields).length > 0 || Object.keys(w.extra).length > 0)
      .sort((a, b) => a.week - b.week)
      .map((w) => {
        // LinkedIn: tương tác = Reactions + Comments + Reposts, như mục E của sheet
        const { likes, comments, shares, engagement } = w.fields;
        const fields = { ...w.fields };
        if (engagement === undefined && sec.platform === 'LINKEDIN' && [likes, comments, shares].some((v) => v !== undefined)) {
          fields.engagement = (likes ?? 0) + (comments ?? 0) + (shares ?? 0);
        }
        return { ...w, fields, date: weekEndDate(period, w.week, weekCount) };
      });
    return { ...sec, weeks };
  });

  return { sections: result, warnings, weekCount };
};
