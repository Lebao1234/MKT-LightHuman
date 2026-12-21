import { test, expect, expectStatus, uniq, vnYmd } from './support/fixtures';

/* QR-xx — QR báo cáo team (admin) và QR kế hoạch chiến dịch (admin/leader).
   Token chỉ nằm trong ảnh QR (API không trả), nên test đọc token từ DB test. */

const isPngDataUrl = (s: string) => {
  expect(s).toMatch(/^data:image\/png;base64,/);
  const buf = Buffer.from(s.split(',')[1], 'base64');
  expect(buf.subarray(1, 4).toString()).toBe('PNG');
  return buf;
};

/** Ngày YYYY-MM-DD theo VN của một mốc ISO. */
const vnDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);

test.describe('QR báo cáo team', () => {
  test('QR-01 tạo QR theo ngày: start_date = đúng ngày chọn (giờ VN), ảnh PNG, không lộ token', async ({ as }) => {
    const admin = await as('admin');
    const date = vnYmd(2); // khác hôm nay — đúng tình huống lỗi "luôn in ngày tạo"
    const r = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date } }), 201);
    expect(r.period).toBe('DAY');
    expect(vnDay(r.start_date)).toBe(date);
    expect(vnDay(r.end_date)).toBe(date);
    isPngDataUrl(r.qr);
    expect(JSON.stringify(r)).not.toMatch(/[a-f0-9]{32}/); // token không nằm trong JSON
  });

  test('QR-02 tạo QR theo tuần: start_date là thứ Hai, end_date là Chủ nhật', async ({ as }) => {
    const admin = await as('admin');
    const r = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'WEEK', date: '2026-12-24' } }), 201);
    expect(vnDay(r.start_date)).toBe('2026-12-21');
    expect(vnDay(r.end_date)).toBe('2026-12-27');
  });

  test('QR-03 ảnh QR khác nhau theo ngày kỳ báo cáo (số giữa QR đổi theo ngày)', async ({ as, db }) => {
    const admin = await as('admin');
    const a = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date: '2026-12-17' } }), 201);
    const b = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date: '2026-12-18' } }), 201);
    expect(vnDay(a.start_date)).toBe('2026-12-17');
    expect(vnDay(b.start_date)).toBe('2026-12-18');
    // created_at cùng ngày nhưng kỳ khác → nhãn khác (không còn lấy theo ngày tạo)
    const rows = await db.query('SELECT created_at FROM team_report_shares WHERE id = ANY($1)', [[a.id, b.id]]);
    expect(new Set(rows.rows.map((x) => vnDay(x.created_at.toISOString()))).size).toBe(1);
  });

  test('QR-04 validate ngày và kỳ → 400; không phải admin → 403', async ({ as }) => {
    const admin = await as('admin');
    await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date: '17/12/2026' } }), 400);
    await expectStatus(await admin.post('/api/team-reports', { data: { period: 'MONTH', date: '2026-12-17' } }), 400);
    await expectStatus(await (await as('leader')).post('/api/team-reports', { data: { period: 'DAY', date: '2026-12-17' } }), 403);
  });

  test('QR-05 link công khai: HTML no-store; ?format=docx trả Word; thu hồi → 404', async ({ as, anon, db }) => {
    const admin = await as('admin');
    const r = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date: vnYmd(0) } }), 201);
    const { rows } = await db.query('SELECT token FROM team_report_shares WHERE id = $1', [r.id]);
    const url = `/api/public/team-report/${rows[0].token}`;

    const page = await anon.get(url);
    expect(page.status()).toBe(200);
    expect(page.headers()['content-type']).toContain('text/html');
    expect(page.headers()['cache-control']).toBe('no-store');
    expect(page.headers()['x-robots-tag']).toContain('noindex');

    const docx = await anon.get(`${url}?format=docx`);
    expect(docx.status()).toBe(200);
    expect(docx.headers()['content-type']).toContain('wordprocessingml');
    expect((await docx.body()).subarray(0, 2).toString()).toBe('PK'); // file zip hợp lệ

    const revoked = await expectStatus(await admin.delete(`/api/team-reports/${r.id}`), 200);
    expect(revoked).toMatchObject({ revoked: true, qr: null });
    expect((await anon.get(url)).status()).toBe(404);
  });

  test('QR-06 token sai định dạng / không tồn tại → 404 trang báo hết hiệu lực', async ({ anon }) => {
    expect((await anon.get('/api/public/team-report/abc')).status()).toBe(404);
    expect((await anon.get(`/api/public/team-report/${'0'.repeat(32)}`)).status()).toBe(404);
  });

  test('QR-07 báo cáo phản ánh dữ liệu live: việc tạo SAU khi tạo QR vẫn hiện khi quét', async ({ as, anon, db }) => {
    const admin = await as('admin');
    const date = vnYmd(1);
    const r = await expectStatus(await admin.post('/api/team-reports', { data: { period: 'DAY', date } }), 201);
    const title = uniq('Việc sau QR');
    await expectStatus(await (await as('userA')).post('/api/tasks', { data: { title, start_at: `${date}T03:00:00.000Z` } }), 201);
    const { rows } = await db.query('SELECT token FROM team_report_shares WHERE id = $1', [r.id]);
    const html = await (await anon.get(`/api/public/team-report/${rows[0].token}`)).text();
    expect(html).toContain(title);
  });
});

test.describe('QR kế hoạch chiến dịch', () => {
  test('QR-10 leader tạo QR kế hoạch; user thường 403; chiến dịch không tồn tại 404', async ({ as, anon, db }) => {
    const leader = await as('leader');
    const camp = await expectStatus(await leader.post('/api/campaigns', { data: { name: uniq('Chiến dịch Tết') } }), 201);
    const share = await expectStatus(await leader.post(`/api/campaigns/${camp.id}/plan-shares`), 201);
    isPngDataUrl(share.qr);
    await expectStatus(await (await as('userA')).post(`/api/campaigns/${camp.id}/plan-shares`), 403);
    await expectStatus(await leader.post('/api/campaigns/99999999/plan-shares'), 404);

    const { rows } = await db.query('SELECT token FROM campaign_plan_shares WHERE id = $1', [share.id]);
    const page = await anon.get(`/api/public/campaign-plan/${rows[0].token}`);
    expect(page.status()).toBe(200);
    expect(await page.text()).toContain(camp.name);

    await expectStatus(await leader.delete(`/api/campaign-plan-shares/${share.id}`), 200);
    expect((await anon.get(`/api/public/campaign-plan/${rows[0].token}`)).status()).toBe(404);
  });
});
