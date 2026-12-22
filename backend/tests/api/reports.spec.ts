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

  test('REP-03 báo cáo tháng: ?month=YYYY-MM lấy đúng tháng (giờ VN), so với TRỌN tháng trước; tháng sai → 400', async ({ as }) => {
    const a = await as('userA');
    const r = await expectStatus(await a.get('/api/reports/overview?month=2025-03'), 200);
    expect(r.period.start).toBe(new Date('2025-03-01T00:00:00+07:00').toISOString());
    expect(r.period.end).toBe(new Date('2025-04-01T00:00:00+07:00').toISOString());
    expect(r.period.previous_start).toBe(new Date('2025-02-01T00:00:00+07:00').toISOString());
    expect(r.trend).toHaveLength(31);

    const jan = await expectStatus(await a.get('/api/reports/overview?month=2025-01'), 200);
    expect(jan.period.previous_start).toBe(new Date('2024-12-01T00:00:00+07:00').toISOString());

    await expectStatus(await a.get('/api/reports/overview?month=2025-13'), 400);
    await expectStatus(await a.get('/api/reports/overview?month=03-2025'), 400);
    await expectStatus(await a.get('/api/reports/monthly-overview?month=2025-03'), 200);
  });
});
