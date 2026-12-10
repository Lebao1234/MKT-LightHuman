import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import QRCode from 'qrcode';
import { prisma } from '../config/db';
import { AuthRequest } from '../middlewares/auth';
import { notFound } from '../helpers/http';
import { DAY_MS, vnWeekStart } from '../helpers/vnTime';
import { buildWeeklyTaskDocx, type WeeklyDocTask } from '../helpers/weeklyTaskDoc';

/* ==========================================================================
   QR "LỊCH CÔNG VIỆC TUẦN"
   --------------------------------------------------------------------------
   Mỗi tài khoản có sẵn một mã bí mật (users.task_share_token, DB tự sinh khi
   tạo user). QR chứa đường dẫn
   công khai /api/public/task-week/{mã}; ai quét cũng tải được file DOCX việc
   trong tuần hiện tại của người đó, không cần đăng nhập.

   Vì mở được không cần đăng nhập:
     • mã 192 bit ngẫu nhiên, không đoán được; tạo lại = QR cũ hết hiệu lực;
     • file chỉ có tên việc, thời gian, loại, trạng thái (không mô tả / ghi chú);
     • tài khoản chưa duyệt hoặc mã đã tạo lại → 404, không lộ lý do.
   ========================================================================== */

const OPEN = ['TODO', 'IN_PROGRESS', 'REVIEW'] as const;

// Cùng dạng với default của DB: 32 ký tự hex (128 bit ngẫu nhiên)
const newToken = () => randomBytes(16).toString('hex');

/** Gốc URL công khai của API. Ưu tiên PUBLIC_API_URL (đặt khi chạy sau proxy / tên miền riêng). */
const publicBase = (req: Request) =>
  (process.env.PUBLIC_API_URL?.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`);

const shareUrl = (req: Request, token: string) => `${publicBase(req)}/api/public/task-week/${token}`;

const qrPng = (url: string) => QRCode.toBuffer(url, { type: 'png', width: 360, margin: 1, errorCorrectionLevel: 'M' });

const shareInfo = async (req: Request, token: string) => {
  const url = shareUrl(req, token);
  const qr = await QRCode.toDataURL(url, { width: 360, margin: 1, errorCorrectionLevel: 'M' });
  return { url, qr };
};

/** Mã của user; tài khoản cũ nào lỡ chưa có (null) thì sinh luôn. */
const ensureToken = async (userId: number): Promise<string> => {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { task_share_token: true } });
  if (me?.task_share_token) return me.task_share_token;
  const token = newToken();
  await prisma.user.update({ where: { id: userId }, data: { task_share_token: token } });
  return token;
};

// ─── Lấy dữ liệu tuần ────────────────────────────────────────────────────────

const taskSelect = {
  id: true, title: true, type: true, status: true, all_day: true,
  start_at: true, end_at: true, due_at: true, location: true,
  owner_id: true, assignee_id: true,
} satisfies Prisma.TaskSelect;

type Row = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

const toDocTask = (userId: number) => (t: Row): WeeklyDocTask => ({
  id: t.id,
  title: t.title,
  type: t.type,
  status: t.status,
  all_day: t.all_day,
  start_at: t.start_at,
  end_at: t.end_at,
  due_at: t.due_at,
  location: t.location,
  collaborating: !(t.assignee_id === userId || (t.assignee_id === null && t.owner_id === userId)),
});

/** Việc trong tuần (đã gồm việc phối hợp) + việc của chính người này còn tồn từ trước. */
const loadWeek = async (userId: number, weekOffset = 0) => {
  const user = { id: userId };
  const now = new Date();
  const weekStart = new Date(vnWeekStart(now).getTime() + weekOffset * 7 * DAY_MS);
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS - 1);

  const mine: Prisma.TaskWhereInput = { OR: [{ assignee_id: user.id }, { owner_id: user.id, assignee_id: null }] };
  const involved: Prisma.TaskWhereInput = { OR: [...(mine.OR as Prisma.TaskWhereInput[]), { collaborators: { some: { user_id: user.id } } }] };
  const inWeek: Prisma.TaskWhereInput = {
    OR: [
      { start_at: { gte: weekStart, lte: weekEnd } },
      { due_at: { gte: weekStart, lte: weekEnd } },
      { AND: [{ start_at: { lt: weekStart } }, { end_at: { gte: weekStart } }] },
    ],
  };

  const [tasks, carried] = await Promise.all([
    prisma.task.findMany({
      where: { AND: [involved, inWeek, { status: { not: 'CANCELLED' } }] },
      select: taskSelect,
      orderBy: [{ start_at: 'asc' }, { due_at: 'asc' }],
      take: 300,
    }),
    // Việc của chính người này còn mở mà hạn đã qua trước tuần đang xem
    prisma.task.findMany({
      where: {
        AND: [
          mine,
          { status: { in: [...OPEN] } },
          {
            OR: [
              { due_at: { lt: weekStart } },
              { due_at: null, start_at: { lt: weekStart }, OR: [{ end_at: null }, { end_at: { lt: weekStart } }] },
            ],
          },
        ],
      },
      select: taskSelect,
      orderBy: [{ due_at: 'asc' }, { start_at: 'asc' }],
      take: 30,
    }),
  ]);

  return {
    now,
    weekStart,
    tasks: tasks.map(toDocTask(user.id)),
    carriedOver: carried.map(toDocTask(user.id)),
  };
};

const buildDocFor = async (user: { id: number; name: string | null; email: string; task_share_token: string | null }, req: Request, weekOffset = 0) => {
  const week = await loadWeek(user.id, weekOffset);
  const qr = user.task_share_token ? await qrPng(shareUrl(req, user.task_share_token)) : null;
  const buffer = await buildWeeklyTaskDocx({ personName: user.name || user.email, qrPng: qr, ...week });
  return { buffer, weekStart: week.weekStart };
};

const sendDocx = (res: Response, buffer: Buffer, personName: string, weekStart: Date, disposition: 'inline' | 'attachment') => {
  const ymd = new Date(weekStart.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  const ascii = `lich-cong-viec-tuan-${ymd}.docx`;
  const utf8 = encodeURIComponent(`Lịch công việc tuần ${ymd} - ${personName}.docx`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `${disposition}; filename="${ascii}"; filename*=UTF-8''${utf8}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.send(buffer);
};

const userSelect = { id: true, name: true, email: true, task_share_token: true } as const;

// ─── API cho chủ tài khoản (cần đăng nhập) ──────────────────────────────────

/** GET /tasks/share — link + ảnh QR của tôi */
export const getMine = async (req: AuthRequest, res: Response) => {
  res.json(await shareInfo(req, await ensureToken(req.user!.id)));
};

/** POST /tasks/share — tạo mã mới (QR cũ hết hiệu lực ngay) */
export const rotate = async (req: AuthRequest, res: Response) => {
  const token = newToken();
  await prisma.user.update({ where: { id: req.user!.id }, data: { task_share_token: token } });
  res.json(await shareInfo(req, token));
};

/** GET /tasks/share/docx?week=current|next — tự tải file của mình */
export const downloadMine = async (req: AuthRequest, res: Response) => {
  await ensureToken(req.user!.id);
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: userSelect });
  if (!user) throw notFound();
  const offset = req.query.week === 'next' ? 1 : 0;
  const { buffer, weekStart } = await buildDocFor(user, req, offset);
  sendDocx(res, buffer, user.name || user.email, weekStart, 'attachment');
};

// ─── Công khai (quét QR) ────────────────────────────────────────────────────

// Người quét QR mở bằng điện thoại: trả một trang chữ đơn giản thay vì JSON lỗi
const invalidQrPage = (res: Response) =>
  res
    .status(404)
    .setHeader('Cache-Control', 'no-store')
    .type('html')
    .send(
      '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta name="robots" content="noindex"><title>Mã QR không còn hiệu lực</title></head>' +
        '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#202020;line-height:1.5">' +
        '<h1 style="font-size:1.25rem">Mã QR không còn hiệu lực</h1>' +
        '<p>Người chia sẻ đã tạo mã mới, hoặc tài khoản không còn hoạt động. Hãy xin họ mã QR mới nhất.</p></body></html>'
    );

/** GET /api/public/task-week/:token — file DOCX tuần hiện tại, không cần đăng nhập */
export const publicWeek = async (req: Request, res: Response) => {
  const token = String(req.params.token ?? '');
  // Mã hợp lệ luôn 32 ký tự base64url; sai định dạng thì khỏi hỏi DB
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return invalidQrPage(res);

  const user = await prisma.user.findFirst({ where: { task_share_token: token, approved: true }, select: userSelect });
  if (!user) return invalidQrPage(res);

  const { buffer, weekStart } = await buildDocFor(user, req, 0);
  sendDocx(res, buffer, user.name || user.email, weekStart, 'inline');
};

// ─── Quản trị (chỉ admin) ───────────────────────────────────────────────────

/** GET /users/task-share — mọi tài khoản kèm link + ảnh QR (Cài đặt → Người dùng) */
export const listAll = async (req: AuthRequest, res: Response) => {
  // Tài khoản nào lỡ chưa có mã thì cấp luôn, để bảng không có ô trống
  const missing = await prisma.user.findMany({ where: { task_share_token: null }, select: { id: true } });
  for (const u of missing) {
    await prisma.user.update({ where: { id: u.id }, data: { task_share_token: newToken() } });
  }

  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, approved: true, avatar_url: true, task_share_token: true },
    orderBy: [{ approved: 'asc' }, { name: 'asc' }],
  });

  const rows = await Promise.all(
    users.map(async ({ task_share_token, ...u }) => ({ ...u, ...(await shareInfo(req, task_share_token as string)) }))
  );
  res.json(rows);
};

/** POST /users/:id/task-share — admin tạo lại mã cho một người (QR cũ hết hiệu lực) */
export const rotateFor = async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw notFound();
  const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw notFound('Không tìm thấy người dùng.');
  const token = newToken();
  await prisma.user.update({ where: { id }, data: { task_share_token: token } });
  res.json(await shareInfo(req, token));
};

/** GET /users/:id/task-share — chi tiết một người: tài khoản, QR, việc tuần này (admin) */
export const detailFor = async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw notFound('Không tìm thấy người dùng.');

  let user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, role: true, approved: true, avatar_url: true, permissions: true, task_share_token: true },
  });
  if (!user) throw notFound('Không tìm thấy người dùng.');
  if (!user.task_share_token) {
    user = { ...user, task_share_token: newToken() };
    await prisma.user.update({ where: { id }, data: { task_share_token: user.task_share_token } });
  }

  const offset = req.query.week === 'next' ? 1 : 0;
  const [{ task_share_token, ...account }, week] = [user, await loadWeek(id, offset)];
  res.json({
    ...account,
    ...(await shareInfo(req, task_share_token as string)),
    week: { start: week.weekStart, tasks: week.tasks, carried_over: week.carriedOver },
  });
};
