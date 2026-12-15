import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/db';
import { AuthRequest } from '../middlewares/auth';
import { badRequest, notFound } from '../helpers/http';
import { parseId } from '../helpers/parseId';
import { brandedQrDataUrl, qrDayLabel } from '../helpers/brandedQr';
import { buildCampaignPlanDocx } from '../helpers/campaignPlanDoc';
import { isShareToken, newShareToken, publicBase, sendDocx, sendHtml, sendInvalidQrPage, wantsDocx } from '../helpers/publicQr';
import { cleanFileNameForStorage } from '../helpers/fileUtils';
import { renderCampaignPlanPage, type CampaignPlanData } from '../templates/qr/campaignPlanPage';

/* ==========================================================================
   QR KẾ HOẠCH CHIẾN DỊCH (admin / leader tạo — chặn ở route)
   --------------------------------------------------------------------------
   Mỗi chiến dịch có thể có nhiều mã (phát cho từng nhóm, thu hồi riêng).
   Quét mã → trang kế hoạch (kèm nút tải file Word). Số liệu tính lúc quét.
   Trang công khai nên KHÔNG có ngân sách / đã chi, link tài liệu nội bộ, ghi
   chú trao đổi.
   ========================================================================== */

const planUrl = (req: Request, token: string) => `${publicBase(req)}/api/public/campaign-plan/${token}`;

const creatorInclude = { creator: { select: { name: true, email: true } } } as const;
type ShareRow = Prisma.CampaignPlanShareGetPayload<{ include: typeof creatorInclude }>;

const present = async (req: Request, s: ShareRow) => ({
  id: s.id,
  campaign_id: s.campaign_id,
  created_at: s.created_at,
  created_by: s.creator ? s.creator.name || s.creator.email : null,
  revoked: s.revoked_at !== null,
  qr: s.revoked_at ? null : await brandedQrDataUrl(planUrl(req, s.token), qrDayLabel(s.created_at)),
});

const campaignIdParam = (req: Request) => {
  const id = parseId(req.params.id);
  if (id === null) throw badRequest('ID chiến dịch không hợp lệ.');
  return id;
};

/** GET /campaigns/:id/plan-shares — các mã QR của một chiến dịch (mới nhất trước) */
export const list = async (req: AuthRequest, res: Response) => {
  const campaignId = campaignIdParam(req);
  const rows = await prisma.campaignPlanShare.findMany({
    where: { campaign_id: campaignId },
    include: creatorInclude,
    orderBy: { created_at: 'desc' },
    take: 30,
  });
  res.json(await Promise.all(rows.map((r) => present(req, r))));
};

/** POST /campaigns/:id/plan-shares — tạo mã QR mới */
export const create = async (req: AuthRequest, res: Response) => {
  const campaignId = campaignIdParam(req);
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true } });
  if (!campaign) throw notFound('Không tìm thấy chiến dịch.');

  const row = await prisma.campaignPlanShare.create({
    data: { token: newShareToken(), campaign_id: campaignId, created_by: req.user!.id },
    include: creatorInclude,
  });
  res.status(201).json(await present(req, row));
};

/** DELETE /campaign-plan-shares/:id — thu hồi: link trong QR trả 404 */
export const revoke = async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) throw notFound('Không tìm thấy mã QR.');
  const found = await prisma.campaignPlanShare.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw notFound('Không tìm thấy mã QR.');
  const row = await prisma.campaignPlanShare.update({ where: { id }, data: { revoked_at: new Date() }, include: creatorInclude });
  res.json(await present(req, row));
};

// ─── Công khai (quét QR) ────────────────────────────────────────────────────

// Trang công khai: KHÔNG hiện email khi tài khoản chưa đặt tên
const userName = (u: { name: string | null; email: string } | null) => (u ? u.name?.trim() || 'Thành viên chưa đặt tên' : null);

const loadPlan = async (campaignId: number): Promise<CampaignPlanData | null> => {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: {
      code: true, name: true, status: true, category: true, channels_note: true, objective: true,
      start_date: true, end_date: true, owner: { select: { name: true, email: true } },
    },
  });
  if (!campaign) return null;

  const [posts, tasks] = await Promise.all([
    prisma.post.findMany({
      where: { campaign_id: campaignId },
      select: {
        title: true, type: true, status: true, scheduled_at: true, published_at: true,
        channel: { select: { name: true } },
        channels: { select: { channel: { select: { name: true } } } },
        assignees: { select: { user: { select: { name: true, email: true } } } },
        owner: { select: { name: true, email: true } },
      },
      take: 300,
    }),
    prisma.task.findMany({
      where: { OR: [{ campaign_id: campaignId }, { post: { campaign_id: campaignId } }] },
      select: {
        title: true, status: true, all_day: true, start_at: true, end_at: true, due_at: true,
        assignee: { select: { name: true, email: true } },
        owner: { select: { name: true, email: true } },
      },
      take: 500,
    }),
  ]);

  return {
    campaign: { ...campaign, owner: userName(campaign.owner) },
    posts: posts.map((p) => {
      const channels = p.channels.map((c) => c.channel.name);
      const people = p.assignees.map((a) => userName(a.user)!).filter(Boolean);
      return {
        title: p.title,
        type: p.type,
        status: p.status,
        date: p.published_at ?? p.scheduled_at,
        channels: channels.length ? channels : p.channel ? [p.channel.name] : [],
        people: people.length ? people : p.owner ? [userName(p.owner)!] : [],
      };
    }),
    tasks: tasks.map((t) => ({
      title: t.title,
      status: t.status,
      all_day: t.all_day,
      start_at: t.start_at,
      end_at: t.end_at,
      due_at: t.due_at,
      who: userName(t.assignee ?? t.owner),
    })),
  };
};

/**
 * GET /api/public/campaign-plan/:token — không cần đăng nhập.
 * Mặc định trả trang web; ?format=docx trả file Word.
 */
export const publicPlan = async (req: Request, res: Response) => {
  const token = String(req.params.token ?? '');
  if (!isShareToken(token)) return sendInvalidQrPage(res);

  const share = await prisma.campaignPlanShare.findUnique({ where: { token }, select: { campaign_id: true, revoked_at: true } });
  if (!share || share.revoked_at) return sendInvalidQrPage(res);

  const data = await loadPlan(share.campaign_id);
  if (!data) return sendInvalidQrPage(res);

  if (!wantsDocx(req)) return sendHtml(res, renderCampaignPlanPage(data, '?format=docx'));

  const slug = cleanFileNameForStorage(data.campaign.code || data.campaign.name).toLowerCase().slice(0, 60);
  sendDocx(res, await buildCampaignPlanDocx(data), `ke-hoach-${slug}.docx`);
};
