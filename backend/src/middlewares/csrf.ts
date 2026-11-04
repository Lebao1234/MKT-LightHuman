import { NextFunction, Request, Response } from 'express';
import { isOriginAllowed } from '../config/cors';

/**
 * Chặn CSRF cho các endpoint xác thực bằng COOKIE (/auth/refresh, /auth/logout).
 *
 * Các API còn lại dùng header Authorization nên trang lạ không giả mạo được.
 * Riêng cookie refresh thì trình duyệt tự gửi kèm, nên cần hai lớp:
 *   1. Origin (trình duyệt luôn gửi với POST khác nguồn) phải nằm trong allowlist.
 *   2. Bắt buộc header tự đặt `X-Requested-With` — form HTML không gửi được
 *      header này, còn fetch/axios từ trang lạ thì bị CORS preflight chặn.
 */
export const requireSameOriginRequest = (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(origin)) {
    return res.status(403).json({ error: 'Nguồn yêu cầu không hợp lệ.' });
  }
  if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    return res.status(403).json({ error: 'Thiếu header bảo vệ yêu cầu.' });
  }
  return next();
};
