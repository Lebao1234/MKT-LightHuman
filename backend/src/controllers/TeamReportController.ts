import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/db';
import { AuthRequest } from '../middlewares/auth';
import { badRequest, notFound } from '../helpers/http';
import { DAY_MS, vnMidnight, vnParts, vnWeekStart } from '../helpers/vnTime';
import { brandedQrDataUrl, brandedQrPng } from '../helpers/brandedQr';
import { buildTeamReportDocx, type TeamMember, type TeamTask } from '../helpers/teamReportDoc';
import type { CreateTeamReportInput } from '../schemas/teamReport';

/* ==========================================================================
   QR BÁO CÁO CÔNG VIỆC TEAM (chỉ admin tạo)
   --------------------------------------------------------------------------
   Admin chọn một ngày hoặc một tuần → tạo mã QR. Quét mã → file DOCX tổng
   quan việc của cả team trong kỳ đó: deadline cần chú ý, việc từng thành
   viên, KPI, chiến dịch. Dữ liệu tính lúc quét nên luôn mới nhất.
   Link mở được không cần đăng nhập → mã ngẫu nhiên 128 bit, thu hồi được,
   không trả link qua API (chỉ có trong ảnh QR).
   ========================================================================== */

const OPEN = ['TODO', 'IN_PROGRESS', 'REVIEW'] as const;
const OPEN_CAMPAIGN = ['PLANNED', 'ACTIVE', 'PAUSED', 'PENDING_REVIEW'] as const;

const publicBase = (req: Request) => process.env.PUBLIC_API_URL?.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
const reportUrl = (req: Request, token: string) => `${publicBase(req)}/api/public/team-report/${token}`;

/** 'YYYY-MM-DD' (giờ VN) → 0h đầu kỳ: chính ngày đó, hoặc thứ Hai của tuần chứa ngày đó. */
const periodStart = (period: 'DAY' | 'WEEK', ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  const day = vnMidnight(y, m - 1, d);
  return period === 'DAY' ? day : vnWeekStart(new Date(day.getTime() + 12 * 3600_000));
};

const periodDays = (period: 'DAY' | 'WEEK') => (period === 'DAY' ? 1 : 7);

// ─── Gom dữ liệu kỳ báo cáo ──────────────────────────────────────────────────

const taskSelect = {
  id: true, title: true, type: true, status: true, all_day: true,
  start_at: true, end_at: true, due_at: true, owner_id: true, assignee_id: true,
} satisfies Prisma.TaskSelect;

const toTeamTask = (t: Prisma.TaskGetPayload<{ select: typeof taskSelect }>): TeamTask => ({
  id: t.id, title: t.title, type: t.type, status: t.status, all_day: t.all_day,
  start_at: t.start_at, end_at: t.end_at, due_at: t.due_at,
});

const loadReport = async (period: 'DAY' | 'WEEK', start: Date) => {
  const end = new Date(start.getTime() + periodDays(period) * DAY_MS - 1);

  const inPeriod: Prisma.TaskWhereInput = {
    OR: [
      { start_at: { gte: start, lte: end } },
      { due_at: { gte: start, lte: end } },
      { AND: [{ start_at: { lt: start } }, { end_at: { gte: start } }] },
    ],
  };

  // KPI: kỳ tháng chứa ngày đầu kỳ; báo cáo tuần thêm KPI tuần của chính tuần đó
  const { y, m } = vnParts(start);
  const monthStartUtc = new Date(Date.UTC(y, m, 1)); // cột @db.Date lưu ngày thuần
  const ws = vnParts(vnWeekStart(start)); // thứ Hai có thể rơi vào tháng trước
  const weekStartUtc = new Date(Date.UTC(ws.y, ws.m, ws.d));

  const [users, tasks, overdue, kpis, campaigns] = await Promise.all([
    prisma.user.findMany({ where: { approved: true }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: 'asc' } }),
    prisma.task.findMany({ where: { AND: [inPeriod, { status: { not: 'CANCELLED' } }] }, select: taskSelect, take: 2000 }),
    prisma.task.findMany({
      where: {
        AND: [
          { status: { in: [...OPEN] } },
          { OR: [{ due_at: { lt: start } }, { due_at: null, start_at: { lt: start }, OR: [{ end_at: null }, { end_at: { lt: start } }] }] },
        ],
      },
      select: taskSelect,
      take: 500,
    }),
    prisma.kpi.findMany({
      where: {
        OR: [
          { period_type: 'MONTH', month: monthStartUtc },
          ...(period === 'WEEK' ? [{ period_type: 'WEEK' as const, month: weekStartUtc }] : []),
        ],
      },
      select: { name: true, target: true, actual: true, unit: true, period_type: true, owner: { select: { name: true } } },
      orderBy: [{ period_type: 'asc' }, { sort_order: 'asc' }],
      take: 60,
    }),
    prisma.campaign.findMany({
      where: {
        status: { in: [...OPEN_CAMPAIGN] },
        AND: [{ OR: [{ start_date: null }, { start_date: { lte: end } }] }, { OR: [{ end_date: null }, { end_date: { gte: start } }] }],
      },
      select: { name: true, status: true, start_date: true, end_date: true, owner: { select: { name: true } } },
      orderBy: { start_date: 'asc' },
      take: 30,
    }),
  ]);

  // Người làm = người được giao, không có thì người tạo
  const doerOf = (t: { assignee_id: number | null; owner_id: number }) => t.assignee_id ?? t.owner_id;
  const byUser = new Map<number, TeamMember>();
  for (const u of users) byUser.set(u.id, { id: u.id, name: u.name || u.email, tasks: [], overdueBefore: [] });
  for (const t of tasks) byUser.get(doerOf(t))?.tasks.push(toTeamTask(t));
  for (const t of overdue) byUser.get(doerOf(t))?.overdueBefore.push(toTeamTask(t));

  // Admin không có việc thì không liệt kê (thường chỉ quản trị hệ thống)
  const adminIds = new Set(users.filter((u) => u.role === 'admin').map((u) => u.id));
  const members = [...byUser.values()]
    .filter((mb) => !adminIds.has(mb.id) || mb.tasks.length > 0 || mb.overdueBefore.length > 0)
    .sort((a, b) => b.tasks.length - a.tasks.length || a.name.localeCompare(b.name, 'vi'));

  return {
    start,
    members,
    kpis: kpis.map((k) => ({
      name: k.name,
      owner: k.owner?.name ?? null,
      target: k.target !== null ? Number(k.target) : null,
      actual: k.actual !== null ? Number(k.actual) : null,
      unit: k.unit,
      weekly: k.period_type === 'WEEK',
    })),
    campaigns: campaigns.map((c) => ({ name: c.name, status: c.status, start: c.start_date, end: c.end_date, owner: c.owner?.name ?? null })),
  };
};

// ─── API admin ───────────────────────────────────────────────────────────────

type ShareRow = Prisma.TeamReportShareGetPayload<{ include: { creator: { select: { name: true; email: true } } } }>;

const present = async (req: Request, s: ShareRow) => ({
  id: s.id,
  period: s.period,
  start_date: s.start_date,
  end_date: new Date(s.start_date.getTime() + (periodDays(s.period) - 1) * DAY_MS),
  created_at: s.created_at,
  created_by: s.creator ? s.creator.name || s.creator.email : null,
  revoked: s.revoked_at !== null,
  // Đã thu hồi thì không cần ảnh QR nữa
  qr: s.revoked_at ? null : await brandedQrDataUrl(reportUrl(req, s.token)),
});

const creatorInclude = { creator: { select: { name: true, email: true } } } as const;

/** GET /team-reports — các mã QR báo cáo team đã tạo (mới nhất trước) */
export const list = async (req: AuthRequest, res: Response) => {
  const rows = await prisma.teamReportShare.findMany({ include: creatorInclude, orderBy: { created_at: 'desc' }, take: 60 });
  res.json(await Promise.all(rows.map((r) => present(req, r))));
};

/** POST /team-reports — tạo mã QR cho một ngày / một tuần */
export const create = async (req: AuthRequest, res: Response) => {
  const { period, date } = req.body as CreateTeamReportInput;
  const start = periodStart(period, date);
  if (Number.isNaN(start.getTime())) throw badRequest('Ngày không hợp lệ.');

  const row = await prisma.teamReportShare.create({
    data: { token: randomBytes(16).toString('hex'), period, start_date: start, created_by: req.user!.id },
    include: creatorInclude,
  });
  res.status(201).json(await present(req, row));
};

/** DELETE /team-reports/:id — thu hồi: link trong QR trả 404 */
export const revoke = async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw notFound();
  const found = await prisma.teamReportShare.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw notFound('Không tìm thấy mã QR.');
  const row = await prisma.teamReportShare.update({ where: { id }, data: { revoked_at: new Date() }, include: creatorInclude });
  res.json(await present(req, row));
};

/** GET /team-reports/preview?period=&date= — số liệu kỳ báo cáo để admin xem trước khi tạo */
export const preview = async (req: AuthRequest, res: Response) => {
  const period = req.query.period === 'WEEK' ? 'WEEK' : 'DAY';
  const date = String(req.query.date ?? '');
  const start = periodStart(period, date);
  if (Number.isNaN(start.getTime())) throw badRequest('Ngày không hợp lệ.');
  const r = await loadReport(period, start);
  const now = Date.now();
  const late = (t: TeamTask) => {
    const d = t.due_at ?? t.end_at ?? t.start_at;
    return t.status !== 'DONE' && t.status !== 'CANCELLED' && d !== null && d.getTime() < now;
  };
  res.json({
    period,
    start_date: start,
    end_date: new Date(start.getTime() + (periodDays(period) - 1) * DAY_MS),
    members: r.members.map((m) => ({
      id: m.id,
      name: m.name,
      total: m.tasks.length,
      done: m.tasks.filter((t) => t.status === 'DONE').length,
      late: m.tasks.filter(late).length + m.overdueBefore.length,
    })),
    kpis: r.kpis.length,
    campaigns: r.campaigns.length,
  });
};

// ─── Công khai (quét QR) ────────────────────────────────────────────────────

const invalidPage = (res: Response) =>
  res
    .status(404)
    .setHeader('Cache-Control', 'no-store')
    .type('html')
    .send(
      '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta name="robots" content="noindex"><title>Mã QR không còn hiệu lực</title></head>' +
        '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#202020;line-height:1.5">' +
        '<h1 style="font-size:1.25rem">Mã QR không còn hiệu lực</h1>' +
        '<p>Mã báo cáo này đã bị thu hồi. Hãy xin quản trị viên mã QR mới nhất.</p></body></html>'
    );

/** GET /api/public/team-report/:token — DOCX báo cáo team, không cần đăng nhập */
export const publicReport = async (req: Request, res: Response) => {
  const token = String(req.params.token ?? '');
  if (!/^[a-f0-9]{32}$/.test(token)) return invalidPage(res);

  const share = await prisma.teamReportShare.findUnique({ where: { token }, select: { period: true, start_date: true, revoked_at: true } });
  if (!share || share.revoked_at) return invalidPage(res);

  const data = await loadReport(share.period, share.start_date);
  const buffer = await buildTeamReportDocx({ period: share.period, qrPng: await brandedQrPng(reportUrl(req, token)), ...data });

  const ymd = new Date(share.start_date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  const label = share.period === 'DAY' ? `ngay-${ymd}` : `tuan-${ymd}`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `inline; filename="bao-cao-team-${label}.docx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.send(buffer);
};
