import { test, expect, expectStatus } from './support/fixtures';

/* SEC-xx — các lớp chung ở index.ts: JSON lỗi, giới hạn body, CORS, header bảo mật */

test.describe('Bảo mật & xử lý lỗi chung', () => {
  test('SEC-01 JSON hỏng → 400 với { error }, không lộ stack trace', async ({ as }) => {
    const res = await (await as('userA')).post('/api/tasks', {
      headers: { 'Content-Type': 'application/json' },
      data: '{"title": "thiếu ngoặc"',
    });
    const body = await expectStatus(res, 400);
    expect(body.error).toEqual(expect.any(String));
    expect(JSON.stringify(body)).not.toMatch(/at .*\.(ts|js):\d+/);
  });

  test('SEC-02 body vượt 1MB → 413', async ({ as }) => {
    const res = await (await as('userA')).post('/api/tasks', { data: { title: 'x', description: 'a'.repeat(1_100_000) } });
    expect(res.status()).toBe(413);
  });

  test('SEC-03 CORS: origin được phép nhận Access-Control-Allow-Origin, origin lạ thì không', async ({ anon }) => {
    const ok = await anon.fetch('/api/auth/login', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST' },
    });
    expect(ok.headers()['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await anon.fetch('/api/auth/login', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(evil.headers()['access-control-allow-origin']).toBeUndefined();
  });

  test('SEC-04 header bảo mật (helmet) có mặt, không lộ X-Powered-By', async ({ anon }) => {
    const res = await anon.get('/');
    const h = res.headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-powered-by']).toBeUndefined();
  });

  test('SEC-05 route không tồn tại dưới /api (đã đăng nhập) → 404', async ({ as }) => {
    expect((await (await as('userA')).get('/api/khong-ton-tai')).status()).toBe(404);
  });

  test('SEC-06 id SQL-injection-like trong path → 400/404, không 500', async ({ as }) => {
    const ctx = await as('admin');
    for (const path of ["/api/customers/1%20OR%201=1", "/api/users/1'--", '/api/campaigns/9999999999999999999']) {
      const res = await ctx.get(path);
      expect([400, 404], `${path} → ${res.status()}`).toContain(res.status());
    }
  });
});
