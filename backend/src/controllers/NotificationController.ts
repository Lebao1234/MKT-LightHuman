import { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { AuthRequest } from '../middlewares/auth';
import { Notification } from '../models/Notification';
import { MSG } from '../constants/messages';

// ─── GET NOTIFICATIONS (MongoDB) ─────────────────────────────────────────────

export const getNotifications = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });

  try {
    const notifications = await Notification.find({ user_id: user.id })
      .sort({ created_at: -1 })
      .limit(100);

    return res.json(notifications);
  } catch (err) {
    console.error('Lỗi lấy thông báo:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};

// ─── MARK 1 NOTIFICATION AS READ ─────────────────────────────────────────────

export const markNotificationAsRead = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const user   = req.user;

  if (!user) return res.status(401).json({ error: MSG.UNAUTHORIZED });

  // ID sai định dạng thì mongoose ném CastError, trước đây rơi thành 500
  if (!isValidObjectId(id)) {
    return res.status(404).json({ error: MSG.NOTIFICATION_NOT_FOUND });
  }

  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: id, user_id: user.id },
      { is_read: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ error: MSG.NOTIFICATION_NOT_FOUND });
    }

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
    await Notification.updateMany(
      { user_id: user.id, is_read: false },
      { is_read: true }
    );

    return res.json({ message: MSG.NOTIFICATION_ALL_READ });
  } catch (err) {
    console.error('Lỗi đánh dấu đọc tất cả:', err);
    return res.status(500).json({ error: MSG.SYSTEM_ERROR });
  }
};
