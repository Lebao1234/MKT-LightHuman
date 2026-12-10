import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_ORIGINS = ['https://mkt-lighthuman.vercel.app'];

// FRONTEND_URL có thể chứa nhiều origin, phân tách bởi dấu phẩy.
// VD: FRONTEND_URL=https://portal.sidcorp.vn,https://sidcorp.vercel.app
export const allowedOrigins: string[] = Array.from(
  new Set([
    ...DEFAULT_ORIGINS,
    ...(process.env.FRONTEND_URL || '')
      .split(',')
      .map((o) => o.trim().replace(/\/$/, '')) // loại bỏ trailing slash nếu có
      .filter(Boolean),
  ])
);

// Mọi origin localhost (cổng bất kỳ) chỉ được chấp nhận khi chủ động bật cho máy dev.
// Không mặc định bật: cookie refresh dùng SameSite=none khi frontend/API khác site, nên
// một trang chạy trên localhost của nạn nhân có thể gọi /auth/refresh và lấy access token.
// Dev bình thường chỉ cần thêm http://localhost:5173 vào FRONTEND_URL.
const allowAnyLocalhost =
  process.env.CORS_ALLOW_LOCALHOST === 'true' || process.env.NODE_ENV === 'development';

// Cho phép request không có header Origin (Postman, health check, server-to-server)
export const isOriginAllowed = (origin?: string): boolean => {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  return allowAnyLocalhost && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
};

export const corsOriginHandler = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (isOriginAllowed(origin)) return callback(null, true);
  return callback(new Error(`Origin không được phép bởi chính sách CORS: ${origin}`));
};
