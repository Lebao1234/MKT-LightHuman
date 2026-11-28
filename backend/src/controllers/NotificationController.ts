import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { MSG } from '../constants/messages';

// ─── GET NOTIFICATIONS (PostgreSQL) ──────────────────────────────────────────

export const getNotifications = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });

  try {
    const notifications = await prisma.notification.findMany({
      where:   { user_id: user.id },
      orderBy: { created_at: 'desc' },
      take:    100,
    });

    return res.json(notifications);
  } catch (err) {
    console.error('Lỗi lấy thông báo:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};

// ─── MARK 1 NOTIFICATION AS READ ─────────────────────────────────────────────

export const markNotificationAsRead = async (req: AuthRequest, res: Response) => {
  const id   = parseId(req.params.id);
  const user = req.user;

  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });
  if (id === null) {
    return res.status(404).json({ error: MSG.NOTIFICATION_NOT_FOUND });
  }

  try {
    const existing = await prisma.notification.findFirst({
      where: { id, user_id: user.id },
    });
    if (!existing) {
      return res.status(404).json({ error: MSG.NOTIFICATION_NOT_FOUND });
    }

    const notification = await prisma.notification.update({
      where: { id },
      data:  { is_read: true },
    });

    return res.json(notification);
  } catch (err) {
    console.error('Lỗi đánh dấu đã đọc:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};

// ─── MARK ALL NOTIFICATIONS AS READ ──────────────────────────────────────────

export const markAllAsRead = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });

  try {
    await prisma.notification.updateMany({
      where: { user_id: user.id, is_read: false },
      data:  { is_read: true },
    });

    return res.json({ message: MSG.NOTIFICATION_ALL_READ });
  } catch (err) {
    console.error('Lỗi đánh dấu đọc tất cả:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};
