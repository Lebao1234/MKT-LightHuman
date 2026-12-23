/* ==========================================================================
   KHỞI ĐỘNG BACKEND CHO TEST (Playwright `webServer` gọi file này)
   --------------------------------------------------------------------------
   1. Ép mọi biến môi trường trỏ vào Postgres test + tắt Redis/Storage thật.
      dotenv KHÔNG ghi đè biến đã có, nên .env thật bị vô hiệu ở các khoá này.
   2. Xoá sạch schema public, chạy `prisma migrate deploy` (đúng các migration
      sẽ chạy trên production) → bắt luôn lỗi migration.
   3. Seed các tài khoản test (support/env.ts → USERS).
   4. Nạp src/index.ts để server lắng nghe ở TEST_API_PORT.
   ========================================================================== */
import { execSync } from 'child_process';
import path from 'path';
import { randomBytes } from 'crypto';
import { Client } from 'pg';
import { API_PORT, BASE_URL, FRONTEND_ORIGIN, SEED_PASSWORD, TEST_DB_URL, USERS, assertSafeTestDb } from './env';
import { FAKE_PAGE_ID, FAKE_PAGE_TOKEN, FAKE_SOCIAL_PORT, FAKE_YT_KEY, startFakeSocial } from './fake-social';

const BACKEND_DIR = path.resolve(__dirname, '../../..');

assertSafeTestDb(TEST_DB_URL);

Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: String(API_PORT),
  DATABASE_URL: TEST_DB_URL,
  DIRECT_URL: TEST_DB_URL,
  JWT_SECRET: randomBytes(32).toString('hex'),
  REDIS_URL: '',
  // Storage giả: không bao giờ ghi file lên Supabase thật
  SUPABASE_URL: 'http://127.0.0.1:9',
  SUPABASE_KEY: 'test-key-khong-dung-that',
  FRONTEND_URL: FRONTEND_ORIGIN,
  PUBLIC_API_URL: BASE_URL,
  COOKIE_SAMESITE: 'lax',
  // Tắt gửi mail thật (Brevo/Resend) và job nền trong lúc chạy test API
  BREVO_API_KEY: '',
  RESEND_API_KEY: '',
  MAIL_FROM: '',
  MAIL_REDIRECT_TO: '',
  DISABLE_JOBS: '1',
  // Tự lấy số liệu: trỏ vào máy chủ Facebook / YouTube GIẢ (support/fake-social.ts)
  FACEBOOK_GRAPH_URL: `http://127.0.0.1:${FAKE_SOCIAL_PORT}`,
  YOUTUBE_API_URL: `http://127.0.0.1:${FAKE_SOCIAL_PORT}`,
  FACEBOOK_PAGE_TOKENS: `${FAKE_PAGE_ID}:${FAKE_PAGE_TOKEN}`,
  YOUTUBE_API_KEY: FAKE_YT_KEY,
});

const resetSchema = async () => {
  const client = new Client({ connectionString: TEST_DB_URL });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();
};

const seedUsers = async () => {
  // Nạp sau khi đã đặt DATABASE_URL để Prisma client trỏ đúng DB test
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { prisma } = require(path.join(BACKEND_DIR, 'src/config/db'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { hashPassword } = require(path.join(BACKEND_DIR, 'src/helpers/password'));
  const hash = await hashPassword(SEED_PASSWORD);
  for (const u of Object.values(USERS)) {
    await prisma.user.create({
      data: { email: u.email, name: u.name, password: hash, role: u.role, approved: u.approved, permissions: [...u.permissions] },
    });
  }
};

(async () => {
  console.log(`[test-api] Dựng lại DB test ${new URL(TEST_DB_URL).host}…`);
  await resetSchema();
  execSync('npx prisma migrate deploy', { cwd: BACKEND_DIR, stdio: 'inherit', env: process.env });
  await seedUsers();
  await startFakeSocial();
  console.log('[test-api] Đã seed tài khoản test, khởi động API…');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(path.join(BACKEND_DIR, 'src/index'));
})().catch((err) => {
  console.error('[test-api] Không khởi động được môi trường test:', err);
  process.exit(1);
});
