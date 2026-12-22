import { test, expect, expectStatus, uniq } from './support/fixtures';

/* PERM-xx — phân quyền theo vai trò / quyền lẻ; USER-xx — quản trị tài khoản */

test.describe('Phân quyền theo vai trò', () => {
  test('PERM-01 route chỉ admin: leader và user đều 403', async ({ as }) => {
    for (const who of ['leader', 'userA'] as const) {
      const ctx = await as(who);
      await expectStatus(await ctx.get('/api/users/pending'), 403);
      await expectStatus(await ctx.get('/api/team-reports'), 403);
      await expectStatus(await ctx.post('/api/users', { data: { email: 'x@test.local', password: 'Kiem#Thu2026' } }), 403);
    }
    await expectStatus(await (await as('admin')).get('/api/users/pending'), 200);
  });

  test('PERM-02 user không có quyền media/tasks/customers → 403', async ({ as }) => {
    const ctx = await as('noPerm');
    for (const path of ['/api/channels', '/api/campaigns', '/api/posts', '/api/tasks', '/api/customers', '/api/assets']) {
      await expectStatus(await ctx.get(path), 403);
    }
  });

  test('PERM-03 quyền mặc định của user: xem được media, việc, khách hàng, tài nguyên', async ({ as }) => {
    const ctx = await as('userA');
    for (const path of ['/api/channels', '/api/campaigns', '/api/tasks', '/api/customers', '/api/assets']) {
      await expectStatus(await ctx.get(path), 200);
    }
  });

  test('PERM-04 leader có quyền tasks.team (báo cáo tuần), user thường thì không', async ({ as }) => {
    await expectStatus(await (await as('leader')).get('/api/reports/leader-weekly'), 200);
    await expectStatus(await (await as('userA')).get('/api/reports/leader-weekly'), 403);
  });

  test('PERM-05 nhóm quyền trả đủ nhóm "Khách hàng"', async ({ as }) => {
    const groups = await expectStatus(await (await as('userA')).get('/api/permissions/groups'), 200);
    const list = Array.isArray(groups) ? groups : groups.groups ?? groups.data;
    expect(list.map((g: { key: string }) => g.key)).toEqual(expect.arrayContaining(['media', 'tasks', 'customers']));
  });
});

test.describe('Quản trị tài khoản (admin)', () => {
  test('USER-01 tạo user: mật khẩu yếu / chứa email → 400; hợp lệ → 201; trùng email → 400', async ({ as }) => {
    const admin = await as('admin');
    const email = `${uniq('tao').replace(/\s/g, '')}@test.local`;
    await expectStatus(await admin.post('/api/users', { data: { email, password: 'abc' } }), 400);
    await expectStatus(await admin.post('/api/users', { data: { email: 'hoang@test.local', password: 'Hoang#2026x' } }), 400);
    const created = await expectStatus(await admin.post('/api/users', { data: { email, name: 'User Tạo Mới', password: 'Kiem#Thu2026', approved: true } }), 201);
    expect(JSON.stringify(created)).not.toContain('Kiem#Thu2026');
    await expectStatus(await admin.post('/api/users', { data: { email, password: 'Kiem#Thu2026' } }), 400);
  });

  test('USER-02 PUT /users/:id không cho đổi mật khẩu (strict) → 400', async ({ as, idOf }) => {
    const ctx = await as('userA');
    await expectStatus(await ctx.put(`/api/users/${await idOf('userA')}`, { data: { password: 'Moi#Matkhau99' } }), 400);
  });

  test('USER-03 user không sửa được hồ sơ người khác; không tự nâng vai trò', async ({ as, idOf }) => {
    const ctx = await as('userA');
    await expectStatus(await ctx.put(`/api/users/${await idOf('userB')}`, { data: { name: 'Đổi Tên Trộm' } }), 403);
    await expectStatus(await ctx.put(`/api/users/${await idOf('userA')}`, { data: { role: 'admin' } }), 403);
  });

  test('USER-04 admin đổi quyền lẻ có hiệu lực ngay (không trễ 60s)', async ({ as, idOf }) => {
    const admin = await as('admin');
    const noPermId = await idOf('noPerm');
    const noPerm = await as('noPerm');
    await expectStatus(await noPerm.get('/api/customers'), 403);
    await expectStatus(await admin.patch(`/api/users/${noPermId}/permissions`, { data: { permissions: ['customers.view'] } }), 200);
    await expectStatus(await noPerm.get('/api/customers'), 200);
    // trả lại như cũ cho các test khác
    await expectStatus(await admin.patch(`/api/users/${noPermId}/permissions`, { data: { permissions: [] } }), 200);
    await expectStatus(await noPerm.get('/api/customers'), 403);
  });

  test('USER-05 quyền không tồn tại / vai trò lạ → 400', async ({ as, idOf }) => {
    const admin = await as('admin');
    const id = await idOf('noPerm');
    await expectStatus(await admin.patch(`/api/users/${id}/permissions`, { data: { permissions: ['god.mode'] } }), 400);
    await expectStatus(await admin.patch(`/api/users/${id}/role`, { data: { role: 'superadmin' } }), 400);
  });

  test('USER-06 admin không tự xoá chính mình', async ({ as, idOf }) => {
    await expectStatus(await (await as('admin')).delete(`/api/users/${await idOf('admin')}`), 400);
  });
});
