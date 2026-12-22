import { test as base, expect, request as pwRequest, type APIRequestContext, type APIResponse } from '@playwright/test';
import { Client } from 'pg';
import { BASE_URL, SEED_PASSWORD, TEST_DB_URL, USERS, type SeedUser } from './env';

/* ==========================================================================
   FIXTURE DÙNG CHUNG
   --------------------------------------------------------------------------
   as(role)  — APIRequestContext đã gắn Bearer token của tài khoản seed.
               Mỗi worker đăng nhập mỗi vai trò đúng MỘT lần (giới hạn đăng
               nhập: 8 lần / 15 phút / tài khoản).
   anon      — context không đăng nhập.
   db        — truy vấn thẳng DB test (lấy token QR, id user…), chỉ để đọc.
   ========================================================================== */

type Session = { ctx: APIRequestContext; token: string; id: number };

type WorkerFixtures = {
  sessions: Map<SeedUser, Session>;
  as: (who: SeedUser) => Promise<APIRequestContext>;
  idOf: (who: SeedUser) => Promise<number>;
  db: Client;
};

type TestFixtures = { anon: APIRequestContext };

export const test = base.extend<TestFixtures, WorkerFixtures>({
  sessions: [
    async ({}, use) => {
      const map = new Map<SeedUser, Session>();
      await use(map);
      for (const s of map.values()) await s.ctx.dispose();
    },
    { scope: 'worker' },
  ],

  as: [
    async ({ sessions }, use) => {
      const login = async (who: SeedUser) => {
        const cached = sessions.get(who);
        if (cached) return cached;
        const tmp = await pwRequest.newContext({ baseURL: BASE_URL });
        const res = await tmp.post('/api/auth/login', { data: { email: USERS[who].email, password: SEED_PASSWORD } });
        if (!res.ok()) throw new Error(`Đăng nhập ${who} thất bại: ${res.status()} ${await res.text()}`);
        const body = await res.json();
        await tmp.dispose();
        const ctx = await pwRequest.newContext({
          baseURL: BASE_URL,
          extraHTTPHeaders: { Authorization: `Bearer ${body.token}` },
        });
        const s = { ctx, token: body.token as string, id: body.user.id as number };
        sessions.set(who, s);
        return s;
      };
      await use(async (who) => (await login(who)).ctx);
    },
    { scope: 'worker' },
  ],

  idOf: [
    async ({ db }, use) => {
      await use(async (who) => {
        const r = await db.query('SELECT id FROM users WHERE email = $1', [USERS[who].email]);
        return r.rows[0].id as number;
      });
    },
    { scope: 'worker' },
  ],

  db: [
    async ({}, use) => {
      const client = new Client({ connectionString: TEST_DB_URL });
      await client.connect();
      await use(client);
      await client.end();
    },
    { scope: 'worker' },
  ],

  anon: async ({}, use) => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    await use(ctx);
    await ctx.dispose();
  },
});

export { expect };

/** Đọc JSON và kiểm tra mã trạng thái trong một bước; báo kèm body khi sai. */
export const expectStatus = async (res: APIResponse, status: number) => {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text.slice(0, 300)}`).toBe(status);
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
};

/** Chuỗi duy nhất cho mỗi lần chạy, tránh trùng dữ liệu giữa các test. */
export const uniq = (prefix: string) => `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Ngày YYYY-MM-DD theo lịch VN, lệch `offsetDays` so với hôm nay. */
export const vnYmd = (offsetDays = 0) => {
  const d = new Date(Date.now() + 7 * 3600_000 + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
};
