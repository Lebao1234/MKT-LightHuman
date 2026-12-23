import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { HttpError, badRequest, forbidden, notFound } from '../helpers/http';
import { FACEBOOK_PAGE_RE, YOUTUBE_CHANNEL_RE } from '../helpers/socialSync/config';
import { assertCanEditChannel, isManager } from '../helpers/permissions';
import { USER_SUMMARY_SELECT } from '../helpers/userSelect';
import type { CreateChannelInput, ListChannelsQuery, UpdateChannelInput } from '../schemas/media';

// Số kênh của một thương hiệu chỉ vài chục, nên trả hết một lần không phân trang.

const channelInclude = {
  owner:  { select: USER_SUMMARY_SELECT },
  _count: { select: { posts: true } },
} satisfies Prisma.ChannelInclude;

const requireId = (raw: string) => {
  const id = parseId(raw);
  if (id === null) throw badRequest('ID kênh không hợp lệ.');
  return id;
};

// Giao kênh cho người khác là việc của admin. User thường gửi owner_id của
// người khác thì bị chặn, gửi của chính mình thì coi như không đổi.
const resolveOwner = async (user: { id: number; role: string }, ownerId: number | null | undefined) => {
  if (ownerId === undefined) return undefined;
  if (ownerId !== null && ownerId !== user.id && !isManager(user)) {
    throw forbidden('Chỉ quản lý được giao kênh cho người khác.');
  }
  if (ownerId !== null) {
    const exists = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true } });
    if (!exists) throw notFound('Không tìm thấy người phụ trách.');
  }
  return ownerId;
};

// ID trên nền tảng (tự lấy số liệu): Fanpage là dãy số, kênh YouTube là UC + 22 ký tự.
// Nền tảng khác chưa hỗ trợ tự lấy → phải để trống.
const checkExternalId = (platform: string, externalId: string | null | undefined) => {
  if (externalId == null) return externalId;
  if (platform === 'FACEBOOK' && FACEBOOK_PAGE_RE.test(externalId)) return externalId;
  if (platform === 'YOUTUBE' && YOUTUBE_CHANNEL_RE.test(externalId)) return externalId;
  if (platform === 'FACEBOOK') throw badRequest('ID Fanpage phải là dãy số (5–25 chữ số).');
  if (platform === 'YOUTUBE') throw badRequest('Mã kênh YouTube có dạng UC… gồm 24 ký tự.');
  throw badRequest('Chỉ kênh Facebook và YouTube mới tự lấy số liệu được — để trống ô ID trên nền tảng.');
};

// Một Fanpage / kênh YouTube chỉ gắn được với một kênh
const saveChannel = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new HttpError(409, 'Fanpage / kênh YouTube này đã được gắn với một kênh khác.');
    }
    throw err;
  }
};

export const list = async (req: AuthRequest, res: Response) => {
  const { platform, is_active, search } = validQuery<ListChannelsQuery>(req);

  const channels = await prisma.channel.findMany({
    where: {
      platform,
      is_active,
      ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    },
    include: channelInclude,
    orderBy: [{ is_active: 'desc' }, { name: 'asc' }],
  });

  // Số follower mới nhất của mỗi kênh, để danh sách hiển thị được ngay
  const latest = await prisma.$queryRaw<Array<{ channel_id: number; followers: number | null; date: Date }>>`
    SELECT DISTINCT ON (channel_id) channel_id, followers, date
    FROM channel_metrics
    WHERE channel_id = ANY(${channels.map((c) => c.id)}::int[])
    ORDER BY channel_id, date DESC`;
  const latestById = new Map(latest.map((m) => [m.channel_id, m]));

  res.json(
    channels.map((c) => ({
      ...c,
      latest_followers:   latestById.get(c.id)?.followers ?? null,
      latest_metric_date: latestById.get(c.id)?.date ?? null,
    }))
  );
};

export const getById = async (req: AuthRequest, res: Response) => {
  const id = requireId(req.params.id);
  const channel = await prisma.channel.findUnique({ where: { id }, include: channelInclude });
  if (!channel) throw notFound('Không tìm thấy kênh.');
  res.json(channel);
};

export const create = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const data = validBody<CreateChannelInput>(req);
  const ownerId = (await resolveOwner(user, data.owner_id)) ?? user.id;
  const externalId = checkExternalId(data.platform, data.external_id);

  const channel = await saveChannel(() => prisma.channel.create({
    data: {
      name:        data.name,
      platform:    data.platform,
      url:         data.url,
      handle:      data.handle,
      external_id: externalId,
      is_active:   data.is_active ?? true,
      owner_id:    ownerId,
    },
    include: channelInclude,
  }));

  res.status(201).json(channel);
};

export const update = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const id = requireId(req.params.id);
  await assertCanEditChannel(user, id);

  const data = validBody<UpdateChannelInput>(req);
  const ownerId = await resolveOwner(user, data.owner_id);

  // Đổi nền tảng hoặc ID → kiểm lại ID theo nền tảng mới; nền tảng mới không hỗ
  // trợ tự lấy thì gỡ ID cũ. ID đổi thì xoá trạng thái đồng bộ của ID cũ.
  const current = await prisma.channel.findUniqueOrThrow({ where: { id }, select: { platform: true, external_id: true } });
  const platform = data.platform ?? current.platform;
  let externalId = data.external_id;
  if (externalId === undefined && data.platform && data.platform !== current.platform && current.external_id) {
    externalId = platform === 'FACEBOOK' || platform === 'YOUTUBE' ? current.external_id : null;
  }
  externalId = checkExternalId(platform, externalId);
  const idChanged = externalId !== undefined && externalId !== current.external_id;

  const channel = await saveChannel(() => prisma.channel.update({
    where: { id },
    data: {
      name:        data.name,
      platform:    data.platform,
      url:         data.url,
      handle:      data.handle,
      external_id: externalId,
      ...(idChanged ? { last_synced_at: null, sync_error: null } : {}),
      is_active:   data.is_active,
      owner_id:    ownerId,
    },
    include: channelInclude,
  }));

  res.json(channel);
};

// Xoá kênh: bài đăng giữ lại (channel_id về null), số liệu kênh xoá theo.
export const remove = async (req: AuthRequest, res: Response) => {
  const id = requireId(req.params.id);
  await assertCanEditChannel(req.user!, id);
  await prisma.channel.delete({ where: { id } });
  res.json({ message: 'Đã xoá kênh.' });
};
