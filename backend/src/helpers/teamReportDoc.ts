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
import { BRAND_LOGO_RATIO, brandLogoPng } from './brandedQr';
import { DAY_MS } from './vnTime';

/* ==========================================================================
   FILE DOCX "BÁO CÁO CÔNG VIỆC TEAM" (QR do admin tạo theo ngày / tuần)
   --------------------------------------------------------------------------
   Gần như luôn được mở trên điện thoại ngay sau khi quét, nên:
   • Khổ A5, lề hẹp — điện thoại thu nhỏ trang ít hơn A4, chữ đọc được mà
     không phải phóng to.
   • Đọc từ trên xuống trả lời đúng ba câu, theo thứ tự cần biết:
       1. Cả team thế nào? — một câu tóm tắt + bảng mỗi người (xong / trễ)
       2. Việc gì phải xử lý ngay? — việc đã trễ hạn, trễ lâu nhất lên đầu
       3. Mỗi người còn những việc gì? — chỉ liệt kê việc CHƯA xong; việc đã
          xong gom thành một dòng để danh sách không dài vô ích.
   • KPI và chiến dịch chỉ hiện khi có.
   • Không mô tả / ghi chú nội bộ của việc; không in lại mã QR trong file.
   Màu và chữ theo logo: xanh navy + vàng kim, tiêu đề chữ có chân như logo.
   ========================================================================== */

export interface TeamTask {
  id: number;
  title: string;
  type: string;
  status: string;
  all_day: boolean;
  start_at: Date | null;
  end_at: Date | null;
  due_at: Date | null;
}

export interface TeamMember {
  id: number;
  name: string;
  tasks: TeamTask[];
  /** Việc còn mở có hạn trước kỳ báo cáo */
  overdueBefore: TeamTask[];
}

export interface TeamKpi {
  name: string;
  owner: string | null;
  target: number | null;
  actual: number | null;
  unit: string | null;
  weekly: boolean;
}

export interface TeamCampaign {
  name: string;
  status: string;
  start: Date | null;
  end: Date | null;
  owner: string | null;
}

export interface TeamReportInput {
  period: 'DAY' | 'WEEK';
  start: Date;
  members: TeamMember[];
  kpis: TeamKpi[];
  campaigns: TeamCampaign[];
  now?: Date;
}

// ─── Hệ màu & chữ ────────────────────────────────────────────────────────────

const TZ = 'Asia/Ho_Chi_Minh';
const SANS = 'Arial';    // iPhone hiển thị bằng Helvetica, Android/Windows bằng Arial
const SERIF = 'Georgia'; // có sẵn trên iOS, macOS, Windows — gần với chữ có chân của logo

const C = {
  navy: '13294B',   // màu chữ chính — cùng màu mã QR / logo
  gold: '9A7413',   // vàng kim của logo, tối lại cho đủ tương phản trên nền trắng
  muted: '5B6472',
  faint: '8F96A3',
  line: 'D9DEE7',
  tint: 'EEF1F6',   // nền dải tên thành viên, nhạt từ navy
  late: 'B42318',
  done: '12805C',
  doing: '2F5FAD',
  review: 'A86E0B',
};

const STATUS: Record<string, { label: string; color: string }> = {
  TODO: { label: 'Chưa làm', color: C.muted },
  IN_PROGRESS: { label: 'Đang làm', color: C.doing },
  REVIEW: { label: 'Chờ duyệt', color: C.review },
  DONE: { label: 'Xong', color: C.done },
  CANCELLED: { label: 'Đã huỷ', color: C.faint },
};

const CAMPAIGN_STATUS: Record<string, string> = {
  PLANNED: 'Lên kế hoạch',
  ACTIVE: 'Đang chạy',
  PAUSED: 'Tạm dừng',
  PENDING_REVIEW: 'Chờ duyệt',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã huỷ',
};

// ─── Ngày giờ (giờ Việt Nam) ─────────────────────────────────────────────────

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const SHORT_WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const vnParts = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value])
  );
  return { d: p.day, m: p.month, y: p.year, hh: p.hour, mm: p.minute };
};
const weekdayIdx = (d: Date) => new Date(d.getTime() + 7 * 3600_000).getUTCDay();
const hhmm = (d: Date) => { const v = vnParts(d); return `${v.hh}:${v.mm}`; };
const ddmm = (d: Date) => { const v = vnParts(d); return `${v.d}/${v.m}`; };
const ddmmyyyy = (d: Date) => { const v = vnParts(d); return `${v.d}/${v.m}/${v.y}`; };
const vnDayKey = (d: Date) => { const v = vnParts(d); return `${v.y}${v.m}${v.d}`; };

// ─── Quy tắc việc (khớp overdueAt ở TaskController) ──────────────────────────

const deadlineOf = (t: TeamTask) => t.due_at ?? t.end_at ?? t.start_at;
const isOpen = (t: TeamTask) => t.status !== 'DONE' && t.status !== 'CANCELLED';
const isLate = (t: TeamTask, now: Date) => {
  const d = deadlineOf(t);
  return isOpen(t) && d !== null && d.getTime() < now.getTime();
};
const lateLabel = (t: TeamTask, now: Date) => {
  const days = Math.floor((now.getTime() - (deadlineOf(t) as Date).getTime()) / DAY_MS);
  return days >= 1 ? `Trễ ${days} ngày` : 'Trễ hạn';
};

// ─── Khối dựng sẵn ───────────────────────────────────────────────────────────

// A5 (14,8 × 21 cm), lề 1,2 cm → vùng chữ 7.031 DXA
const PAGE = { width: 8391, height: 11906, margin: 680 };
const W = PAGE.width - PAGE.margin * 2;

type RunOpts = { size?: number; bold?: boolean; color?: string; italics?: boolean; font?: string };
const t = (value: string, o: RunOpts = {}) =>
  new TextRun({ text: value, font: o.font ?? SANS, size: o.size ?? 19, bold: o.bold, italics: o.italics, color: o.color ?? C.navy });

type Align = (typeof AlignmentType)[keyof typeof AlignmentType];
const p = (runs: TextRun[], o: { before?: number; after?: number; align?: Align; keepNext?: boolean } = {}) =>
  new Paragraph({ children: runs, spacing: { before: o.before ?? 0, after: o.after ?? 0, line: 264 }, alignment: o.align, keepNext: o.keepNext });

const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const HAIR = { style: BorderStyle.SINGLE, size: 4, color: C.line };

const cell = (children: Paragraph[], width: number, o: { fill?: string; span?: number; rule?: boolean; padX?: number } = {}) =>
  new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    columnSpan: o.span,
    verticalAlign: VerticalAlign.CENTER,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 70, bottom: 70, left: o.padX ?? 90, right: o.padX ?? 90 },
    borders: { top: NONE, left: NONE, right: NONE, bottom: o.rule === false ? NONE : HAIR },
  });

const grid = (cols: number[], rows: TableRow[]) =>
  new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED, borders: NO_BORDERS, rows });

const headRow = (cols: number[], labels: string[], rightFrom = Infinity) =>
  new TableRow({
    tableHeader: true,
    children: labels.map((h, i) =>
      cell([p([t(h, { size: 15, color: C.faint })], { align: i >= rightFrom ? AlignmentType.RIGHT : undefined })], cols[i])
    ),
  });

/** Tiêu đề mục: chữ có chân, gạch vàng kim mảnh bên dưới */
const section = (title: string, note?: string) =>
  new Paragraph({
    spacing: { before: 340, after: 120 },
    keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.gold, space: 3 } },
    children: [t(title, { font: SERIF, size: 26, bold: true }), ...(note ? [t(`   ${note}`, { size: 15, color: C.muted })] : [])],
  });

const statusRun = (task: TeamTask, now: Date) => {
  if (isLate(task, now)) return t(lateLabel(task, now), { size: 16, bold: true, color: C.late });
  const d = deadlineOf(task);
  if (isOpen(task) && d && vnDayKey(d) === vnDayKey(now)) return t('Hạn hôm nay', { size: 16, bold: true, color: C.review });
  const st = STATUS[task.status] ?? { label: task.status, color: C.muted };
  return t(st.label, { size: 16, bold: true, color: st.color });
};

const fmtNum = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

// ─── Tài liệu ────────────────────────────────────────────────────────────────

export const buildTeamReportDocx = async (input: TeamReportInput): Promise<Buffer> => {
  const now = input.now ?? new Date();
  const isWeek = input.period === 'WEEK';
  const last = new Date(input.start.getTime() + (isWeek ? 6 : 0) * DAY_MS);

  const periodTitle = isWeek
    ? `Tuần ${ddmm(input.start)} – ${ddmmyyyy(last)}`
    : `${WEEKDAY[weekdayIdx(input.start)]}, ${ddmmyyyy(input.start)}`;

  /** Thời điểm của một việc: báo cáo tuần cần thứ + ngày, báo cáo ngày chỉ cần giờ */
  const whenText = (task: TeamTask) => {
    const late = isLate(task, now);
    const a = late ? deadlineOf(task) : task.start_at ?? task.due_at ?? task.end_at;
    if (!a) return '—';
    const day = isWeek || late ? `${SHORT_WEEKDAY[weekdayIdx(a)]} ${ddmm(a)}` : '';
    if (task.all_day || late) return day || 'Cả ngày';
    const time = task.start_at && !late ? hhmm(task.start_at) : `hạn ${hhmm(a)}`;
    return day ? `${day}, ${time}` : time;
  };

  // Mỗi người: việc trong kỳ (bỏ việc đã huỷ) + việc tồn từ trước
  const people = input.members.map((m) => {
    const tasks = m.tasks.filter((x) => x.status !== 'CANCELLED');
    const open = [...m.overdueBefore, ...tasks.filter(isOpen)].sort(
      (a, b) => (deadlineOf(a)?.getTime() ?? Infinity) - (deadlineOf(b)?.getTime() ?? Infinity)
    );
    const done = tasks.filter((x) => x.status === 'DONE');
    const late = open.filter((x) => isLate(x, now)).length;
    return { name: m.name, tasks, open, done, late };
  });
  // Ai trễ nhiều / còn nhiều việc đứng đầu — người đọc cần thấy chỗ có vấn đề trước
  const active = people
    .filter((x) => x.tasks.length > 0 || x.open.length > 0)
    .sort((a, b) => b.late - a.late || b.open.length - a.open.length || a.name.localeCompare(b.name, 'vi'));
  const idle = people.filter((x) => x.tasks.length === 0 && x.open.length === 0);

  const total = active.reduce((n, x) => n + x.tasks.length, 0);
  const doneCount = active.reduce((n, x) => n + x.done.length, 0);
  const lateCount = active.reduce((n, x) => n + x.late, 0);

  const body: (Paragraph | Table)[] = [];

  // 1. Đầu trang: logo · loại báo cáo · kỳ báo cáo · câu tóm tắt
  body.push(
    new Paragraph({
      spacing: { after: 200 },
      children: [new ImageRun({ type: 'png', data: brandLogoPng(), transformation: { width: 104, height: Math.round(104 / BRAND_LOGO_RATIO) } })],
    }),
    p([t(isWeek ? 'Báo cáo công việc team, theo tuần' : 'Báo cáo công việc team, theo ngày', { size: 16, color: C.gold, bold: true })], { after: 40 }),
    p([t(periodTitle, { font: SERIF, size: 38, bold: true })], { after: 160 }),
  );

  const summary: TextRun[] =
    total === 0
      ? [t('Chưa có việc nào được xếp trong kỳ này.', { size: 21, color: C.muted })]
      : [
          t(`Đã xong ${doneCount}/${total} việc`, { size: 21, bold: true, color: C.done }),
          t(` của ${active.length} người. `, { size: 21 }),
          lateCount > 0
            ? t(`${lateCount} việc đang trễ hạn.`, { size: 21, bold: true, color: C.late })
            : t('Không có việc trễ hạn.', { size: 21, color: C.muted }),
        ];
  body.push(p(summary, { after: 60 }));
  body.push(p([t(`Số liệu lúc ${hhmm(now)} ngày ${ddmmyyyy(now)}.`, { size: 15, color: C.faint })]));

  // 2. Bảng từng người — trả lời "ai đang chậm" trong một cái nhìn
  if (active.length > 0) {
    const SC = [W - 3 * 1050, 1050, 1050, 1050];
    body.push(section('Từng người'));
    body.push(
      grid(SC, [
        headRow(SC, ['Thành viên', 'Xong', 'Còn lại', 'Trễ'], 1),
        ...active.map((x) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([p([t(x.name, { bold: true })])], SC[0]),
              cell([p([t(`${x.done.length}/${x.tasks.length}`, { color: C.done })], { align: AlignmentType.RIGHT })], SC[1]),
              cell([p([t(String(x.open.length - x.late), { color: C.muted })], { align: AlignmentType.RIGHT })], SC[2]),
              cell([p([t(x.late ? String(x.late) : '–', { bold: x.late > 0, color: x.late ? C.late : C.faint })], { align: AlignmentType.RIGHT })], SC[3]),
            ],
          })
        ),
      ])
    );
    if (idle.length > 0) {
      body.push(p([t(`Không có việc trong kỳ: ${idle.map((x) => x.name).join(', ')}.`, { size: 15, color: C.muted })], { before: 100 }));
    }
  }

  // 3. Cần xử lý ngay: việc đã trễ hạn (việc đến hạn hôm nay đánh dấu ngay trong danh sách từng người)
  const urgent = active
    .flatMap((x) => x.open.map((task) => ({ task, who: x.name })))
    .filter(({ task }) => isLate(task, now))
    .sort((a, b) => (deadlineOf(a.task) as Date).getTime() - (deadlineOf(b.task) as Date).getTime())
    .slice(0, 30);

  if (urgent.length > 0) {
    const UC = [W - 2000 - 1250, 2000, 1250];
    body.push(section('Cần xử lý ngay', 'việc đã trễ hạn'));
    body.push(
      grid(UC, [
        headRow(UC, ['Việc', 'Người làm', 'Tình trạng'], 2),
        ...urgent.map(({ task, who }) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([p([t(task.title, { bold: true })])], UC[0]),
              cell([p([t(who, { size: 17, color: C.muted })])], UC[1]),
              cell([p([statusRun(task, now)], { align: AlignmentType.RIGHT })], UC[2]),
            ],
          })
        ),
      ])
    );
  }

  // 4. Việc còn lại của từng người — việc đã xong gom một dòng
  if (active.length > 0) {
    const MC = [1500, W - 1500 - 1250, 1250];
    body.push(section('Việc của từng người'));
    for (const x of active) {
      const note = [`${x.open.length} việc chưa xong`, x.late ? `${x.late} trễ` : ''].filter(Boolean).join(', ');
      const rows: TableRow[] = [
        new TableRow({
          cantSplit: true,
          children: [
            cell([p([t(x.name, { bold: true, size: 20 }), t(`   ${note}`, { size: 15, color: x.late ? C.late : C.muted })], { keepNext: true })], W, { span: 3, fill: C.tint, rule: false, padX: 110 }),
          ],
        }),
        ...x.open.map((task) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([p([t(whenText(task), { size: 16, color: isLate(task, now) ? C.late : C.muted })])], MC[0]),
              cell([p([t(task.title)])], MC[1]),
              cell([p([statusRun(task, now)], { align: AlignmentType.RIGHT })], MC[2]),
            ],
          })
        ),
      ];
      body.push(new Paragraph({ spacing: { before: 160 }, keepNext: true, children: [] }), grid(MC, rows));
      if (x.done.length > 0) {
        body.push(
          p(
            [t(`Đã xong (${x.done.length}): `, { size: 16, bold: true, color: C.done }), t(x.done.map((d) => d.title).join('; ') + '.', { size: 16, color: C.muted })],
            { before: 80 }
          )
        );
      }
    }
  }

  // 5a. KPI
  if (input.kpis.length > 0) {
    const KC = [W - 3 * 1150, 1150, 1150, 1150];
    body.push(section(isWeek ? 'KPI tuần và tháng' : 'KPI tháng này'));
    body.push(
      grid(KC, [
        headRow(KC, ['Hạng mục', 'Mục tiêu', 'Thực tế', 'Đạt'], 1),
        ...input.kpis.map((k) => {
          const pct = k.target && k.actual !== null ? Math.round((k.actual / k.target) * 100) : null;
          const unit = k.unit ? ` ${k.unit}` : '';
          const num = (v: string, o: RunOpts = {}) => [p([t(v, { size: 17, ...o })], { align: AlignmentType.RIGHT })];
          return new TableRow({
            cantSplit: true,
            children: [
              cell([
                p([t(k.name), ...(k.weekly ? [t('  tuần', { size: 14, color: C.faint })] : [])]),
                ...(k.owner ? [p([t(k.owner, { size: 15, color: C.muted })])] : []),
              ], KC[0]),
              cell(num(k.target !== null ? fmtNum(k.target) + unit : '—', { color: C.muted }), KC[1]),
              cell(num(k.actual !== null ? fmtNum(k.actual) + unit : '—'), KC[2]),
              cell(num(pct !== null ? `${pct}%` : '—', { bold: true, color: pct === null ? C.faint : pct >= 100 ? C.done : pct >= 70 ? C.review : C.late }), KC[3]),
            ],
          });
        }),
      ])
    );
  }

  // 5b. Chiến dịch
  if (input.campaigns.length > 0) {
    const CC = [W - 2600, 1500, 1100];
    body.push(section('Chiến dịch trong kỳ'));
    body.push(
      grid(CC, [
        headRow(CC, ['Chiến dịch', 'Thời gian', 'Trạng thái'], 2),
        ...input.campaigns.map((c) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([p([t(c.name, { bold: true })]), ...(c.owner ? [p([t(c.owner, { size: 15, color: C.muted })])] : [])], CC[0]),
              cell([p([t(`${c.start ? ddmm(c.start) : '…'} – ${c.end ? ddmm(c.end) : '…'}`, { size: 16, color: C.muted })])], CC[1]),
              cell([p([t(CAMPAIGN_STATUS[c.status] ?? c.status, { size: 16 })], { align: AlignmentType.RIGHT })], CC[2]),
            ],
          })
        ),
      ])
    );
  }

  const doc = new Document({
    creator: 'LightHuman',
    title: `Báo cáo công việc team — ${periodTitle}`,
    styles: { default: { document: { run: { font: SANS, size: 19, color: C.navy } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin, footer: 340 },
          },
        },
        footers: {
          default: new Footer({
            children: [p([t('LightHuman, báo cáo tạo tự động. Chỉ gồm tên việc, thời gian, trạng thái, KPI và chiến dịch.', { size: 13, color: C.faint })])],
          }),
        },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc);
};
