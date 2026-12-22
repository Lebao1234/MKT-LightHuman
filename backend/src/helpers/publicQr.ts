import { randomBytes } from 'crypto';
import type { Request, Response } from 'express';

/* ── Dùng chung cho các link QR công khai (báo cáo team, kế hoạch chiến dịch) ──
   Link mở được không cần đăng nhập → mã ngẫu nhiên 128 bit, thu hồi được,
   không trả link qua API (chỉ nằm trong ảnh QR).                              */

/** Mã ngẫu nhiên 128 bit (32 ký tự hex). */
export const newShareToken = () => randomBytes(16).toString('hex');
export const isShareToken = (s: string) => /^[a-f0-9]{32}$/.test(s);

/** Gốc URL công khai của API (PUBLIC_API_URL dạng .../api, không thì lấy từ request kèm /api). */
export const publicBase = (req: Request) =>
  process.env.PUBLIC_API_URL?.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}/api`;

const NO_STORE = (res: Response) =>
  res.setHeader('Cache-Control', 'no-store').setHeader('X-Robots-Tag', 'noindex, nofollow');

/** Người quét muốn file Word (?format=docx) hay trang web (mặc định). */
export const wantsDocx = (req: Request) => req.query.format === 'docx';

export const sendHtml = (res: Response, body: string) => NO_STORE(res).type('html').send(body);

export const sendDocx = (res: Response, buffer: Buffer, fileName: string) => {
  NO_STORE(res)
    .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    .setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    .send(buffer);
};

/** Trang 404 khi mã sai hoặc đã thu hồi. */
export const sendInvalidQrPage = (res: Response) =>
  NO_STORE(res)
    .status(404)
    .type('html')
    .send(
      '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta name="robots" content="noindex"><title>Mã QR không còn hiệu lực</title></head>' +
        '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#13294B;line-height:1.55">' +
        '<h1 style="font-size:1.25rem">Mã QR không còn hiệu lực</h1>' +
        '<p>Mã này đã bị thu hồi hoặc không đúng. Hãy xin người quản lý mã QR mới nhất.</p></body></html>'
    );
