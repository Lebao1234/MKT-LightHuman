import { test, expect, expectStatus, uniq } from './support/fixtures';

/* CUS-xx — khách hàng, người liên hệ, tệp (CustomerController.ts + assertCanEditCustomer) */

// MST duy nhất mỗi lần chạy: 10 chữ số
const taxCode = () => String(Date.now()).slice(-9).padStart(10, '3');

test.describe('Khách hàng', () => {
  test('CUS-01 tạo khách kèm người liên hệ: người đầu tiên tự là liên hệ chính', async ({ as, idOf }) => {
    const a = await as('userA');
    const c = await expectStatus(
      await a.post('/api/customers', {
        data: {
          name: uniq('Cty TNHH An Phát'),
          industry: 'Bán lẻ',
          tax_code: taxCode(),
          contacts: [{ name: 'Chị Lan', phone: '0901 234 567' }, { name: 'Anh Minh', email: 'minh@anphat.vn' }],
        },
      }),
      201
    );
    expect(c).toMatchObject({ customer_type: 'BUSINESS', status: 'ACTIVE', stage: 'LEAD', owner_id: await idOf('userA'), can_edit: true });
    const detail = await expectStatus(await a.get(`/api/customers/${c.id}`), 200);
    const primary = detail.contacts.filter((x: { is_primary: boolean }) => x.is_primary);
    expect(primary).toHaveLength(1);
    expect(primary[0].name).toBe('Chị Lan');
  });

  test('CUS-02 validate: MST sai, email sai, website javascript:, 2 liên hệ chính, trường lạ → 400', async ({ as }) => {
    const a = await as('userA');
    const bad = [
      { name: 'X', tax_code: '12345' },
      { name: 'X', website: 'javascript:alert(1)' },
      { name: 'X', contacts: [{ name: 'A', email: 'khong-phai-email' }] },
      { name: 'X', contacts: [{ name: 'A', is_primary: true }, { name: 'B', is_primary: true }] },
      { name: 'X', hacker: true },
      { name: '' },
    ];
    for (const data of bad) await expectStatus(await a.post('/api/customers', { data }), 400);
  });

  test('CUS-03 MST trùng → 409 kèm tên khách đã có', async ({ as }) => {
    const a = await as('userA');
    const mst = taxCode().replace(/^./, '4');
    const name = uniq('Cty Gốc');
    await expectStatus(await a.post('/api/customers', { data: { name, tax_code: mst } }), 201);
    const dup = await expectStatus(await a.post('/api/customers', { data: { name: 'Cty Trùng', tax_code: mst } }), 409);
    expect(dup.error).toContain(name);
  });

  test('CUS-04 người khác (không phải quản lý) xem được nhưng không sửa/xoá → 403', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const c = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Của A') } }), 201);
    const seen = await expectStatus(await b.get(`/api/customers/${c.id}`), 200);
    expect(seen.can_edit).toBe(false);
    await expectStatus(await b.put(`/api/customers/${c.id}`, { data: { stage: 'WON' } }), 403);
    await expectStatus(await b.delete(`/api/customers/${c.id}`), 403);
    await expectStatus(await b.post(`/api/customers/${c.id}/contacts`, { data: { name: 'Lén' } }), 403);
  });

  test('CUS-05 nhân viên không được giao khách cho người khác; admin thì được', async ({ as, idOf }) => {
    const a = await as('userA');
    const admin = await as('admin');
    const bId = await idOf('userB');
    await expectStatus(await a.post('/api/customers', { data: { name: 'X', owner_id: bId } }), 403);
    const c = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Giao lại') } }), 201);
    await expectStatus(await a.put(`/api/customers/${c.id}`, { data: { owner_id: bId } }), 403);
    const moved = await expectStatus(await admin.put(`/api/customers/${c.id}`, { data: { owner_id: bId } }), 200);
    expect(moved.owner_id).toBe(bId);
    // giờ B sửa được
    await expectStatus(await (await as('userB')).put(`/api/customers/${c.id}`, { data: { stage: 'CONTACTED' } }), 200);
  });

  test('CUS-06 sửa một phần giữ trường khác; "" xoá giá trị', async ({ as }) => {
    const a = await as('userA');
    const c = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Partial KH'), industry: 'Giáo dục', address: 'Q1' } }), 201);
    const u1 = await expectStatus(await a.put(`/api/customers/${c.id}`, { data: { stage: 'PROPOSAL' } }), 200);
    expect(u1).toMatchObject({ industry: 'Giáo dục', address: 'Q1', stage: 'PROPOSAL' });
    const u2 = await expectStatus(await a.put(`/api/customers/${c.id}`, { data: { address: '' } }), 200);
    expect(u2.address).toBeNull();
  });

  test('CUS-07 tìm kiếm theo SĐT người liên hệ và MST; lọc theo giai đoạn', async ({ as }) => {
    const a = await as('userA');
    const phone = `09${String(Date.now()).slice(-8)}`;
    const mst = taxCode().replace(/^./, '5');
    const c = await expectStatus(
      await a.post('/api/customers', { data: { name: uniq('Tìm Kiếm'), tax_code: mst, stage: 'NEGOTIATION', contacts: [{ name: 'Liên hệ', phone }] } }),
      201
    );
    const byPhone = await expectStatus(await a.get(`/api/customers?search=${phone}`), 200);
    expect(byPhone.data.map((x: { id: number }) => x.id)).toEqual([c.id]);
    const byTax = await expectStatus(await a.get(`/api/customers?search=${mst}`), 200);
    expect(byTax.data.map((x: { id: number }) => x.id)).toEqual([c.id]);
    const byStage = await expectStatus(await a.get('/api/customers?stage=NEGOTIATION&limit=200'), 200);
    expect(byStage.data.every((x: { stage: string }) => x.stage === 'NEGOTIATION')).toBe(true);
    expect(byStage).toMatchObject({ page: 1, limit: 200 });
  });

  test('CUS-08 liên hệ chính: thêm người mới là chính → người cũ bỏ chính; xoá người chính → người cũ nhất lên thay', async ({ as }) => {
    const a = await as('userA');
    const c = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Liên hệ'), contacts: [{ name: 'Một' }, { name: 'Hai' }] } }), 201);
    const ba = await expectStatus(await a.post(`/api/customers/${c.id}/contacts`, { data: { name: 'Ba', is_primary: true } }), 201);
    let d = await expectStatus(await a.get(`/api/customers/${c.id}`), 200);
    expect(d.contacts.filter((x: { is_primary: boolean }) => x.is_primary).map((x: { name: string }) => x.name)).toEqual(['Ba']);
    await expectStatus(await a.delete(`/api/customers/${c.id}/contacts/${ba.id}`), 200);
    d = await expectStatus(await a.get(`/api/customers/${c.id}`), 200);
    expect(d.contacts.filter((x: { is_primary: boolean }) => x.is_primary).map((x: { name: string }) => x.name)).toEqual(['Một']);
  });

  test('CUS-09 liên hệ của khách khác → 404 (không sửa chéo)', async ({ as }) => {
    const a = await as('userA');
    const c1 = await expectStatus(await a.post('/api/customers', { data: { name: uniq('K1'), contacts: [{ name: 'X' }] } }), 201);
    const c2 = await expectStatus(await a.post('/api/customers', { data: { name: uniq('K2') } }), 201);
    const d1 = await expectStatus(await a.get(`/api/customers/${c1.id}`), 200);
    await expectStatus(await a.put(`/api/customers/${c2.id}/contacts/${d1.contacts[0].id}`, { data: { name: 'Y' } }), 404);
  });

  test('CUS-10 upload không kèm file → 400 (không chạm Storage)', async ({ as }) => {
    const a = await as('userA');
    const c = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Upload') } }), 201);
    await expectStatus(await a.post(`/api/customers/${c.id}/documents`, { multipart: { note: 'không có file' } }), 400);
  });

  test('CUS-11 xoá hàng loạt: phần của người khác vào failed; admin xoá được hết', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const admin = await as('admin');
    const mine = await expectStatus(await a.post('/api/customers', { data: { name: uniq('Xoá A') } }), 201);
    const other = await expectStatus(await b.post('/api/customers', { data: { name: uniq('Xoá B') } }), 201);
    const r = await expectStatus(await a.post('/api/customers/bulk-delete', { data: { ids: [mine.id, other.id] } }), 200);
    expect(r.deleted).toEqual([mine.id]);
    expect(r.failed.map((f: { id: number }) => f.id)).toEqual([other.id]);
    const r2 = await expectStatus(await admin.post('/api/customers/bulk-delete', { data: { ids: [other.id] } }), 200);
    expect(r2.deleted).toEqual([other.id]);
    await expectStatus(await admin.get(`/api/customers/${other.id}`), 404);
  });
});
