import { test, expect, expectStatus } from './support/fixtures';

/* REP-xx — trang chủ (Bảng điều hành) đọc /reports/overview và /reports/monthly-overview */

test.describe('Báo cáo trang chủ', () => {
  test('REP-01 nhân viên thường xem được tổng hợp tháng (cả tiến độ từng người)', async ({ as }) => {
    const a = await as('userA');
    const m = await expectStatus(await a.get('/api/reports/monthly-overview'), 200);
    expect(Array.isArray(m.member_progress)).toBe(true);
    expect(m).toHaveProperty('alerts');
    expect(m).toHaveProperty('tasks.completion_rate');
    await expectStatus(await a.get('/api/reports/overview?range=month'), 200);
  });

  test('REP-02 không có quyền Truyền thông → 403 ở cả hai báo cáo', async ({ as }) => {
    const n = await as('noPerm');
    await expectStatus(await n.get('/api/reports/monthly-overview'), 403);
    await expectStatus(await n.get('/api/reports/overview?range=month'), 403);
  });
});
