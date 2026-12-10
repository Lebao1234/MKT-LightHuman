import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { TASK_TYPE_LABEL } from '../schemas/task';
import { DAY_MS } from './vnTime';
import { BRAND_LOGO_RATIO, brandLogoPng } from './brandedQr';

/* ==========================================================================
   FILE DOCX "LỊCH CÔNG VIỆC TUẦN"
   --------------------------------------------------------------------------
   Người ngoài quét QR của một thành viên sẽ nhận file này. Thiết kế cho người
   đọc lần đầu, không biết hệ thống:
     1. Đầu trang: logo LightHuman, tên người, tuần nào, mã QR có logo (in ra
        rồi quét lại vẫn ra bản mới)
     2. Bốn con số: tổng việc · đã xong · đang làm · trễ hạn
     3. Bảng việc gom theo ngày — Giờ | Công việc | Loại | Trạng thái
     4. Việc trễ từ tuần trước (nếu có), ghi chú cuối trang
   Chỉ đưa ra tiêu đề, thời gian, loại và trạng thái — KHÔNG có mô tả / ghi chú
   nội bộ, vì file này mở được mà không cần đăng nhập.
   ========================================================================== */

export interface WeeklyDocTask {
  id: number;
  title: string;
  type: string;
  status: string;
  all_day: boolean;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
  location: string | null;
  /** Người này chỉ phối hợp, không phải người làm chính */
  collaborating: boolean;
}

export interface WeeklyDocInput {
  personName: string;
  weekStart: Date;
  tasks: WeeklyDocTask[];
  /** Việc còn mở có hạn trước tuần này */
  carriedOver: WeeklyDocTask[];
  qrPng: Buffer | null;
  now?: Date;
}

export const TZ = 'Asia/Ho_Chi_Minh';
export const FONT = 'Arial';

export const C = {
  ink: '202020',
  muted: '6B6B6B',
  faint: '9A9A9A',
  line: 'DDD8C8',
  band: 'F5F2E8',
  accent: '8A690F',
  danger: 'B42318',
};

export const STATUS: Record<string, { label: string; color: string }> = {
  TODO: { label: 'Chưa làm', color: '6B6B6B' },
  IN_PROGRESS: { label: 'Đang làm', color: '2F5FAD' },
  REVIEW: { label: 'Chờ duyệt', color: 'A86E0B' },
  DONE: { label: 'Hoàn thành', color: '12805C' },
  CANCELLED: { label: 'Đã huỷ', color: '9A9A9A' },
};

export const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, ...opts }).format(d);
export const hhmm = (d: Date) => fmt(d, { hour: '2-digit', minute: '2-digit', hour12: false });
// Tự ghép "dd/mm" — Intl vi-VN in ra "07-12" ở một số bản Node
const vnDate = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).map((x) => [x.type, x.value])
  );
  return { d: p.day, m: p.month, y: p.year };
};
export const ddmm = (d: Date) => { const v = vnDate(d); return `${v.d}/${v.m}`; };
export const ddmmyyyy = (d: Date) => { const v = vnDate(d); return `${v.d}/${v.m}/${v.y}`; };

const anchorOf = (t: WeeklyDocTask) => t.start_at ?? t.due_at ?? t.end_at;

const timeText = (t: WeeklyDocTask, withDate = false): string => {
  if (withDate) {
    const d = t.due_at ?? t.end_at ?? t.start_at;
    return d ? `Hạn ${ddmm(d)}` : '—';
  }
  if (t.all_day) return 'Cả ngày';
  if (t.start_at) return t.end_at ? `${hhmm(t.start_at)} – ${hhmm(t.end_at)}` : hhmm(t.start_at);
  if (t.due_at) return `Hạn ${hhmm(t.due_at)}`;
  return '—';
};

const isOpen = (t: WeeklyDocTask) => t.status !== 'DONE' && t.status !== 'CANCELLED';
const isLate = (t: WeeklyDocTask, now: Date) => {
  const deadline = t.due_at ?? t.end_at ?? t.start_at;
  return isOpen(t) && deadline !== null && deadline.getTime() < now.getTime();
};

// ─── Khối dựng sẵn ───────────────────────────────────────────────────────────

export const text = (value: string, o: { size?: number; bold?: boolean; color?: string; italics?: boolean } = {}) =>
  new TextRun({ text: value, font: FONT, size: o.size ?? 20, bold: o.bold, color: o.color ?? C.ink, italics: o.italics });

export const para = (runs: TextRun[], o: { after?: number; before?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
  new Paragraph({ children: runs, spacing: { before: o.before ?? 0, after: o.after ?? 0 }, alignment: o.align });

export const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
export const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
export const HAIR = { style: BorderStyle.SINGLE, size: 4, color: C.line };

export const cell = (
  children: Paragraph[],
  o: { width: number; fill?: string; span?: number; borders?: 'none' | 'bottom' } = { width: 0 }
) =>
  new TableCell({
    children,
    width: { size: o.width, type: WidthType.DXA },
    columnSpan: o.span,
    verticalAlign: VerticalAlign.CENTER,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 90, bottom: 90, left: 120, right: 120 },
    borders: o.borders === 'none' ? { top: NONE, bottom: NONE, left: NONE, right: NONE } : { top: NONE, left: NONE, right: NONE, bottom: HAIR },
  });

// A4, lề 1,8 cm → vùng chữ ≈ 9.866 DXA
export const PAGE_W = 9866;
const COLS = [1500, 4766, 1800, 1800]; // Giờ | Công việc | Loại | Trạng thái

const taskRow = (t: WeeklyDocTask, now: Date, withDate = false) => {
  const st = STATUS[t.status] ?? { label: t.status, color: C.muted };
  const late = isLate(t, now);
  const done = t.status === 'DONE' || t.status === 'CANCELLED';

  const titleRuns = [text(t.title, { color: done ? C.muted : C.ink, bold: !done })];
  const sub: string[] = [];
  if (t.location) sub.push(t.location);
  if (t.collaborating) sub.push('Phối hợp');

  return new TableRow({
    cantSplit: true,
    children: [
      cell([para([text(timeText(t, withDate), { color: C.muted, size: 19 })])], { width: COLS[0] }),
      cell(
        [para(titleRuns), ...(sub.length ? [para([text(sub.join(' · '), { size: 17, color: C.faint })], { before: 20 })] : [])],
        { width: COLS[1] }
      ),
      cell([para([text(TASK_TYPE_LABEL[t.type as keyof typeof TASK_TYPE_LABEL] ?? 'Công việc', { size: 18, color: C.muted })])], { width: COLS[2] }),
      cell(
        [para([text(late ? 'Trễ hạn' : st.label, { size: 18, bold: true, color: late ? C.danger : st.color })])],
        { width: COLS[3] }
      ),
    ],
  });
};

const headRow = () =>
  new TableRow({
    tableHeader: true,
    children: ['Giờ', 'Công việc', 'Loại', 'Trạng thái'].map((h, i) =>
      cell([para([text(h, { size: 17, bold: true, color: C.muted })])], { width: COLS[i] })
    ),
  });

const dayRow = (label: string, count: number) =>
  new TableRow({
    cantSplit: true,
    children: [
      cell(
        [para([text(label, { bold: true, size: 20 }), text(`   ${count} việc`, { size: 17, color: C.muted })])],
        { width: PAGE_W, span: 4, fill: C.band, borders: 'none' }
      ),
    ],
  });

const taskTable = (rows: TableRow[]) =>
  new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: COLS,
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [headRow(), ...rows],
  });

const sectionTitle = (value: string, color = C.ink) => para([text(value, { size: 24, bold: true, color })], { before: 360, after: 140 });

// ─── Tài liệu ────────────────────────────────────────────────────────────────

export const buildWeeklyTaskDocx = async (input: WeeklyDocInput): Promise<Buffer> => {
  const now = input.now ?? new Date();
  const weekEnd = new Date(input.weekStart.getTime() + 6 * DAY_MS);
  const all = input.tasks.filter((t) => t.status !== 'CANCELLED');

  // Gom theo ngày (giờ VN). Việc kéo dài từ tuần trước thì xếp vào thứ Hai.
  const days = Array.from({ length: 7 }, (_, i) => new Date(input.weekStart.getTime() + i * DAY_MS));
  const byDay = days.map((day) => {
    const next = day.getTime() + DAY_MS;
    const items = all
      .filter((t) => {
        const a = anchorOf(t);
        if (!a) return false;
        const at = Math.max(a.getTime(), input.weekStart.getTime());
        return at >= day.getTime() && at < next;
      })
      .sort((a, b) => (anchorOf(a)?.getTime() ?? 0) - (anchorOf(b)?.getTime() ?? 0));
    return { day, items };
  });

  const stats = [
    { label: 'Việc trong tuần', value: all.length, color: C.ink },
    { label: 'Đã hoàn thành', value: all.filter((t) => t.status === 'DONE').length, color: STATUS.DONE.color },
    { label: 'Đang làm', value: all.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'REVIEW').length, color: STATUS.IN_PROGRESS.color },
    { label: 'Trễ hạn', value: all.filter((t) => isLate(t, now)).length + input.carriedOver.length, color: C.danger },
  ];

  // 1. Đầu trang: chữ bên trái, QR bên phải
  const header = new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: [PAGE_W - 2000, 2000],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          cell(
            [
              new Paragraph({
                spacing: { after: 160 },
                children: [new ImageRun({ type: 'png', data: brandLogoPng(), transformation: { width: 130, height: Math.round(130 / BRAND_LOGO_RATIO) } })],
              }),
              para([text('Lịch công việc tuần', { size: 18, color: C.accent, bold: true })], { after: 60 }),
              para([text(input.personName, { size: 40, bold: true })], { after: 80 }),
              para([text(`${WEEKDAY[1]} ${ddmm(input.weekStart)} – ${WEEKDAY[0]} ${ddmmyyyy(weekEnd)}`, { size: 22, color: C.muted })]),
            ],
            { width: PAGE_W - 2000, borders: 'none' }
          ),
          cell(
            input.qrPng
              ? [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [new ImageRun({ type: 'png', data: input.qrPng, transformation: { width: 104, height: 104 } })],
                  }),
                  para([text('Quét để xem bản mới nhất', { size: 14, color: C.faint })], { align: AlignmentType.RIGHT }),
                ]
              : [para([])],
            { width: 2000, borders: 'none' }
          ),
        ],
      }),
    ],
  });

  // 2. Bốn con số
  const statW = Math.floor(PAGE_W / 4);
  const statTable = new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: [statW, statW, statW, PAGE_W - statW * 3],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: stats.map((s, i) =>
          new TableCell({
            width: { size: i === 3 ? PAGE_W - statW * 3 : statW, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.band },
            margins: { top: 140, bottom: 140, left: 180, right: 120 },
            borders: { top: NONE, bottom: NONE, left: i === 0 ? NONE : { style: BorderStyle.SINGLE, size: 12, color: 'FFFFFF' }, right: NONE },
            children: [
              para([text(String(s.value), { size: 36, bold: true, color: s.value === 0 && i === 3 ? C.muted : s.color })]),
              para([text(s.label, { size: 17, color: C.muted })], { before: 20 }),
            ],
          })
        ),
      }),
    ],
  });

  // 3. Bảng theo ngày
  const dayRows = byDay
    .filter((d) => d.items.length > 0)
    .flatMap((d) => [dayRow(`${WEEKDAY[new Date(d.day.getTime() + 7 * 3600_000).getUTCDay()]}, ${ddmm(d.day)}`, d.items.length), ...d.items.map((t) => taskRow(t, now))]);

  const body: (Paragraph | Table)[] = [
    header,
    para([], { after: 200 }),
    statTable,
    sectionTitle('Công việc theo ngày'),
    dayRows.length > 0
      ? taskTable(dayRows)
      : para([text('Tuần này chưa có việc nào được xếp lịch.', { color: C.muted, italics: true })]),
  ];

  // 4. Việc trễ mang sang
  if (input.carriedOver.length > 0) {
    body.push(
      sectionTitle(`Việc chưa xong từ trước (${input.carriedOver.length})`, C.danger),
      taskTable(input.carriedOver.map((t) => taskRow(t, now, true)))
    );
  }

  const footerNote = `Tạo tự động từ LightHuman lúc ${hhmm(now)} ngày ${ddmmyyyy(now)}. Tài liệu chỉ gồm tên việc, thời gian và trạng thái.`;

  const doc = new Document({
    creator: 'LightHuman',
    title: `Lịch công việc tuần — ${input.personName}`,
    styles: { default: { document: { run: { font: FONT, size: 20, color: C.ink } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1020, bottom: 1020, left: 1020, right: 1020 },
          },
        },
        footers: {
          default: new Footer({ children: [para([text(footerNote, { size: 15, color: C.faint })])] }),
        },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc);
};
