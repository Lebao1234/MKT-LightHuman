import { test, expect, expectStatus, uniq } from './support/fixtures';

/* RPT-xx — việc lặp lại: đánh Xong thì sinh lần kế tiếp (TaskController.Update + helpers/taskRepeat.ts) */

const DAY = 86_400_000;
// Mốc giờ VN cố định ở tương lai xa để không phụ thuộc hôm nay
const at = (ymd: string, hm = '17:00') => new Date(`${ymd}T${hm}:00+07:00`).toISOString();

type Task = { id: number; title: string; status: string; due_at: string | null; start_at: string | null; end_at: string | null; repeat_rule: string | null; repeat_parent_id: number | null };
type Ctx = { get: (url: string) => Promise<import('@playwright/test').APIResponse> };

/** Không có GET /tasks/:id: tìm trong "việc của tôi" và "việc tôi giao". */
const findTask = async (ctx: Ctx, id: number): Promise<Task> => {
  for (const view of ['mine', 'assigned_by_me']) {
    const list = await expectStatus(await ctx.get(`/api/tasks?view=${view}&limit=500`), 200);
    const hit = list.data.find((x: Task) => x.id === id);
    if (hit) return hit;
  }
  throw new Error(`Không thấy công việc ${id}`);
};

test.describe('Việc lặp lại', () => {
  test('RPT-01 lặp hằng tuần: Xong → tạo lần kế tiếp +7 ngày, TODO, giữ nội dung và người làm', async ({ as, idOf }) => {
    const a = await as('userA');
    const t = await expectStatus(await a.post('/api/tasks', {
      data: { title: uniq('Báo cáo tuần'), due_at: at('2031-03-03'), repeat_rule: 'WEEKLY', assignee_id: await idOf('userB'), priority: 'HIGH' },
    }), 201);
    expect(t.repeat_rule).toBe('WEEKLY');

    const done = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    expect(done.next_occurrence).toBeTruthy();
    expect(done.next_occurrence.due_at).toBe(at('2031-03-10'));

    const next = await findTask(a, done.next_occurrence.id);
    expect(next).toMatchObject({ title: t.title, status: 'TODO', repeat_rule: 'WEEKLY', repeat_parent_id: t.id, assignee_id: await idOf('userB'), priority: 'HIGH' });
  });

  test('RPT-02 Xong → mở lại → Xong lần nữa: không sinh trùng, trả lại đúng lần kế tiếp cũ', async ({ as }) => {
    const a = await as('userA');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Họp giao ban'), due_at: at('2031-04-01'), repeat_rule: 'DAILY' } }), 201);
    const first = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'TODO' } }), 200);
    const again = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    expect(again.next_occurrence.id).toBe(first.next_occurrence.id);

    const list = await expectStatus(await a.get('/api/tasks?view=mine&limit=500'), 200);
    expect(list.data.filter((x: Task) => x.repeat_parent_id === t.id)).toHaveLength(1);
  });

  test('RPT-03 ngày làm việc: thứ Sáu → thứ Hai; khung giờ giữ nguyên độ dài', async ({ as }) => {
    const a = await as('userA');
    // 2031-03-07 là thứ Sáu
    const t = await expectStatus(await a.post('/api/tasks', {
      data: { title: uniq('Trực fanpage'), start_at: at('2031-03-07', '09:00'), end_at: at('2031-03-07', '10:30'), repeat_rule: 'WEEKDAYS' },
    }), 201);
    const done = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    const next = await findTask(a, done.next_occurrence.id);
    expect(next.start_at).toBe(at('2031-03-10', '09:00'));
    expect(next.end_at).toBe(at('2031-03-10', '10:30'));
  });

  test('RPT-04 hằng tháng ngày 31 → ngày cuối tháng sau; quá repeat_until thì dừng', async ({ as }) => {
    const a = await as('userA');
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Chốt số liệu tháng'), due_at: at('2031-01-31'), repeat_rule: 'MONTHLY' } }), 201);
    const done = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    expect(done.next_occurrence.due_at).toBe(at('2031-02-28'));

    const last = await expectStatus(await a.post('/api/tasks', {
      data: { title: uniq('Lần cuối'), due_at: at('2031-05-05'), repeat_rule: 'WEEKLY', repeat_until: at('2031-05-10', '00:00') },
    }), 201);
    const stop = await expectStatus(await a.put(`/api/tasks/${last.id}`, { data: { status: 'DONE' } }), 200);
    expect(stop.next_occurrence).toBeNull();
  });

  test('RPT-05 xong trễ: lần kế tiếp nhảy tới mốc chưa qua; việc thường không sinh gì', async ({ as }) => {
    const a = await as('userA');
    const old = new Date(Date.now() - 10 * DAY).toISOString();
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Đăng story'), due_at: old, repeat_rule: 'DAILY' } }), 201);
    const done = await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { status: 'DONE' } }), 200);
    const todayVnStart = new Date(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00+07:00').getTime();
    expect(new Date(done.next_occurrence.due_at).getTime()).toBeGreaterThanOrEqual(todayVnStart);

    const plain = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Không lặp'), due_at: at('2031-06-01') } }), 201);
    const plainDone = await expectStatus(await a.put(`/api/tasks/${plain.id}`, { data: { status: 'DONE' } }), 200);
    expect(plainDone.next_occurrence).toBeNull();
  });

  test('RPT-06 việc lặp thiếu mốc ngày → 400 (khi tạo và khi sửa bỏ hết ngày); chu kỳ lạ → 400', async ({ as }) => {
    const a = await as('userA');
    await expectStatus(await a.post('/api/tasks', { data: { title: 'x', repeat_rule: 'WEEKLY' } }), 400);
    await expectStatus(await a.post('/api/tasks', { data: { title: 'x', due_at: at('2031-07-01'), repeat_rule: 'YEARLY' } }), 400);
    const t = await expectStatus(await a.post('/api/tasks', { data: { title: uniq('Có ngày'), due_at: at('2031-07-01'), repeat_rule: 'WEEKLY' } }), 201);
    await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { due_at: null } }), 400);
    await expectStatus(await a.put(`/api/tasks/${t.id}`, { data: { due_at: null, repeat_rule: null } }), 200);
  });
});
