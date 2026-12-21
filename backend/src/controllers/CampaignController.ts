import { randomUUID } from 'crypto';
import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { formatPaginated } from '../helpers/pagination';
import { badRequest, forbidden, HttpError, notFound } from '../helpers/http';
import { assertCanEditCampaign, hasAnyPermission, isManager, isManagerOrOwner } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import type { CreateCampaignInput, ListCampaignsQuery, UpdateCampaignInput } from '../schemas/media';
import type { BulkIdsInput } from '../schemas/common';
import { runBulkDelete } from '../helpers/bulk';
import { emailUsers, formatVnDateTime, type EmailRow } from '../helpers/mailer';
import { sendRealtimeNotification } from '../sockets/socketManager';

/**
 * Báo cả team (chuông + email) khi có chiến dịch mới: mọi tài khoản đã duyệt
 * có quyền xem Truyền thông, trừ người tạo. Chạy nền, lỗi không ảnh hưởng
 * việc tạo chiến dịch.
 */
const notifyTeamNewCampaign = async (
  actor: { id: number; name?: string },
  campaign: {
    id: number; code: string | null; name: string; category: string | null; objective: string | null;
    start_date: Date | null; end_date: Date | null; budget: Prisma.Decimal | number | null;
    owner: { name: string | null } | null;
  }
) => {
  try {
    const users = await prisma.user.findMany({
      where: { approved: true, id: { not: actor.id } },
      select: { id: true, role: true, permissions: true },
    });
    const team = users.filter((u) => hasAnyPermission(u, ['media.view', 'media.manage'])).map((u) => u.id);
    if (team.length === 0) return;

    const actorName = actor.name || 'Một đồng nghiệp';
    const created = await prisma.notification.createManyAndReturn({
      data: team.map((uid) => ({
        user_id: uid,
        type: 'assignment',
        title: `${actorName} tạo chiến dịch mới`,
        content: `Chiến dịch "${campaign.name}" vừa được tạo.`,
        author_name: actor.name || null,
        ref_type: 'campaign',
        ref_id: campaign.id,
        ref_title: campaign.name,
        is_read: false,
      })),
    });
    for (const n of created) sendRealtimeNotification(n.user_id, n);

    const rows: EmailRow[] = campaign.code ? [{ label: 'Mã', value: campaign.code }] : [];
    if (campaign.category) rows.push({ label: 'Hạng mục', value: campaign.category });
    if (campaign.start_date || campaign.end_date) {
      const fmt = (d: Date | null) => (d ? formatVnDateTime(d, true) : '…');
      rows.push({ label: 'Thời gian', value: `${fmt(campaign.start_date)} → ${fmt(campaign.end_date)}` });
    }
    if (campaign.owner?.name) rows.push({ label: 'Phụ trách', value: campaign.owner.name });
    if (campaign.budget != null && Number(campaign.budget) > 0) {
      rows.push({ label: 'Ngân sách', value: `${Number(campaign.budget).toLocaleString('vi-VN')} đ` });
    }
    if (campaign.objective) {
      rows.push({ label: 'Mục tiêu', value: campaign.objective.length > 300 ? `${campaign.objective.slice(0, 300)}…` : campaign.objective });
    }

    await emailUsers(team, 'campaign_new', () => ({
      subject: `[LightHuman] Chiến dịch mới: ${campaign.name}`,
      template: {
        tag: 'Chiến dịch mới',
        heading: 'Team vừa có chiến dịch mới',
        highlight: campaign.name,
        intro: `${actorName} vừa tạo chiến dịch dưới đây.`,
        rows,
        cta: { label: 'Xem chiến dịch', path: `/media/campaigns?id=${campaign.id}` },
      },
    }));
  } catch (err) {
    console.error('Không báo được chiến dịch mới cho team:', err);
  }
};

const campaignInclude = {
  owner:  { select: USER_SUMMARY_SELECT },
  _count: { select: { posts: true } },
} satisfies Prisma.CampaignInclude;

const requireId = (raw: string) => {
  const id = parseId(raw);
  if (id === null) throw badRequest('ID chiến dịch không hợp lệ.');
  return id;
};

const resolveOwner = async (user: { id: number; role: string }, ownerId: number | null | undefined) => {
  if (ownerId === undefined) return undefined;
  if (ownerId !== null && ownerId !== user.id && !isManager(user)) {
    throw forbidden('Chỉ quản lý được giao chiến dịch cho người khác.');
  }
  if (ownerId !== null) {
    const exists = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true } });
    if (!exists) throw notFound('Không tìm thấy người phụ trách.');
  }
  return ownerId;
};

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

// Tổng lượt xem (theo snapshot mới nhất của từng bài) của các chiến dịch, để
// danh sách hiển thị được chi phí trên 1.000 lượt xem.
const loadViewTotals = async (campaignIds: number[]) => {
  if (campaignIds.length === 0) return new Map<number, number>();
  const rows = await prisma.$queryRaw<Array<{ campaign_id: number; views: bigint }>>`
    WITH latest AS (
      SELECT DISTINCT ON (post_id) post_id, views
      FROM post_metrics
      ORDER BY post_id, captured_at DESC
    )
    SELECT p.campaign_id, COALESCE(SUM(l.views), 0)::bigint AS views
    FROM posts p
    JOIN latest l ON l.post_id = p.id
    WHERE p.campaign_id = ANY(${campaignIds}::int[])
    GROUP BY p.campaign_id`;
  return new Map(rows.map((r) => [r.campaign_id, Number(r.views)]));
};

const withStats = <T extends { id: number; spent: Prisma.Decimal }>(c: T, views: number, userCanEdit: boolean) => ({
  ...c,
  total_views:       views,
  cost_per_1k_views: views > 0 ? Math.round((Number(c.spent) / views) * 1000) : null,
  can_edit:          userCanEdit,
});

export const list = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const { page, limit, status, search } = validQuery<ListCampaignsQuery>(req);

  const where: Prisma.CampaignWhereInput = {
    ...(status ? { status: { in: status } } : {}),
    ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
  };

  const [campaigns, total] = await prisma.$transaction([
    prisma.campaign.findMany({
      where,
      include: campaignInclude,
      orderBy: [{ start_date: { sort: 'desc', nulls: 'last' } }, { created_at: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.campaign.count({ where }),
  ]);

  const views = await loadViewTotals(campaigns.map((c) => c.id));

  res.json(
    formatPaginated(
      campaigns.map((c) => withStats(c, views.get(c.id) ?? 0, isManagerOrOwner(user, c.owner_id))),
      total,
      { page, limit }
    )
  );
};

export const getById = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);

  const campaign = await prisma.campaign.findUnique({ where: { id }, include: campaignInclude });
  if (!campaign) throw notFound('Không tìm thấy chiến dịch.');

  const views = await loadViewTotals([id]);
  res.json(withStats(campaign, views.get(id) ?? 0, isManagerOrOwner(user, campaign.owner_id)));
};

const assertCodeUnique = async (code: string | null | undefined, excludeId?: number) => {
  if (!code) return;
  const existing = await prisma.campaign.findFirst({
    where:  { code, ...(excludeId !== undefined ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (existing) throw new HttpError(409, `Mã kế hoạch "${code}" đã tồn tại.`);
};

const generateCampaignCode = (startDate?: string | null): string => {
  const ref = startDate ? new Date(startDate) : new Date();
  const vn = new Date(ref.getTime() + 7 * 3600_000);
  const month = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const suffix = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `KHT${month}-${suffix}`;
};

export const create = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const data = validBody<CreateCampaignInput>(req);
  const code = data.code?.trim() || generateCampaignCode(data.start_date);
  await assertCodeUnique(code);
  const ownerId = (await resolveOwner(user, data.owner_id)) ?? user.id;

  const campaign = await prisma.campaign.create({
    data: {
      code,
      name:          data.name,
      category:      data.category,
      channels_note: data.channels_note,
      objective:     data.objective,
      doc_url:       data.doc_url,
      budget:        data.budget,
      spent:         data.spent ?? 0,
      start_date:    toDate(data.start_date),
      end_date:      toDate(data.end_date),
      status:        data.status,
      owner_id:      ownerId,
    },
    include: campaignInclude,
  });

  res.status(201).json(withStats(campaign, 0, true));
  void notifyTeamNewCampaign(user, campaign);
};

export const update = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditCampaign(user, id);

  const data = validBody<UpdateCampaignInput>(req);
  await assertCodeUnique(data.code, id);
  const ownerId = await resolveOwner(user, data.owner_id);

  const campaign = await prisma.campaign.update({
    where: { id },
    data: {
      code:          data.code,
      name:          data.name,
      category:      data.category,
      channels_note: data.channels_note,
      objective:     data.objective,
      doc_url:       data.doc_url,
      budget:        data.budget,
      // spent là cột NOT NULL: gửi rỗng nghĩa là về 0
      spent:         data.spent === undefined ? undefined : (data.spent ?? 0),
      start_date:    toDate(data.start_date),
      end_date:      toDate(data.end_date),
      status:        data.status,
      owner_id:      ownerId,
    },
    include: campaignInclude,
  });

  const views = await loadViewTotals([id]);
  res.json(withStats(campaign, views.get(id) ?? 0, isManagerOrOwner(user, campaign.owner_id)));
};

// Xoá chiến dịch: bài đăng và việc giữ lại (campaign_id về null), ghi chú
// timeline của chiến dịch xoá theo.
export const remove = async (req: AuthRequest, res: Response) => {
  await deleteCampaignById(req.user!, requireId(req.params.id));
  res.status(204).send("Đã xóa chiến dịch");
};

// POST /campaigns/bulk-delete — từng chiến dịch vẫn đi qua kiểm tra quyền của xoá đơn.
export const bulkRemove = async (req: AuthRequest, res: Response) => {
  const { ids } = validBody<BulkIdsInput>(req);
  res.json(await runBulkDelete(ids, (id) => deleteCampaignById(req.user!, id)));
};

const deleteCampaignById = async (user: NonNullable<AuthRequest['user']>, id: number) => {
  await assertCanEditCampaign(user, id);
  await prisma.campaign.delete({ where: { id } });

  try {
    await prisma.notification.deleteMany({ where: { ref_type: 'campaign', ref_id: id } });
  } catch (err) {
    console.error('Không dọn được thông báo của chiến dịch đã xoá:', err);
  }
};
