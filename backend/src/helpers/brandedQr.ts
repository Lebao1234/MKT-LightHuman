import { readFileSync } from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { vnParts } from './vnTime';

/* ==========================================================================
   MÃ QR CÓ SỐ NGÀY TẠO Ở GIỮA
   --------------------------------------------------------------------------
   QR mức sửa lỗi H (chịu được ~30% ô hỏng) nên đặt được nhãn ở giữa: một ô
   trắng bo góc ~22% cạnh QR, bên trong là số ngày tạo mã (VD "15"), màu navy.
   Phần bị che chỉ ~5% diện tích, điện thoại vẫn quét bình thường.

   Chữ số được VẼ BẰNG NÉT (không cần file font): mỗi số là vài đoạn thẳng /
   cung tròn trên lưới 10×16; điểm ảnh tô theo khoảng cách tới nét gần nhất
   nên viền mượt (khử răng cưa) ở mọi cỡ. Ghép ảnh bằng pngjs (thuần JS).
   ========================================================================== */

// Chạy từ src/helpers (ts-node) hay dist/helpers (build) thì ../../assets đều là backend/assets
const ASSETS = path.resolve(__dirname, '../../assets/brand');

let logoCache: Buffer | null = null;
/** Logo đầy đủ (640×270) cho đầu file Word. */
export const brandLogoPng = () => (logoCache ??= readFileSync(path.join(ASSETS, 'logo-full.png')));
export const BRAND_LOGO_RATIO = 640 / 270;

const SIZE = 480;
const NAVY = [0x13, 0x29, 0x4b] as const;

// ─── Chữ số vẽ bằng nét ─────────────────────────────────────────────────────

type Pt = [number, number];
type Seg = [Pt, Pt];

const GLYPH_W = 10;   // ô chữ 10 × 16 đơn vị, y hướng xuống
const GLYPH_H = 16;
const ADVANCE = 10.6; // khoảng cách giữa hai chữ số
const HALF_STROKE = 1.2;

/** Cung tròn tâm (cx, cy), bán kính rx/ry, từ góc a0 tới a1 (radian, y hướng xuống). */
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps = 28): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = a0 + ((a1 - a0) * i) / steps;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
  });

const PI = Math.PI;

const GLYPHS: Record<string, Pt[][]> = {
  '0': [arc(5, 8, 3.6, 6.2, 0, 2 * PI, 48)],
  '1': [[[2.6, 4.2], [5.4, 1.8], [5.4, 14.2]]],
  '2': [[...arc(5, 5.3, 3.5, 3.5, PI + 0.15, 2 * PI + 0.45), [1.5, 14.2], [8.6, 14.2]]],
  '3': [arc(5, 4.9, 3.2, 3.1, PI + 0.55, 2 * PI + PI / 2), arc(5, 11.1, 3.5, 3.3, -PI / 2, PI - 0.5)],
  '4': [[[7, 14.2], [7, 1.8], [1.4, 10.4], [8.9, 10.4]]],
  '5': [[[8.4, 1.8], [2.5, 1.8], [2.0, 7.6]], arc(5, 10.6, 3.6, 3.6, -2.45, PI - 0.45)],
  '6': [arc(5, 10.6, 3.6, 3.6, 0, 2 * PI, 40), [[7.4, 1.8], [2.1, 9.4]]],
  '7': [[[1.5, 1.8], [8.6, 1.8], [4.2, 14.2]]],
  '8': [arc(5, 4.8, 3.0, 3.0, 0, 2 * PI, 36), arc(5, 10.9, 3.5, 3.3, 0, 2 * PI, 40)],
  '9': [arc(5, 5.4, 3.6, 3.6, 0, 2 * PI, 40), [[7.9, 6.6], [2.6, 14.2]]],
};

const toSegments = (text: string): { segs: Seg[]; width: number } => {
  const segs: Seg[] = [];
  [...text].forEach((ch, i) => {
    const dx = i * ADVANCE;
    for (const line of GLYPHS[ch] ?? []) {
      for (let k = 0; k < line.length - 1; k++) {
        segs.push([[line[k][0] + dx, line[k][1]], [line[k + 1][0] + dx, line[k + 1][1]]]);
      }
    }
  });
  return { segs, width: (text.length - 1) * ADVANCE + GLYPH_W };
};

const distToSeg = (px: number, py: number, [[ax, ay], [bx, by]]: Seg) => {
  const vx = bx - ax, vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2)) : 0;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
};

/** Tô chuỗi số vào ảnh, căn giữa tại (cx, cy), cao `height` px. */
const drawDigits = (img: PNG, text: string, cx: number, cy: number, height: number) => {
  const { segs, width } = toSegments(text);
  if (!segs.length) return;
  const scale = height / GLYPH_H;
  const left = cx - (width * scale) / 2;
  const top = cy - height / 2;
  const pad = Math.ceil(HALF_STROKE * scale) + 1;

  for (let y = Math.floor(top - pad); y <= Math.ceil(top + height + pad); y++) {
    for (let x = Math.floor(left - pad); x <= Math.ceil(left + width * scale + pad); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      // Tâm điểm ảnh quy về toạ độ ô chữ
      const gx = (x + 0.5 - left) / scale;
      const gy = (y + 0.5 - top) / scale;
      let d = Infinity;
      for (const s of segs) d = Math.min(d, distToSeg(gx, gy, s));
      // Độ phủ: 1 trong nét, giảm dần trong ~1px ở mép (khử răng cưa)
      const a = Math.max(0, Math.min(1, (HALF_STROKE - d) * scale + 0.5));
      if (a === 0) continue;
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) img.data[i + c] = Math.round(NAVY[c] * a + img.data[i + c] * (1 - a));
      img.data[i + 3] = 255;
    }
  }
};

/**
 * Ảnh PNG mã QR. Có `label` (chỉ chữ số, VD số ngày tạo "15") thì đặt ô trắng
 * ở giữa và in số đó; không có thì là QR trơn.
 */
export const brandedQrPng = async (text: string, label?: string): Promise<Buffer> => {
  const qr = PNG.sync.read(
    await QRCode.toBuffer(text, { type: 'png', width: SIZE, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#13294bff', light: '#ffffffff' } })
  );
  const digits = (label ?? '').replace(/\D/g, '').slice(0, 2);
  if (!digits) return PNG.sync.write(qr);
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

  // Số cao ~60% ô (hai chữ số ~52%) để luôn chừa lề trắng hai bên
  drawDigits(qr, digits, w / 2, w / 2, Math.round(pad * (digits.length > 1 ? 0.52 : 0.6)));

  return PNG.sync.write(qr);
};

export const brandedQrDataUrl = async (text: string, label?: string) =>
  `data:image/png;base64,${(await brandedQrPng(text, label)).toString('base64')}`;

/** Số ngày (theo giờ VN) của thời điểm tạo mã, dùng làm nhãn giữa QR. */
export const qrDayLabel = (createdAt: Date) => String(vnParts(createdAt).d);
