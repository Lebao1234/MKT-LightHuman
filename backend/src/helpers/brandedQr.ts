import { readFileSync } from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';

/* ==========================================================================
   MÃ QR CÓ LOGO LIGHTHUMAN
   --------------------------------------------------------------------------
   QR mức sửa lỗi H (chịu được ~30% ô hỏng) nên đặt được biểu tượng ở giữa:
   một ô trắng bo góc ~22% cạnh QR, biểu tượng ngôi sao vàng nằm trong đó.
   Phần bị che chỉ ~5% diện tích, điện thoại vẫn quét bình thường.
   Ghép ảnh bằng pngjs (thuần JS) — không cần thư viện ảnh native.
   ========================================================================== */

// Chạy từ src/helpers (ts-node) hay dist/helpers (build) thì ../../assets đều là backend/assets
const ASSETS = path.resolve(__dirname, '../../assets/brand');

let markCache: PNG | null = null;
const mark = () => (markCache ??= PNG.sync.read(readFileSync(path.join(ASSETS, 'qr-mark.png'))));

let logoCache: Buffer | null = null;
/** Logo đầy đủ (640×270) cho đầu file Word. */
export const brandLogoPng = () => (logoCache ??= readFileSync(path.join(ASSETS, 'logo-full.png')));
export const BRAND_LOGO_RATIO = 640 / 270;

const SIZE = 480;

/** Ảnh PNG mã QR có logo ở giữa. */
export const brandedQrPng = async (text: string): Promise<Buffer> => {
  const qr = PNG.sync.read(
    await QRCode.toBuffer(text, { type: 'png', width: SIZE, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#13294bff', light: '#ffffffff' } })
  );
  const w = qr.width;

  // Ô trắng bo góc ở giữa
  const pad = Math.round(w * 0.22);
  const x0 = Math.round((w - pad) / 2);
  const r = Math.round(pad * 0.18);
  for (let y = 0; y < pad; y++) {
    for (let x = 0; x < pad; x++) {
      const dx = Math.max(r - x, x - (pad - 1 - r), 0);
      const dy = Math.max(r - y, y - (pad - 1 - r), 0);
      if (dx * dx + dy * dy > r * r) continue;
      const i = ((x0 + y) * w + (x0 + x)) * 4;
      qr.data[i] = 255; qr.data[i + 1] = 255; qr.data[i + 2] = 255; qr.data[i + 3] = 255;
    }
  }

  // Biểu tượng: thu nhỏ (lấy mẫu gần nhất) vào ~80% ô trắng rồi trộn theo kênh alpha
  const m = mark();
  const inner = Math.round(pad * 0.8);
  const off = x0 + Math.round((pad - inner) / 2);
  for (let y = 0; y < inner; y++) {
    for (let x = 0; x < inner; x++) {
      const sx = Math.min(m.width - 1, Math.floor((x / inner) * m.width));
      const sy = Math.min(m.height - 1, Math.floor((y / inner) * m.height));
      const si = (sy * m.width + sx) * 4;
      const a = m.data[si + 3] / 255;
      if (a === 0) continue;
      const di = ((off + y) * w + (off + x)) * 4;
      for (let c = 0; c < 3; c++) qr.data[di + c] = Math.round(m.data[si + c] * a + qr.data[di + c] * (1 - a));
      qr.data[di + 3] = 255;
    }
  }

  return PNG.sync.write(qr);
};

export const brandedQrDataUrl = async (text: string) => `data:image/png;base64,${(await brandedQrPng(text)).toString('base64')}`;
