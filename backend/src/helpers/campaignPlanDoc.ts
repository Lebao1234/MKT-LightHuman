import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { BRAND_LOGO_RATIO, brandLogoPng } from './brandedQr';
import type { CampaignPlanData, CampaignPlanTask } from '../templates/qr/campaignPlanPage';
import {
  CAMPAIGN_STATUS, DAY_MS, POST_STATUS, POST_TYPE, SHORT_WEEKDAY, TASK_STATUS,
  ddmm, ddmmyyyy, hhmm, postStage, weekdayIdx,
} from '../templates/qr/format';

/* ==========================================================================
   FILE DOCX "KẾ HOẠCH CHIẾN DỊCH" (nút "Tải file Word" trên trang QR)
   Cùng nội dung và thứ tự với trang HTML (templates/qr/campaignPlanPage.ts),
   cùng khổ A5 và hệ màu với file báo cáo team (teamReportDoc.ts).
   Không có ngân sách / đã chi — link QR là công khai.
   ========================================================================== */

const SANS = 'Arial';
const SERIF = 'Georgia';
const C = {
  navy: '13294B', gold: '9A7413', muted: '5B6472', faint: '8F96A3', line: 'D9DEE7',
  late: 'B42318', done: '12805C', doing: '2F5FAD', review: 'A86E0B',
};

// A5, lề 1,2 cm
const PAGE = { width: 8391, height: 11906, margin: 680 };
const W = PAGE.width - PAGE.margin * 2;

type RunOpts = { size?: number; bold?: boolean; color?: string; font?: string };
const t = (value: string, o: RunOpts = {}) =>
  new TextRun({ text: value, font: o.font ?? SANS, size: o.size ?? 19, bold: o.bold, color: o.color ?? C.navy });
type Align = (typeof AlignmentType)[keyof typeof AlignmentType];
const p = (runs: TextRun[], o: { before?: number; after?: number; align?: Align } = {}) =>
  new Paragraph({ children: runs, spacing: { before: o.before ?? 0, after: o.after ?? 0, line: 264 }, alignment: o.align });

const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const HAIR = { style: BorderStyle.SINGLE, size: 4, color: C.line };

const cell = (children: Paragraph[], width: number) =>
  new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 70, bottom: 70, left: 90, right: 90 },
    borders: { top: NONE, left: NONE, right: NONE, bottom: HAIR },
  });
const grid = (cols: number[], rows: TableRow[]) =>
  new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED, borders: NO_BORDERS, rows });
const headRow = (cols: number[], labels: string[], rightFrom = Infinity) =>
  new TableRow({
    tableHeader: true,
    children: labels.map((h, i) => cell([p([t(h, { size: 15, color: C.faint })], { align: i >= rightFrom ? AlignmentType.RIGHT : undefined })], cols[i])),
  });
const section = (title: string) =>
  new Paragraph({
    spacing: { before: 340, after: 120 },
    keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.gold, space: 3 } },
    children: [t(title, { font: SERIF, size: 26, bold: true })],
  });

const STAGE_COLOR = { done: C.done, ready: C.gold, doing: C.doing, idle: C.muted, off: C.faint } as const;

const deadlineOf = (x: CampaignPlanTask) => x.due_at ?? x.end_at ?? x.start_at;

export const buildCampaignPlanDocx = async (data: CampaignPlanData): Promise<Buffer> => {
  const now = data.now ?? new Date();
  const c = data.campaign;
  const body: (Paragraph | Table)[] = [];

  // 1. Đầu trang
  body.push(
    new Paragraph({
      spacing: { after: 200 },
      children: [new ImageRun({ type: 'png', data: brandLogoPng(), transformation: { width: 104, height: Math.round(104 / BRAND_LOGO_RATIO) } })],
    }),
    p([t(c.code ? `Kế hoạch chiến dịch ${c.code}` : 'Kế hoạch chiến dịch', { size: 16, color: C.gold, bold: true })], { after: 40 }),
    p([t(c.name, { font: SERIF, size: 36, bold: true })], { after: 100 }),
    p([t(CAMPAIGN_STATUS[c.status] ?? c.status, { size: 17, bold: true, color: C.doing })], { after: 120 }),
  );
  const facts: Array<[string, string]> = [
    ['Thời gian', `${c.start_date ? ddmmyyyy(c.start_date) : 'Chưa đặt'} – ${c.end_date ? ddmmyyyy(c.end_date) : '…'}`],
    ...(c.category ? [['Hạng mục', c.category] as [string, string]] : []),
    ...(c.channels_note ? [['Kênh', c.channels_note] as [string, string]] : []),
    ...(c.owner ? [['Phụ trách', c.owner] as [string, string]] : []),
  ];
  for (const [k, v] of facts) body.push(p([t(`${k}: `, { color: C.muted }), t(v)], { after: 30 }));
  body.push(p([t(`Số liệu lúc ${hhmm(now)} ngày ${ddmmyyyy(now)}.`, { size: 15, color: C.faint })], { before: 80 }));

  // 2. Mục tiêu
  if (c.objective?.trim()) {
    body.push(section('Mục tiêu'));
    for (const line of c.objective.trim().split(/\r?\n/)) body.push(p([t(line)], { after: 40 }));
  }

  // 3. Tiến độ
  const live = data.posts.filter((x) => postStage(x.status) !== 'off');
  const published = live.filter((x) => postStage(x.status) === 'done').length;
  const tasks = data.tasks.filter((x) => x.status !== 'CANCELLED');
  const done = tasks.filter((x) => x.status === 'DONE').length;
  const open = tasks
    .filter((x) => x.status !== 'DONE')
    .sort((a, b) => (deadlineOf(a)?.getTime() ?? Infinity) - (deadlineOf(b)?.getTime() ?? Infinity));
  const isLate = (x: CampaignPlanTask) => { const d = deadlineOf(x); return d !== null && d.getTime() < now.getTime(); };
  const late = open.filter(isLate).length;

  body.push(section('Tiến độ'));
  body.push(p([t(`Đã đăng ${published}/${live.length} bài. `, { bold: true, color: C.done }), t(`Việc chuẩn bị xong ${done}/${tasks.length}`), ...(late ? [t(`, ${late} việc trễ hạn.`, { bold: true, color: C.late })] : [t('.')])]));

  // 4. Lịch đăng bài
  body.push(section('Lịch đăng bài'));
  const posts = [...data.posts].sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
  if (posts.length === 0) {
    body.push(p([t('Chiến dịch chưa có bài đăng nào.', { color: C.muted })]));
  } else {
    const PC = [1250, W - 1250 - 1350, 1350];
    body.push(grid(PC, [
      headRow(PC, ['Ngày', 'Bài đăng', 'Trạng thái'], 2),
      ...posts.map((x) => new TableRow({
        cantSplit: true,
        children: [
          cell([p([t(x.date ? `${SHORT_WEEKDAY[weekdayIdx(x.date)]} ${ddmm(x.date)}` : 'Chưa có', { size: 16, color: C.muted })])], PC[0]),
          cell([
            p([t(x.title, { bold: true })]),
            p([t([POST_TYPE[x.type] ?? x.type, x.channels.join(', '), x.people.join(', ')].filter(Boolean).join('. '), { size: 15, color: C.muted })]),
          ], PC[1]),
          cell([p([t(POST_STATUS[x.status] ?? x.status, { size: 16, bold: true, color: STAGE_COLOR[postStage(x.status)] })], { align: AlignmentType.RIGHT })], PC[2]),
        ],
      })),
    ]));
  }

  // 5. Việc chuẩn bị còn lại
  if (tasks.length > 0) {
    body.push(section('Việc chuẩn bị còn lại'));
    if (open.length === 0) {
      body.push(p([t('Tất cả việc chuẩn bị đã xong.', { color: C.muted })]));
    } else {
      const TC = [1100, W - 1100 - 1350, 1350];
      body.push(grid(TC, [
        headRow(TC, ['Hạn', 'Việc', 'Tình trạng'], 2),
        ...open.slice(0, 60).map((x) => {
          const d = deadlineOf(x);
          const days = d && isLate(x) ? Math.floor((now.getTime() - d.getTime()) / DAY_MS) : 0;
          const state = isLate(x) ? (days >= 1 ? `Trễ ${days} ngày` : 'Trễ hạn') : TASK_STATUS[x.status] ?? x.status;
          const color = isLate(x) ? C.late : x.status === 'IN_PROGRESS' ? C.doing : x.status === 'REVIEW' ? C.review : C.muted;
          return new TableRow({
            cantSplit: true,
            children: [
              cell([p([t(d ? ddmm(d) : '—', { size: 16, color: isLate(x) ? C.late : C.muted })])], TC[0]),
              cell([p([t(x.title)]), ...(x.who ? [p([t(x.who, { size: 15, color: C.muted })])] : [])], TC[1]),
              cell([p([t(state, { size: 16, bold: true, color })], { align: AlignmentType.RIGHT })], TC[2]),
            ],
          });
        }),
      ]));
    }
  }

  const doc = new Document({
    creator: 'LightHuman',
    title: `Kế hoạch chiến dịch — ${c.name}`,
    styles: { default: { document: { run: { font: SANS, size: 19, color: C.navy } } } },
    sections: [{
      properties: {
        page: {
          size: { width: PAGE.width, height: PAGE.height },
          margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin, footer: 340 },
        },
      },
      footers: {
        default: new Footer({ children: [p([t('LightHuman, kế hoạch tạo tự động từ hệ thống nội bộ, không gồm ngân sách.', { size: 13, color: C.faint })])] }),
      },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
};
