import express, { NextFunction, Request, Response } from 'express';
import { createServer } from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import compression from 'compression';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { createHash } from 'crypto';
import apiRoute  from './routes/api';
import * as teamReportController from './controllers/TeamReportController';
import * as campaignPlanShareController from './controllers/CampaignPlanShareController';
import authRoute from './routes/authRoute';
import { connectAllDatabases, prisma, prismaBase } from './config/db';
import { initSocket } from './sockets/socketManager';
import { startTaskReminderJob, stopTaskReminderJob } from './jobs/taskReminder';
import { corsOriginHandler, allowedOrigins } from './config/cors';
import { disconnectRedis } from './config/redis';
import { uploadErrorResponse } from './middlewares/upload';
import { asyncHandler, HttpError, prismaErrorResponse } from './helpers/http';
import { HybridRateLimitStore } from './helpers/rateLimitStore';
import { getJwtSecret, verifyAccessToken } from './helpers/session';
import { setupSwagger } from './config/swagger';

dotenv.config();

const app    = express();
const server = createServer(app);

// ─── KIỂM TRA CẤU HÌNH BẮT BUỘC ──────────────────────────────────────────────
// Thiếu JWT_SECRET
// thì toàn bộ xác thực mất tác dụng — dừng ngay thay vì chạy tiếp.
const jwtSecret = getJwtSecret();
if (!jwtSecret || jwtSecret.length < 32) {
  console.error('JWT_SECRET chưa được cấu hình hoặc quá ngắn (cần tối thiểu 32 ký tự). Tạo bằng: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  process.exit(1);
}

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
// Đứng sau reverse proxy (Render/Railway/Nginx) để rate-limit đọc đúng IP thật
app.set('trust proxy', 1);

app.use(helmet({
  // API trả JSON và file trên Supabase, không phục vụ HTML nên tắt CSP mặc định
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(compression());
const corsOptions = {
  origin: corsOriginHandler,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  credentials: true,
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '1mb' }));

// Các cột số liệu (views, reach, impressions...) là BigInt trong PostgreSQL.
// res.json mặc định ném "Do not know how to serialize a BigInt", nên đổi sang
// number khi còn nằm trong vùng an toàn của JS, quá ngưỡng thì trả chuỗi.
app.set('json replacer', (_key: string, value: unknown) => {
  if (typeof value !== 'bigint') return value;
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString();
});
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ─── RATE LIMIT ───────────────────────────────────────────────────────────────
// Mọi limiter dùng HybridRateLimitStore: đếm chung qua Redis khi có REDIS_URL
// (nhiều instance không nhân hạn mức lên), không có thì đếm trong bộ nhớ.
// Ai đang gọi: id người dùng đã xác minh chữ ký; chưa đăng nhập thì theo IP.

/**
 * IP người dùng cho rate limit. Các API phiên đăng nhập (/api/auth, đổi mật khẩu)
 * được frontend gọi qua proxy của Vercel (frontend/vercel.json) để cookie là
 * cookie cùng domain; khi đó req.ip là IP của Vercel — dùng chung cho mọi người,
 * một kẻ dò mật khẩu sẽ khoá đăng nhập của cả team. Vercel ghi đè header
 * x-vercel-forwarded-for bằng IP thật của người dùng nên lấy từ đó.
 * Gọi thẳng backend thì header này giả được, nhưng chỉ né được giới hạn theo IP;
 * giới hạn theo tài khoản (loginAccountLimiter) và việc admin duyệt tài khoản vẫn còn.
 */
const clientIp = (req: Request): string => {
  const viaVercel = req.headers['x-vercel-forwarded-for'];
  const first = (Array.isArray(viaVercel) ? viaVercel[0] : viaVercel)?.split(',')[0]?.trim();
  return first && /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : req.ip ?? '';
};
const ipKey = (req: Request) => ipKeyGenerator(clientIp(req));

/** Khoá theo người dùng thật. Bản cũ băm nguyên chuỗi token làm khoá, nên chỉ
 *  cần gửi token rác khác nhau là mỗi request một "người" mới — vượt giới hạn
 *  dễ dàng; và token 15 phút làm mới xong cũng reset bộ đếm. Kiểm chữ ký
 *  HMAC rất rẻ nên làm ngay ở đây được. */
const userOrIpKey = (req: Request): string => {
  const header = req.headers['authorization'];
  const token  = typeof header === 'string' ? header.replace(/^Bearer\s+/i, '').trim() : '';
  if (token) {
    try {
      return `u:${verifyAccessToken(token).id}`;
    } catch {
      /* token sai -> tính theo IP */
    }
  }
  return ipKey(req);
};

const limiter = (name: string, opts: Parameters<typeof rateLimit>[0]) =>
  rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: new HybridRateLimitStore(name),
    ...opts,
  });

// Đăng nhập — hai lớp, chỉ đếm lần SAI (skipSuccessfulRequests):
//  • theo IP: chặn một máy dò nhiều tài khoản. Nới lên 30 vì cả văn phòng đi
//    chung một IP NAT; 10 như trước thì vài người gõ nhầm là khoá cả công ty.
//  • theo tài khoản: chặn dò mật khẩu một người từ nhiều IP (botnet) — lớp
//    theo IP không thấy được kiểu tấn công này.
const loginIpLimiter = limiter('login-ip', {
  windowMs: 15 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  keyGenerator: ipKey,
  message: { error: 'Có quá nhiều lần đăng nhập sai từ mạng này. Vui lòng đợi 15 phút.' },
});

const loginAccountLimiter = limiter('login-acct', {
  windowMs: 15 * 60 * 1000,
  limit: 8,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `acct:${createHash('sha256').update(email).digest('hex').slice(0, 32)}` : ipKey(req);
  },
  message: { error: 'Tài khoản này đã nhập sai mật khẩu quá nhiều lần. Vui lòng đợi 15 phút.' },
});

// Đăng ký đếm CẢ lần thành công (không thì một IP tạo vô hạn tài khoản).
// 10/giờ thay vì 5: nhân viên mới cùng văn phòng đăng ký trong một buổi.
const registerLimiter = limiter('register', {
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: ipKey,
  message: { error: 'Mạng này đã tạo quá nhiều tài khoản. Vui lòng thử lại sau.' },
});

// Các route /api/auth còn lại (refresh, logout, profile...) trước đây không có
// giới hạn nào. Bình thường mỗi người làm mới phiên ~4 lần/giờ mỗi tab.
const authLimiter = limiter('auth', {
  windowMs: 15 * 60 * 1000,
  limit: 300,
  keyGenerator: ipKey,
  message: { error: 'Quá nhiều yêu cầu xác thực. Vui lòng thử lại sau ít phút.' },
});

// API nghiệp vụ: 300 yêu cầu / phút / người dùng.
const apiLimiter = limiter('api', {
  windowMs: 60 * 1000,
  limit: 300,
  keyGenerator: userOrIpKey,
  message: { error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' },
});

// Tải tệp: multer giữ cả tệp (tối đa 10MB) trong RAM, nên 300 lần/phút của
// apiLimiter vẫn đủ để vài người đẩy RAM server lên hàng GB. Hạn riêng, chỉ POST.
const uploadLimiter = limiter('upload', {
  windowMs: 10 * 60 * 1000,
  limit: 40,
  keyGenerator: userOrIpKey,
  skip: (req) => req.method !== 'POST',
  message: { error: 'Bạn tải tệp lên quá nhiều trong thời gian ngắn. Vui lòng đợi vài phút.' },
});
// Link công khai trong QR "Lịch công việc tuần": không đăng nhập nên khoá theo
// IP. 60 lần / 10 phút thừa cho người quét thật, đủ chặn dò mã hàng loạt.
const publicQrLimiter = limiter('public-qr', {
  windowMs: 10 * 60 * 1000,
  limit: 60,
  keyGenerator: ipKey,
  message: { error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' },
});

const UPLOAD_PATHS = [
  '/api/assets/upload',
  '/api/note-images',
  '/api/users/:id/avatar',
  '/api/posts/:id/documents',
  '/api/customers/:id/documents',
];

// ─── KHỞI ĐỘNG ────────────────────────────────────────────────────────────────
const start = async () => {
  // Kết nối tất cả DB trước, rồi mới chạy server
  await connectAllDatabases();

  // Socket.io
  await initSocket(server);

  // Nhắc trước giờ bắt đầu công việc (tắt khi chạy test API với DISABLE_JOBS=1)
  if (process.env.DISABLE_JOBS !== '1') {
    startTaskReminderJob();
  }

  // Routes
  app.use('/api/auth', authLimiter);
  app.use('/api/auth/login',    loginIpLimiter, loginAccountLimiter);
  app.use('/api/auth/register', registerLimiter);
  app.use('/api/auth', authRoute);
  app.use(UPLOAD_PATHS, uploadLimiter);
  // Route công khai phải gắn TRƯỚC router /api (router đó bắt buộc đăng nhập)
  app.get('/api/public/team-report/:token', publicQrLimiter, asyncHandler(teamReportController.publicReport));
  app.get('/api/public/campaign-plan/:token', publicQrLimiter, asyncHandler(campaignPlanShareController.publicPlan));
  app.use('/api', apiLimiter, apiRoute);

  // Swagger API Documentation
  setupSwagger(app);

  // Health check sâu: kiểm tra cả kết nối DB. Dùng cho lịch gọi giữ server thức
  // (.github/workflows/keep-alive.yml) và giám sát. Kết quả đệm 15 giây để
  // ai gọi dồn dập cũng không đẩy tải xuống DB (route này không qua rate-limit).
  let health: { at: number; ok: boolean } = { at: 0, ok: false };
  app.get('/healthz', async (_req, res) => {
    if (Date.now() - health.at > 15_000) {
      const ok = await Promise.race([
        prismaBase.$queryRaw`SELECT 1`.then(() => true, () => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000).unref()),
      ]);
      health = { at: Date.now(), ok };
    }
    res.set('Cache-Control', 'no-store');
    res.status(health.ok ? 200 : 503).json({
      status: health.ok ? 'ok' : 'degraded',
      db: health.ok ? 'ok' : 'unreachable',
      uptime_s: Math.round(process.uptime()),
    });
  });

  // Health check
  app.get('/', (req, res) => {
    res.json({
      status:  'online',
      message: 'LightHuman API đang hoạt động.'
    });
  });

  // ─── XỬ LÝ LỖI TẬP TRUNG ────────────────────────────────────────────────────
  // Đặt sau toàn bộ route. Không có handler này, mọi lỗi chưa bắt đều rơi vào
  // handler mặc định của Express và có thể trả nguyên stack trace ra ngoài.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    // Origin bị chặn bởi allowlist -> 403 rõ ràng thay vì 500
    if (err?.message?.startsWith('Origin không được phép')) {
      return res.status(403).json({ error: 'Origin không được phép bởi chính sách CORS.' });
    }

    // Sai định dạng / quá dung lượng tệp -> 400/413 thay vì 500
    const uploadError = uploadErrorResponse(err);
    if (uploadError) {
      return res.status(uploadError.status).json({ error: uploadError.error });
    }

    // Lỗi nghiệp vụ do controller ném ra (403, 404...)
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }

    // Trùng khoá unique (409), không tìm thấy bản ghi (404)...
    const prismaError = prismaErrorResponse(err);
    if (prismaError) {
      return res.status(prismaError.status).json({ error: prismaError.error });
    }

    // Body JSON vượt giới hạn express.json (1MB) -> 413 thay vì 500
    if ((err as { type?: string }).type === 'entity.too.large') {
      return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn (tối đa 1MB).' });
    }

    // Body JSON hỏng
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Dữ liệu gửi lên không phải JSON hợp lệ.' });
    }

    console.error('Lỗi không được xử lý:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống.' });
  });

  // Lắng nghe cổng
  const PORT = process.env.PORT || 5000;
  server.listen(PORT, () => {
    console.log(`  Backend đang chạy tại: http://localhost:${PORT}`);
    console.log(`  Origin được phép     : ${allowedOrigins.join(', ')}`);
    console.log('=============================================');
  });

  // ─── GRACEFUL SHUTDOWN ──────────────────────────────────────────────────────
  const handleShutdown = async (signal: string) => {
    console.log(`\nNhận tín hiệu ${signal}. Đang tiến hành đóng server an toàn...`);
    stopTaskReminderJob();

    server.close(async () => {
      console.log('HTTP & Socket.io server đã đóng.');
      try {
        await prisma.$disconnect();
        console.log('Prisma PostgreSQL đã ngắt kết nối.');
        await disconnectRedis();
      } catch (e) {
        console.error('Lỗi khi giải phóng tài nguyên database:', e);
      }
      process.exit(0);
    });

    // Ép buộc dừng sau 10 giây nếu các kết nối bị treo
    setTimeout(() => {
      console.error('Không thể hoàn tất đóng các kết nối sau 10 giây. Ép buộc dừng.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
};

start();
