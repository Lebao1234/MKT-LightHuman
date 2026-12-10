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
  WidthType,
} from 'docx';
import { TASK_TYPE_LABEL } from '../schemas/task';
import { BRAND_LOGO_RATIO, brandLogoPng } from './brandedQr';
import { DAY_MS } from './vnTime';
import { C, cell, ddmm, ddmmyyyy, FONT, hhmm, NO_BORDERS, NONE, PAGE_W, para, STATUS, text, WEEKDAY } from './weeklyTaskDoc';

/* ==========================================================================
   FILE DOCX "BÁO CÁO CÔNG VIỆC TEAM" (QR do admin tạo theo ngày / tuần)
   --------------------------------------------------------------------------
   Người quét cần trả lời nhanh: team đang có bao nhiêu việc, deadline nào
   cần chú ý, mỗi người đang làm gì. Thứ tự đúng theo mức cần đọc trước:
     1. Đầu trang: logo, kỳ báo cáo, mã QR
     2. Bốn con số: thành viên có việc · tổng việc · đã xong · trễ hạn
     3. Deadline cần chú ý — việc trễ + việc đến hạn trong kỳ, xếp theo hạn
     4. Việc theo từng thành viên
     5. KPI kỳ này, chiến dịch đang chạy (chỉ hiện khi có)
   Chỉ có tên việc, thời gian, loại, trạng thái — không mô tả / ghi chú.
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
  qrPng: Buffer;
  now?: Date;
}

const CAMPAIGN_STATUS: Record<string, string> = {
  PLANNED: 'Lên kế hoạch',
  ACTIVE: 'Đang chạy',
  PAUSED: 'Tạm dừng',
  PENDING_REVIEW: 'Chờ duyệt',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã huỷ',
};

const vnWeekday = (d: Date) => WEEKDAY[new Date(d.getTime() + 7 * 3600_000).getUTCDay()];
const SHORT_WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const shortDay = (d: Date) => `${SHORT_WEEKDAY[new Date(d.getTime() + 7 * 3600_000).getUTCDay()]} ${ddmm(d)}`;

const deadlineOf = (t: TeamTask) => t.due_at ?? t.end_at ?? t.start_at;
const isOpen = (t: TeamTask) => t.status !== 'DONE' && t.status !== 'CANCELLED';
const isLate = (t: TeamTask, now: Date) => {
  const d = deadlineOf(t);
  return isOpen(t) && d !== null && d.getTime() < now.getTime();
};

const fmtNum = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

const statusRun = (t: TeamTask, now: Date) => {
  if (isLate(t, now)) return text('Trễ hạn', { size: 18, bold: true, color: C.danger });
  const st = STATUS[t.status] ?? { label: t.status, color: C.muted };
  return text(st.label, { size: 18, bold: true, color: st.color });
};

// ─── Bảng dùng chung ─────────────────────────────────────────────────────────

const table = (cols: number[], head: string[], rows: TableRow[]) =>
  new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: cols,
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        children: head.map((h, i) => cell([para([text(h, { size: 17, bold: true, color: C.muted })])], { width: cols[i] })),
      }),
      ...rows,
    ],
  });

const row = (cols: number[], cells: Paragraph[][]) =>
  new TableRow({ cantSplit: true, children: cells.map((c, i) => cell(c, { width: cols[i] })) });

const band = (label: string, note: string, noteColor: string = C.muted) =>
  new TableRow({
    cantSplit: true,
    children: [
      cell([para([text(label, { bold: true, size: 20 }), text(`   ${note}`, { size: 17, color: noteColor })])], {
        width: PAGE_W, span: 4, fill: C.band, borders: 'none',
      }),
    ],
  });

const sectionTitle = (value: string, hint?: string, color = C.ink) =>
  new Paragraph({
    spacing: { before: 380, after: 140 },
    keepNext: true,
    children: [text(value, { size: 24, bold: true, color }), ...(hint ? [text(`   ${hint}`, { size: 17, color: C.muted })] : [])],
  });

const empty = (value: string) => para([text(value, { color: C.muted, italics: true })], { after: 60 });

// ─── Tài liệu ────────────────────────────────────────────────────────────────

export const buildTeamReportDocx = async (input: TeamReportInput): Promise<Buffer> => {
  const now = input.now ?? new Date();
  const days = input.period === 'DAY' ? 1 : 7;
  const last = new Date(input.start.getTime() + (days - 1) * DAY_MS);

  const periodTitle =
    input.period === 'DAY'
      ? `${vnWeekday(input.start)}, ${ddmmyyyy(input.start)}`
      : `Tuần ${ddmm(input.start)} – ${ddmmyyyy(last)}`;

  // Giờ/ngày của một việc: báo cáo ngày chỉ cần giờ, báo cáo tuần cần cả thứ
  const whenText = (t: TeamTask) => {
    const a = t.start_at ?? t.due_at ?? t.end_at;
    if (!a) return '—';
    const day = input.period === 'WEEK' ? `${shortDay(a)} ` : '';
    if (t.all_day) return `${day}Cả ngày`.trim();
    if (t.start_at) return `${day}${hhmm(t.start_at)}${t.end_at ? `–${hhmm(t.end_at)}` : ''}`;
    return `${day}Hạn ${hhmm(t.due_at as Date)}`;
  };

  const members = input.members;
  const allTasks = members.flatMap((m) => m.tasks.filter((t) => t.status !== 'CANCELLED'));
  const lateCount = allTasks.filter((t) => isLate(t, now)).length + members.reduce((n, m) => n + m.overdueBefore.length, 0);

  const stats = [
    { label: 'Thành viên có việc', value: members.filter((m) => m.tasks.length > 0).length, color: C.ink },
    { label: 'Việc trong kỳ', value: allTasks.length, color: C.ink },
    { label: 'Đã hoàn thành', value: allTasks.filter((t) => t.status === 'DONE').length, color: STATUS.DONE.color },
    { label: 'Trễ hạn', value: lateCount, color: lateCount > 0 ? C.danger : C.muted },
  ];

  // 1. Đầu trang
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
              para([text(input.period === 'DAY' ? 'Báo cáo công việc team theo ngày' : 'Báo cáo công việc team theo tuần', { size: 18, color: C.accent, bold: true })], { after: 60 }),
              para([text(periodTitle, { size: 36, bold: true })]),
            ],
            { width: PAGE_W - 2000, borders: 'none' }
          ),
          cell(
            [
              new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: 'png', data: input.qrPng, transformation: { width: 104, height: 104 } })] }),
              para([text('Quét để xem bản mới nhất', { size: 14, color: C.faint })], { align: AlignmentType.RIGHT }),
            ],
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
              para([text(String(s.value), { size: 36, bold: true, color: s.color })]),
              para([text(s.label, { size: 17, color: C.muted })], { before: 20 }),
            ],
          })
        ),
      }),
    ],
  });

  const body: (Paragraph | Table)[] = [header, para([], { after: 200 }), statTable];

  // 3. Deadline cần chú ý: việc còn mở đã trễ, hoặc có hạn trong kỳ — xếp theo hạn
  const periodEnd = input.start.getTime() + days * DAY_MS;
  const attention = members
    .flatMap((m) => [...m.overdueBefore, ...m.tasks].map((t) => ({ t, who: m.name })))
    .filter(({ t }) => isOpen(t) && deadlineOf(t) !== null && (isLate(t, now) || (deadlineOf(t) as Date).getTime() < periodEnd))
    .sort((a, b) => (deadlineOf(a.t) as Date).getTime() - (deadlineOf(b.t) as Date).getTime())
    .slice(0, 40);

  const DL = [1700, 4366, 2000, 1800];
  body.push(sectionTitle('Deadline cần chú ý', 'việc chưa xong đã trễ hoặc đến hạn trong kỳ'));
  body.push(
    attention.length > 0
      ? table(DL, ['Hạn', 'Công việc', 'Người làm', 'Trạng thái'], attention.map(({ t, who }) => {
          const d = deadlineOf(t) as Date;
          const late = isLate(t, now);
          return row(DL, [
            [para([text(`${ddmm(d)} ${hhmm(d)}`, { size: 19, color: late ? C.danger : C.muted, bold: late })])],
            [para([text(t.title, { bold: true })])],
            [para([text(who, { size: 19, color: C.muted })])],
            [para([statusRun(t, now)])],
          ]);
        }))
      : empty('Không có deadline nào cần chú ý trong kỳ này.')
  );

  // 4. Việc theo từng thành viên
  const MB = [2300, 4066, 1700, 1800];
  const withTasks = members.filter((m) => m.tasks.length > 0);
  const idle = members.filter((m) => m.tasks.length === 0 && m.overdueBefore.length === 0);
  body.push(sectionTitle('Việc theo thành viên'));
  if (withTasks.length > 0) {
    body.push(
      table(MB, [input.period === 'DAY' ? 'Giờ' : 'Thời gian', 'Công việc', 'Loại', 'Trạng thái'], withTasks.flatMap((m) => {
        const done = m.tasks.filter((t) => t.status === 'DONE').length;
        const late = m.tasks.filter((t) => isLate(t, now)).length + m.overdueBefore.length;
        const note = `${m.tasks.length} việc · ${done} xong${late ? ` · ${late} trễ` : ''}`;
        const sorted = [...m.tasks].sort((a, b) => ((a.start_at ?? a.due_at)?.getTime() ?? 0) - ((b.start_at ?? b.due_at)?.getTime() ?? 0));
        return [
          band(m.name, note, late ? C.danger : C.muted),
          ...sorted.map((t) =>
            row(MB, [
              [para([text(whenText(t), { size: 19, color: C.muted })])],
              [para([text(t.title, { bold: t.status !== 'DONE', color: t.status === 'DONE' ? C.muted : C.ink })])],
              [para([text(TASK_TYPE_LABEL[t.type as keyof typeof TASK_TYPE_LABEL] ?? 'Công việc', { size: 18, color: C.muted })])],
              [para([statusRun(t, now)])],
            ])
          ),
        ];
      }))
    );
  } else {
    body.push(empty('Chưa có việc nào được xếp lịch trong kỳ này.'));
  }
  if (idle.length > 0) {
    body.push(para([text('Không có việc trong kỳ: ', { size: 18, color: C.muted, bold: true }), text(idle.map((m) => m.name).join(', '), { size: 18, color: C.muted })], { before: 160 }));
  }

  // 5a. KPI
  if (input.kpis.length > 0) {
    const KP = [3966, 2000, 1300, 1300, 1300];
    body.push(sectionTitle(input.period === 'DAY' ? 'KPI tháng này' : 'KPI tuần / tháng này'));
    body.push(
      new Table({
        width: { size: PAGE_W, type: WidthType.DXA },
        columnWidths: KP,
        layout: TableLayoutType.FIXED,
        borders: NO_BORDERS,
        rows: [
          new TableRow({
            tableHeader: true,
            children: ['Hạng mục', 'Phụ trách', 'Mục tiêu', 'Thực tế', 'Đạt'].map((h, i) =>
              cell([para([text(h, { size: 17, bold: true, color: C.muted })], { align: i >= 2 ? AlignmentType.RIGHT : undefined })], { width: KP[i] })
            ),
          }),
          ...input.kpis.map((k) => {
            const pct = k.target && k.actual !== null ? Math.round((k.actual / k.target) * 100) : null;
            const unit = k.unit ? ` ${k.unit}` : '';
            const right = (v: string, o: Parameters<typeof text>[1] = {}) => [para([text(v, { size: 19, ...o })], { align: AlignmentType.RIGHT })];
            return new TableRow({
              cantSplit: true,
              children: [
                cell([para([text(k.name), ...(k.weekly ? [text('  tuần', { size: 16, color: C.faint })] : [])])], { width: KP[0] }),
                cell([para([text(k.owner ?? '—', { size: 19, color: C.muted })])], { width: KP[1] }),
                cell(right(k.target !== null ? fmtNum(k.target) + unit : '—', { color: C.muted }), { width: KP[2] }),
                cell(right(k.actual !== null ? fmtNum(k.actual) + unit : '—'), { width: KP[3] }),
                cell(right(pct !== null ? `${pct}%` : '—', { bold: true, color: pct === null ? C.muted : pct >= 100 ? STATUS.DONE.color : pct >= 70 ? STATUS.REVIEW.color : C.danger }), { width: KP[4] }),
              ],
            });
          }),
        ],
      })
    );
  }

  // 5b. Chiến dịch đang chạy
  if (input.campaigns.length > 0) {
    const CP = [4166, 2300, 1600, 1800];
    body.push(sectionTitle('Chiến dịch trong kỳ'));
    body.push(
      table(CP, ['Chiến dịch', 'Thời gian', 'Trạng thái', 'Phụ trách'], input.campaigns.map((c) =>
        row(CP, [
          [para([text(c.name, { bold: true })])],
          [para([text(`${c.start ? ddmm(c.start) : '…'} – ${c.end ? ddmmyyyy(c.end) : '…'}`, { size: 19, color: C.muted })])],
          [para([text(CAMPAIGN_STATUS[c.status] ?? c.status, { size: 18 })])],
          [para([text(c.owner ?? '—', { size: 19, color: C.muted })])],
        ])
      ))
    );
  }

  const footerNote = `Tạo tự động từ LightHuman lúc ${hhmm(now)} ngày ${ddmmyyyy(now)}. Tài liệu chỉ gồm tên việc, thời gian, trạng thái, KPI và chiến dịch.`;

  const doc = new Document({
    creator: 'LightHuman',
    title: `Báo cáo công việc team — ${periodTitle}`,
    styles: { default: { document: { run: { font: FONT, size: 20, color: C.ink } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1020, bottom: 1020, left: 1020, right: 1020 } } },
        footers: { default: new Footer({ children: [para([text(footerNote, { size: 15, color: C.faint })])] }) },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc);
};
