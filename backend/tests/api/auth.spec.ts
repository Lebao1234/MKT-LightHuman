import { request as pwRequest } from '@playwright/test';
import { test, expect, expectStatus } from './support/fixtures';
import { BASE_URL, FRONTEND_ORIGIN, SEED_PASSWORD, USERS } from './support/env';

/* AUTH-xx — đăng nhập, phiên, refresh cookie, CSRF (routes/authRoute.ts) */

const CSRF = { 'X-Requested-With': 'XMLHttpRequest', Origin: FRONTEND_ORIGIN };

test.describe('Xác thực', () => {
  test('AUTH-01 đăng nhập đúng → token + user công khai, không lộ password', async ({ anon }) => {
    const body = await expectStatus(
      await anon.post('/api/auth/login', { data: { email: USERS.userA.email, password: SEED_PASSWORD } }),
      200
    );
    expect(body.token).toEqual(expect.any(String));
    expect(body.user).toMatchObject({ email: USERS.userA.email, role: 'user', approved: true });
    expect(body.user).not.toHaveProperty('password');
  });

  test('AUTH-02 email viết hoa / có khoảng trắng vẫn đăng nhập được', async ({ anon }) => {
    await expectStatus(
      await anon.post('/api/auth/login', { data: { email: `  ${USERS.userB.email.toUpperCase()} `, password: SEED_PASSWORD } }),
      200
    );
  });

  test('AUTH-03 sai mật khẩu và email không tồn tại trả cùng một lỗi 401', async ({ anon }) => {
    const wrong = await expectStatus(await anon.post('/api/auth/login', { data: { email: USERS.leader.email, password: 'Sai#Mat9khau' } }), 401);
    const ghost = await expectStatus(await anon.post('/api/auth/login', { data: { email: 'khongco@test.local', password: 'Sai#Mat9khau' } }), 401);
    expect(wrong.error).toBe(ghost.error); // không cho dò email tồn tại
  });

  test('AUTH-04 tài khoản chưa duyệt → 403', async ({ anon }) => {
    await expectStatus(await anon.post('/api/auth/login', { data: { email: USERS.pending.email, password: SEED_PASSWORD } }), 403);
  });

  test('AUTH-05 thiếu trường / email sai định dạng → 400', async ({ anon }) => {
    await expectStatus(await anon.post('/api/auth/login', { data: { email: 'abc', password: 'x' } }), 400);
    await expectStatus(await anon.post('/api/auth/login', { data: {} }), 400);
  });

  test('AUTH-06 /profile: có token → 200, không token / token rác → 401', async ({ as, anon }) => {
    const me = await expectStatus(await (await as('userA')).get('/api/auth/profile'), 200);
    expect(me.email).toBe(USERS.userA.email);
    await expectStatus(await anon.get('/api/auth/profile'), 401);
    await expectStatus(await anon.get('/api/auth/profile', { headers: { Authorization: 'Bearer abc.def.ghi' } }), 401);
  });

  test('AUTH-07 mọi route /api nghiệp vụ đều cần đăng nhập', async ({ anon }) => {
    for (const path of ['/api/tasks', '/api/customers', '/api/campaigns', '/api/users', '/api/notifications']) {
      await expectStatus(await anon.get(path), 401);
    }
  });

  test('AUTH-08 refresh: xoay vòng cookie, cookie cũ bị vô hiệu', async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      await expectStatus(await ctx.post('/api/auth/login', { data: { email: USERS.userB.email, password: SEED_PASSWORD } }), 200);
      const before = (await ctx.storageState()).cookies.find((c) => c.name === 'lh_rt');
      expect(before, 'login phải đặt cookie lh_rt').toBeTruthy();
      expect(before!.httpOnly).toBe(true);
      expect(before!.path).toBe('/api/auth');

      const r1 = await expectStatus(await ctx.post('/api/auth/refresh', { headers: CSRF }), 200);
      expect(r1.token).toEqual(expect.any(String));
      const after = (await ctx.storageState()).cookies.find((c) => c.name === 'lh_rt');
      expect(after!.value).not.toBe(before!.value);

      // Dùng lại cookie cũ (đã xoay) → bị từ chối
      const replay = await pwRequest.newContext({ baseURL: BASE_URL });
      const res = await replay.post('/api/auth/refresh', { headers: { ...CSRF, Cookie: `lh_rt=${before!.value}` } });
      expect([401, 409]).toContain(res.status());
      await replay.dispose();
    } finally {
      await ctx.dispose();
    }
  });

  test('AUTH-09 refresh/logout chống CSRF: thiếu X-Requested-With hoặc Origin lạ → 403', async ({ anon }) => {
    await expectStatus(await anon.post('/api/auth/refresh'), 403);
    await expectStatus(await anon.post('/api/auth/refresh', { headers: { 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://evil.example' } }), 403);
    await expectStatus(await anon.post('/api/auth/logout', { headers: { Origin: 'https://evil.example' } }), 403);
  });

  test('AUTH-10 refresh không có cookie → 401', async ({ anon }) => {
    await expectStatus(await anon.post('/api/auth/refresh', { headers: CSRF }), 401);
  });

  test('AUTH-11 logout xoá phiên: refresh sau logout → 401', async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      await expectStatus(await ctx.post('/api/auth/login', { data: { email: USERS.leader.email, password: SEED_PASSWORD } }), 200);
      const cookie = (await ctx.storageState()).cookies.find((c) => c.name === 'lh_rt')!;
      expect((await ctx.post('/api/auth/logout', { headers: CSRF })).status()).toBe(204);
      const again = await ctx.post('/api/auth/refresh', { headers: { ...CSRF, Cookie: `lh_rt=${cookie.value}` } });
      expect(again.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test('AUTH-12 đăng ký: mật khẩu yếu → 400, hợp lệ → 202 và chưa đăng nhập được', async ({ anon }) => {
    await expectStatus(await anon.post('/api/auth/register', { data: { name: 'Người Mới', email: 'moi1@test.local', password: '12345678' } }), 400);
    await expectStatus(
      await anon.post('/api/auth/register', { data: { name: 'Người Mới', email: 'moi2@test.local', password: 'Kiem#Thu2026' } }),
      202
    );
    await expectStatus(await anon.post('/api/auth/login', { data: { email: 'moi2@test.local', password: 'Kiem#Thu2026' } }), 403);
  });
});
