import { test, expect, expectStatus, uniq } from './support/fixtures';

/* CAL-xx — lịch nội dung: bộ lọc cal_from/cal_to và unscheduled của GET /posts (PostController.list) */

// Mốc cố định xa hiện tại để không lẫn với dữ liệu của test khác
const at = (ymd: string, hm = '09:00') => new Date(`${ymd}T${hm}:00+07:00`).toISOString();
const ids = (list: { data: { id: number }[] }) => list.data.map((p) => p.id);

test.describe('Lịch nội dung', () => {
  test('CAL-01 cal_from/cal_to lấy bài theo ngày dự kiến, ngày đăng hoặc hạn duyệt trong khoảng', async ({ as }) => {
    // Leader: người thường không được tạo thẳng bài PUBLISHED khi chưa duyệt
    const ctx = await as('leader');
    const create = async (data: Record<string, unknown>) =>
      (await expectStatus(await ctx.post('/api/posts', { data: { title: uniq('Lịch'), ...data } }), 201)).id as number;

    const scheduled = await create({ scheduled_at: at('2031-03-10') });
    const published = await create({ status: 'PUBLISHED', published_at: at('2031-03-12', '23:30') });
    const reviewOnly = await create({ review_due_at: at('2031-03-14') });
    const outside = await create({ scheduled_at: at('2031-04-02') });
    const noDate = await create({});

    const q = `cal_from=${encodeURIComponent(at('2031-03-01', '00:00'))}&cal_to=${encodeURIComponent(at('2031-03-31', '23:59'))}&limit=500`;
    const inMarch = ids(await expectStatus(await ctx.get(`/api/posts?${q}`), 200));

    expect(inMarch).toEqual(expect.arrayContaining([scheduled, published, reviewOnly]));
    expect(inMarch).not.toContain(outside);
    expect(inMarch).not.toContain(noDate);
  });

  test('CAL-02 unscheduled=true chỉ trả bài chưa có ngày dự kiến lẫn ngày đăng', async ({ as }) => {
    const ctx = await as('userA');
    const noDate = (await expectStatus(await ctx.post('/api/posts', { data: { title: uniq('Chưa lịch') } }), 201)).id;
    const dated = (await expectStatus(await ctx.post('/api/posts', { data: { title: uniq('Có lịch'), scheduled_at: at('2031-05-01') } }), 201)).id;

    const list = ids(await expectStatus(await ctx.get('/api/posts?unscheduled=true&mine=true&limit=500'), 200));
    expect(list).toContain(noDate);
    expect(list).not.toContain(dated);
  });

  test('CAL-03 kéo thả = PUT chỉ scheduled_at: người được sửa dời được, người khác bị chặn, bỏ lịch bằng null', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const post = await expectStatus(await a.post('/api/posts', { data: { title: uniq('Dời lịch'), scheduled_at: at('2031-06-01', '15:45') } }), 201);

    const moved = await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { scheduled_at: at('2031-06-03', '15:45') } }), 200);
    expect(moved.scheduled_at).toBe(at('2031-06-03', '15:45'));
    expect(moved.title).toBe(post.title);

    await expectStatus(await b.put(`/api/posts/${post.id}`, { data: { scheduled_at: at('2031-06-05') } }), 403);

    const cleared = await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { scheduled_at: null } }), 200);
    expect(cleared.scheduled_at).toBeNull();
  });

  test('CAL-04 thời điểm sai định dạng → 400', async ({ as }) => {
    const ctx = await as('userA');
    await expectStatus(await ctx.get('/api/posts?cal_from=khong-phai-ngay'), 400);
    await expectStatus(await ctx.get('/api/posts?unscheduled=co'), 400);
  });
});
