import { test, expect, expectStatus, uniq } from './support/fixtures';

/* TASK-xx — công việc: quyền xem/sửa/xoá theo owner/assignee/collaborator (TaskController.ts) */

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

test.describe('Công việc', () => {
  test('TASK-01 tạo việc tối thiểu → 201, mặc định TODO/NORMAL, owner = mình, có cờ quyền', async ({ as, idOf }) => {
    const ctx = await as('userA');
    const t = await expectStatus(await ctx.post('/api/tasks', { data: { title: uniq('Việc A') } }), 201);
    expect(t).toMatchObject({ status: 'TODO', priority: 'NORMAL', owner_id: await idOf('userA'), assignee_id: null, can_edit: true, can_delete: true });
  });

  test('TASK-02 validate: thiếu tiêu đề, kết thúc trước bắt đầu, trường lạ → 400', async ({ as }) => {
    const ctx = await as('userA');
    await expectStatus(await ctx.post('/api/tasks', { data: { title: '   ' } }), 400);
    await expectStatus(await ctx.post('/api/tasks', { data: { title: 'x', start_at: inHours(5), end_at: inHours(1) } }), 400);
    await expectStatus(await ctx.post('/api/tasks', { data: { title: 'x', owner_id: 1 } }), 400);
    await expectStatus(await ctx.post('/api/tasks', { data: { title: 'x', status: 'XONG' } }), 400);
  });

  test('TASK-03 giao cho chính mình = không giao; giao cho user chưa duyệt → 404', async ({ as, idOf }) => {
    const ctx = await as('userA');
    const self = await expectStatus(await ctx.post('/api/tasks', { data: { title: uniq('Tự làm'), assignee_id: await idOf('userA') } }), 201);
    expect(self.assignee_id).toBeNull();
    await expectStatus(await ctx.post('/api/tasks', { data: { title: 'x', assignee_id: await idOf('pending') } }), 404);
  });

  test('TASK-04 việc riêng: người khác không thấy, sửa/xoá trả 404 (không lộ tồn tại)', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Bí mật') } }), 201);
    const list = await expectStatus(await b.get('/api/tasks?view=team&limit=500'), 200);
    expect(list.data.map((x: { id: number }) => x.id)).not.toContain(t.id);
    await expectStatus(await b.put(`/api/tasks/${t.id}`, { data: { title: 'hack' } }), 404);
    await expectStatus(await b.delete(`/api/tasks/${t.id}`), 404);
  });

  test('TASK-05 assignee sửa được nhưng không đổi người thực hiện, không xoá được', async ({ as, idOf }) => {
    const a = await as('userA');
    const b = await as('userB');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Giao B'), assignee_id: await idOf('userB') } }), 201);
    const upd = await expectStatus(await b.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    expect(upd.status).toBe('DONE');
    expect(upd.completed_at).not.toBeNull();
    await expectStatus(await b.put(`/api/tasks/${t.id}`, { data: { assignee_id: await idOf('admin') } }), 403);
    await expectStatus(await b.delete(`/api/tasks/${t.id}`), 403);
    await expectStatus(await a.delete(`/api/tasks/${t.id}`), 200);
  });

  test('TASK-06 người được giao nhận thông báo', async ({ as, idOf }) => {
    const a = await as('userA');
    const b = await as('userB');
    const title = uniq('Báo B');
    await expectStatus(await a.post('/api/tasks', { data: { title, assignee_id: await idOf('userB') } }), 201);
    const notis = await expectStatus(await b.get('/api/notifications'), 200);
    const arr = Array.isArray(notis) ? notis : notis.data ?? notis.notifications;
    expect(arr.some((n: { ref_title?: string }) => n.ref_title === title)).toBe(true);
  });

  test('TASK-07 người phối hợp thấy việc nhưng không sửa được', async ({ as, idOf }) => {
    const a = await as('userA');
    const b = await as('userB');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Phối hợp'), collaborator_ids: [await idOf('userB')] } }), 201);
    const list = await expectStatus(await b.get('/api/tasks?view=team&limit=500'), 200);
    expect(list.data.map((x: { id: number }) => x.id)).toContain(t.id);
    await expectStatus(await b.put(`/api/tasks/${t.id}`, { data: { title: 'sửa' } }), 403);
  });

  test('TASK-08 leader (tasks.team) xem/sửa/xoá việc của cả team', async ({ as }) => {
    const a = await as('userA');
    const leader = await as('leader');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Của A') } }), 201);
    const list = await expectStatus(await leader.get('/api/tasks?view=team&limit=500'), 200);
    expect(list.data.map((x: { id: number }) => x.id)).toContain(t.id);
    await expectStatus(await leader.put(`/api/tasks/${t.id}`, { data: { priority: 'HIGH' } }), 200);
    await expectStatus(await leader.delete(`/api/tasks/${t.id}`), 200);
  });

  test('TASK-09 sửa một phần giữ nguyên trường khác; "" xoá giá trị', async ({ as }) => {
    const a = await as('userA');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Partial'), location: 'Phòng họp 1', note: 'ghi chú' } }), 201);
    const u1 = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { priority: 'LOW' } }), 200);
    expect(u1).toMatchObject({ location: 'Phòng họp 1', note: 'ghi chú', priority: 'LOW' });
    const u2 = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { location: '' } }), 200);
    expect(u2.location).toBeNull();
  });

  test('TASK-10 lịch: lọc from/to trả đúng việc trong khoảng, kể cả việc chỉ có hạn chót', async ({ as }) => {
    const a = await as('userA');
    const timed = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Có giờ'), start_at: inHours(48), end_at: inHours(49) } }), 201);
    const dueOnly = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Hạn chót'), due_at: inHours(50) } }), 201);
    const far = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Xa'), start_at: inHours(24 * 40) } }), 201);
    const q = `from=${encodeURIComponent(inHours(24))}&to=${encodeURIComponent(inHours(72))}&limit=500`;
    const ids = (await expectStatus(await a.get(`/api/tasks?${q}`), 200)).data.map((x: { id: number }) => x.id);
    expect(ids).toEqual(expect.arrayContaining([timed.id, dueOnly.id]));
    expect(ids).not.toContain(far.id);
  });

  test('TASK-11 scope=overdue và /tasks/summary đếm việc trễ', async ({ as }) => {
    const a = await as('userA');
    const late = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Trễ'), due_at: inHours(-48) } }), 201);
    const done = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Trễ nhưng xong'), due_at: inHours(-48), status: 'DONE' } }), 201);
    const ids = (await expectStatus(await a.get('/api/tasks?scope=overdue&limit=500'), 200)).data.map((x: { id: number }) => x.id);
    expect(ids).toContain(late.id);
    expect(ids).not.toContain(done.id);
    const sum = await expectStatus(await a.get('/api/tasks/summary'), 200);
    expect(sum.overdueCount).toBeGreaterThanOrEqual(1);
  });

  test('TASK-12 xoá hàng loạt: trả deleted/failed đúng quyền từng việc', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const mine = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Xoá 1') } }), 201);
    const notMine = await expectStatus(await b.post('/api/tasks', { data: { title: uniq('Của B') } }), 201);
    const r = await expectStatus(await a.post('/api/tasks/bulk-delete', { data: { ids: [mine.id, notMine.id, 99999999] } }), 200);
    expect(r.deleted).toEqual([mine.id]);
    expect(r.failed.map((f: { id: number }) => f.id).sort()).toEqual([notMine.id, 99999999].sort());
  });

  test('TASK-13 id không hợp lệ → 400', async ({ as }) => {
    const a = await as('userA');
    await expectStatus(await a.put('/api/tasks/abc', { data: { title: 'x' } }), 400);
    await expectStatus(await a.delete('/api/tasks/-1'), 400);
  });
});
