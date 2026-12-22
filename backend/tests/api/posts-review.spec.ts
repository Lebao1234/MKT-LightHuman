import { test, expect, expectStatus, uniq } from './support/fixtures';

/* REV-xx — duyệt bài: POST /posts/:id/review và thông báo khi nộp duyệt (PostController.review) */

type Notif = { type: string; ref_type: string | null; ref_id: number | null; title: string };
type Note = { content: string };

test.describe('Duyệt bài', () => {
  test('REV-01 nộp bài sang Chờ duyệt → người duyệt (leader) nhận thông báo "review"', async ({ as }) => {
    const a = await as('userA');
    const leader = await as('leader');
    const post = await expectStatus(await a.post('/api/posts', { data: { title: uniq('Nộp duyệt') } }), 201);
    await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { status: 'REVIEW' } }), 200);

    const inbox: Notif[] = await expectStatus(await leader.get('/api/notifications'), 200);
    expect(inbox.some((n) => n.type === 'review' && n.ref_type === 'post' && n.ref_id === post.id)).toBe(true);
  });

  test('REV-02 người không có quyền duyệt → 403; bài không ở Chờ duyệt → 409', async ({ as }) => {
    const a = await as('userA');
    const b = await as('userB');
    const leader = await as('leader');
    const post = await expectStatus(await a.post('/api/posts', { data: { title: uniq('Chưa nộp') } }), 201);

    await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve' } }), 409);
    await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { status: 'REVIEW' } }), 200);
    await expectStatus(await b.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve' } }), 403);
    await expectStatus(await a.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve' } }), 403);
  });

  test('REV-03 trả lại: thiếu góp ý → 400; có góp ý → PRODUCING, ghi chú timeline, người viết nhận thông báo', async ({ as }) => {
    const a = await as('userA');
    const leader = await as('leader');
    const post = await expectStatus(await a.post('/api/posts', { data: { title: uniq('Trả lại') } }), 201);
    await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { status: 'REVIEW' } }), 200);

    await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'return' } }), 400);
    await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'return', comment: '   ' } }), 400);

    const returned = await expectStatus(
      await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'return', comment: 'Rút gọn caption còn 3 dòng' } }),
      200
    );
    expect(returned.status).toBe('PRODUCING');

    const notes: Note[] = await expectStatus(await a.get(`/api/notes?post_id=${post.id}`), 200);
    expect(notes.some((n) => n.content.includes('Rút gọn caption còn 3 dòng'))).toBe(true);

    const inbox: Notif[] = await expectStatus(await a.get('/api/notifications'), 200);
    expect(inbox.some((n) => n.type === 'review' && n.ref_id === post.id && n.title.includes('trả lại'))).toBe(true);
  });

  test('REV-04 duyệt → APPROVED; duyệt lần hai → 409; trường lạ → 400', async ({ as }) => {
    const a = await as('userA');
    const leader = await as('leader');
    const post = await expectStatus(await a.post('/api/posts', { data: { title: uniq('Duyệt') } }), 201);
    await expectStatus(await a.put(`/api/posts/${post.id}`, { data: { status: 'REVIEW' } }), 200);

    await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve', status: 'PUBLISHED' } }), 400);
    const approved = await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve' } }), 200);
    expect(approved.status).toBe('APPROVED');
    await expectStatus(await leader.post(`/api/posts/${post.id}/review`, { data: { decision: 'approve' } }), 409);
  });
});
