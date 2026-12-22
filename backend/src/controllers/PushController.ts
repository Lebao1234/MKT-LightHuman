import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/auth';
import { validBody } from '../middlewares/validate';
import { prismaBase } from '../config/db';
import { HttpError } from '../helpers/http';
import { pushEnabled, pushToUser, vapidPublicKey } from '../helpers/webPush';
import type { PushSubscribeInput, PushUnsubscribeInput } from '../schemas/notification';

/* Thông báo đẩy: đăng ký / huỷ thiết bị của CHÍNH người đang đăng nhập.
   Bảng kỹ thuật → prismaBase (không ghi nhật ký hoạt động). */

// GET /push/public-key — khoá công khai VAPID để trình duyệt đăng ký; null = server chưa bật
export const publicKey = async (_req: AuthRequest, res: Response) => {
  res.json({ enabled: pushEnabled(), public_key: vapidPublicKey() });
};

// POST /push/subscribe — lưu (hoặc chuyển chủ) thiết bị theo endpoint
export const subscribe = async (req: AuthRequest, res: Response) => {
  if (!pushEnabled()) throw new HttpError(503, 'Máy chủ chưa bật thông báo đẩy.');
  const user = req.user!;
  const { endpoint, keys } = validBody<PushSubscribeInput>(req);
  const userAgent = req.get('user-agent')?.slice(0, 300) ?? null;
  // Cùng một trình duyệt đăng nhập tài khoản khác: thiết bị thuộc về người đăng nhập sau cùng
  await prismaBase.pushSubscription.upsert({
    where:  { endpoint },
    create: { endpoint, p256dh: keys.p256dh, auth: keys.auth, user_id: user.id, user_agent: userAgent },
    update: { p256dh: keys.p256dh, auth: keys.auth, user_id: user.id, user_agent: userAgent },
  });
  res.status(201).json({ message: 'Đã bật thông báo trên thiết bị này.' });
};

// POST /push/unsubscribe — chỉ xoá thiết bị của chính mình
export const unsubscribe = async (req: AuthRequest, res: Response) => {
  const { endpoint } = validBody<PushUnsubscribeInput>(req);
  await prismaBase.pushSubscription.deleteMany({ where: { endpoint, user_id: req.user!.id } });
  res.json({ message: 'Đã tắt thông báo trên thiết bị này.' });
};

// POST /push/test — gửi thử một thông báo tới các thiết bị của chính mình
export const test = async (req: AuthRequest, res: Response) => {
  if (!pushEnabled()) throw new HttpError(503, 'Máy chủ chưa bật thông báo đẩy.');
  const delivered = await pushToUser(req.user!.id, {
    title: 'LightHuman',
    body: 'Thông báo thử: thiết bị này đã nhận được thông báo đẩy.',
    url: '/settings/notifications',
    tag: 'lh-test',
  });
  res.json({ delivered });
};
