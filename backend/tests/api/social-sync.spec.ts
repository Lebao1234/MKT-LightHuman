import { test, expect, expectStatus } from './support/fixtures';
import { FAKE_PAGE_ID, FAKE_PAGE_TOKEN, FAKE_YT_CHANNEL, FAKE_YT_KEY, FAKE_YT_TOTAL_VIEWS } from './support/fake-social';

/* SYNC-xx — tự lấy số liệu Facebook / YouTube (helpers/socialSync, SocialSyncController).
   Backend test gọi máy chủ GIẢ ở support/fake-social.ts, không bao giờ gọi nền tảng thật.
   Một lượt đồng bộ đụng mọi kênh đã gắn ID và có thời gian chờ 1 phút giữa hai lần bấm
   → các test trong file chạy tuần tự. */

const uniq = (p: string) => `${p} ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const vnNow = new Date(Date.now() + 7 * 3600_000);
const dayOffset = (n: number) => new Date(Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate() + n)).toISOString().slice(0, 10);
const Y = dayOffset(-1); // hôm qua theo giờ VN — ngày gần nhất máy ghi
const ymdOf = (s: string) => s.slice(0, 10);

test.describe.serial('Tự lấy số liệu kênh', () => {
  let fbId = 0;
  let ytId = 0;
  const posts: Record<string, number> = {};

  test('SYNC-01 ID trên nền tảng: kiểm định dạng theo nền tảng, không gắn trùng, đổi nền tảng thì gỡ', async ({ as }) => {
    const admin = await as('admin');
    const make = (platform: string, external_id: string | null) =>
      admin.post('/api/channels', { data: { name: uniq('Kênh'), platform, external_id } });

    await expectStatus(await make('FACEBOOK', 'abc'), 400);
    await expectStatus(await make('YOUTUBE', 'UC123'), 400);
    await expectStatus(await make('TIKTOK', '123456789'), 400);

    fbId = (await expectStatus(await make('FACEBOOK', FAKE_PAGE_ID), 201)).id;
    ytId = (await expectStatus(await make('YOUTUBE', FAKE_YT_CHANNEL), 201)).id;
    await expectStatus(await make('FACEBOOK', FAKE_PAGE_ID), 409); // một Fanpage chỉ gắn một kênh

    const other = await expectStatus(await make('FACEBOOK', '222222222222'), 201);
    const moved = await expectStatus(await admin.put(`/api/channels/${other.id}`, { data: { platform: 'TIKTOK' } }), 200);
    expect(moved.external_id).toBeNull();
    await expectStatus(await admin.delete(`/api/channels/${other.id}`), 200);
  });

  test('SYNC-02 trạng thái: ai xem được Truyền thông đều xem, KHÔNG BAO GIỜ lộ token / khoá', async ({ as, anon }) => {
    const a = await as('userA');
    const res = await a.get('/api/social-sync/status');
    const text = await res.text();
    expect(res.status()).toBe(200);
    expect(text).not.toContain(FAKE_PAGE_TOKEN);
    expect(text).not.toContain(FAKE_YT_KEY);

    const s = JSON.parse(text);
    expect(s.configured).toBe(true);
    expect(s.youtube.configured).toBe(true);
    const page = s.facebook_pages.find((p: { page_id: string }) => p.page_id === FAKE_PAGE_ID);
    expect(page).toMatchObject({ name: 'Trang Test', token_valid: true, expires_at: null, channel: { id: fbId } });
    expect(page.renew_before).toBeTruthy(); // quyền đọc dữ liệu tới hạn sau 10 ngày (máy chủ giả)

    await expectStatus(await (await as('noPerm')).get('/api/social-sync/status'), 403);
    await expectStatus(await anon.get('/api/social-sync/status'), 401);
  });

  test('SYNC-03 chỉ quản lý được bấm "Lấy ngay"', async ({ as }) => {
    await expectStatus(await (await as('userA')).post('/api/social-sync/run'), 403);
    await expectStatus(await (await as('noPerm')).post('/api/social-sync/run'), 403);
  });

  test('SYNC-04 đồng bộ: ghi theo ngày SAU số nhập tay, giữ nguyên số nhập tay, khớp link bài', async ({ as }) => {
    const admin = await as('admin');

    // Số tuần nhập tay ghi vào một ngày (Y-5) → máy chỉ được ghi từ Y-4
    await expectStatus(await admin.post('/api/metrics/channels', { data: { channel_id: fbId, date: dayOffset(-6), views: 7777 } }), 201);

    const link = async (key: string, channelId: number, url: string) => {
      const p = await expectStatus(await admin.post('/api/posts', { data: { title: uniq(key), channel_ids: [channelId] } }), 201);
      await expectStatus(await admin.put(`/api/posts/${p.id}/channels/${channelId}`, { data: { url } }), 200);
      posts[key] = p.id;
    };
    await link('fbA', fbId, `https://www.facebook.com/${FAKE_PAGE_ID}/posts/5550001111`); // khớp id bài
    await link('fbB', fbId, 'https://www.facebook.com/reel/7770002222');                   // khớp qua link gốc
    await link('fbC', fbId, `https://www.facebook.com/${FAKE_PAGE_ID}/posts/9990009999`); // không có trên trang
    await link('ytD', ytId, 'https://youtube.com/shorts/abcdefghijk');
    await link('ytE', ytId, 'https://www.youtube.com/watch?v=zzzzzzzzzzz');                // video không tồn tại

    const summary = await expectStatus(await admin.post('/api/social-sync/run'), 200);
    const fb = summary.results.find((r: { channel_id: number }) => r.channel_id === fbId);
    const yt = summary.results.find((r: { channel_id: number }) => r.channel_id === ytId);
    expect(fb).toMatchObject({ ok: true, days: 5, posts: 2, unmatched: 1 });
    expect(yt).toMatchObject({ ok: true, days: 1, posts: 1, unmatched: 1 });

    // Facebook: Y-4 … Y do máy ghi; ngày nhập tay giữ nguyên; chỉ số Meta đã bỏ để trống
    const rows = await expectStatus(await admin.get(`/api/channels/${fbId}/metrics`), 200);
    const byDate = new Map(rows.map((r: { date: string }) => [ymdOf(r.date), r]));
    expect(byDate.get(dayOffset(-6))).toMatchObject({ views: 7777, source: 'MANUAL' });
    for (let i = -5; i <= -1; i++) {
      expect(byDate.get(dayOffset(i)), `ngày ${dayOffset(i)}`).toMatchObject({ source: 'API', views: 100, engagement: 10, views_3s: 5, new_followers: 1, page_views: null });
    }
    expect(byDate.has(dayOffset(0))).toBe(false); // hôm nay chưa hết ngày → chưa ghi

    // YouTube: lần đầu chỉ có tổng → lượt xem theo ngày có từ lần sau
    const yrows = await expectStatus(await admin.get(`/api/channels/${ytId}/metrics`), 200);
    expect(yrows).toHaveLength(1);
    expect(yrows[0]).toMatchObject({ source: 'API', followers: 321, views: null, extra: { total_views: FAKE_YT_TOTAL_VIEWS, video_count: 12 } });
    expect(ymdOf(yrows[0].date)).toBe(Y);

    // Số liệu bài
    const metricOf = async (key: string) => expectStatus(await admin.get(`/api/posts/${posts[key]}/metrics`), 200);
    expect((await metricOf('fbA'))[0]).toMatchObject({ source: 'API', views: 50, likes: 5, comments: 2, shares: 1, clicks: 3 });
    expect((await metricOf('fbB'))[0]).toMatchObject({ source: 'API', views: 50 });
    expect(await metricOf('fbC')).toHaveLength(0);
    expect((await metricOf('ytD'))[0]).toMatchObject({ source: 'API', views: 77, likes: 6, comments: 1 });

    // Kênh ghi nhận lần lấy thành công
    const ch = await expectStatus(await admin.get(`/api/channels/${fbId}`), 200);
    expect(ch.last_synced_at).toBeTruthy();
    expect(ch.sync_error).toBeNull();

    // Bấm lại ngay → 429 (chờ 1 phút)
    await expectStatus(await admin.post('/api/social-sync/run'), 429);
  });

  test('SYNC-05 sửa tay một ngày máy đã lấy → ngày đó thành số người nhập', async ({ as }) => {
    const admin = await as('admin');
    await expectStatus(await admin.post('/api/metrics/channels', { data: { channel_id: fbId, date: Y, views: 5 } }), 201);
    const rows = await expectStatus(await admin.get(`/api/channels/${fbId}/metrics`), 200);
    const row = rows.find((r: { date: string }) => ymdOf(r.date) === Y);
    // Chỉ ô được sửa đổi, các ô máy lấy giữ nguyên
    expect(row).toMatchObject({ source: 'MANUAL', views: 5, engagement: 10 });
  });

});
