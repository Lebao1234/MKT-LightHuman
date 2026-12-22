import { test, expect, expectStatus } from './support/fixtures';

/* PUSH-xx — thông báo đẩy (PushController + schemas/notification). Server test không có
   khoá VAPID nên chạy ở chế độ "chưa bật"; đường gửi thật được kiểm bằng script riêng. */

const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };

test.describe('Thông báo đẩy', () => {
  test('PUSH-01 server chưa cấu hình VAPID: public-key báo tắt, đăng ký → 503, huỷ vẫn 200', async ({ as }) => {
    const a = await as('userA');
    const info = await expectStatus(await a.get('/api/push/public-key'), 200);
    expect(info).toEqual({ enabled: false, public_key: null });
    await expectStatus(await a.post('/api/push/subscribe', { data: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: KEYS } }), 503);
    await expectStatus(await a.post('/api/push/unsubscribe', { data: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123' } }), 200);
  });

  test('PUSH-02 chặn SSRF: endpoint phải là HTTPS tới push service chính thức', async ({ as }) => {
    const a = await as('userA');
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/x',          // không phải https
      'https://127.0.0.1:5056/api/auth/logout',          // địa chỉ nội bộ
      'https://evil.example.com/push',                   // tên miền lạ
      'https://fcm.googleapis.com.evil.com/fcm/send/x',  // giả dạng tên miền
      'javascript:alert(1)',
    ]) {
      await expectStatus(await a.post('/api/push/subscribe', { data: { endpoint, keys: KEYS } }), 400);
    }
    // Khoá sai định dạng / trường lạ
    await expectStatus(await a.post('/api/push/subscribe', { data: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'không hợp lệ!', auth: 'x' } } }), 400);
    await expectStatus(await a.post('/api/push/subscribe', { data: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: KEYS, user_id: 1 } }), 400);
  });

  test('PUSH-03 chưa đăng nhập → 401', async ({ anon }) => {
    await expectStatus(await anon.get('/api/push/public-key'), 401);
    await expectStatus(await anon.post('/api/push/test'), 401);
  });
});
