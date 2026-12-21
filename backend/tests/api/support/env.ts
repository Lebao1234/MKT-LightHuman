/* ==========================================================================
   CẤU HÌNH MÔI TRƯỜNG TEST API
   --------------------------------------------------------------------------
   Test chạy trên một PostgreSQL RIÊNG (Docker, xem README.md) — không bao giờ
   trỏ vào Supabase. Database này bị xoá sạch và dựng lại mỗi lần chạy test.
   ========================================================================== */

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:test@127.0.0.1:55433/lighthuman_test';

export const API_PORT = Number(process.env.TEST_API_PORT ?? 5056);
export const BASE_URL = `http://127.0.0.1:${API_PORT}`;
export const FRONTEND_ORIGIN = 'http://localhost:5173';

/** Chặn chạy nhầm vào database thật: test sẽ DROP toàn bộ schema public. */
export const assertSafeTestDb = (url: string) => {
  const u = new URL(url);
  const local = ['127.0.0.1', 'localhost', '::1', 'host.docker.internal'].includes(u.hostname);
  if (!local || /supabase|pooler/i.test(url)) {
    throw new Error(
      `[test-api] Từ chối chạy: TEST_DATABASE_URL phải là Postgres cục bộ (đang là ${u.hostname}). ` +
        'Test xoá sạch database, không được trỏ vào Supabase.'
    );
  }
};

/** Mật khẩu chung của mọi tài khoản seed (đạt chính sách mật khẩu). */
export const SEED_PASSWORD = 'Kiem#Thu2026';

export const USERS = {
  admin:   { email: 'admin@test.local',   name: 'Quản Trị Test',  role: 'admin',  approved: true,  permissions: [] as string[] },
  leader:  { email: 'leader@test.local',  name: 'Trưởng Nhóm Test', role: 'leader', approved: true, permissions: [] as string[] },
  userA:   { email: 'nva@test.local',     name: 'Nhân Viên A',    role: 'user',   approved: true,
             permissions: ['media.view', 'tasks.view', 'resources.view', 'customers.view'] },
  userB:   { email: 'nvb@test.local',     name: 'Nhân Viên B',    role: 'user',   approved: true,
             permissions: ['media.view', 'tasks.view', 'resources.view', 'customers.view'] },
  noPerm:  { email: 'noperm@test.local',  name: 'Không Quyền',    role: 'user',   approved: true,  permissions: [] as string[] },
  pending: { email: 'pending@test.local', name: 'Chờ Duyệt',      role: 'user',   approved: false,
             permissions: ['media.view', 'tasks.view'] },
} as const;

export type SeedUser = keyof typeof USERS;
