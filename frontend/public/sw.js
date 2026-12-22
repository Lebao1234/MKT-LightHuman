/* ==========================================================================
   SERVICE WORKER — LightHuman (PWA)
   --------------------------------------------------------------------------
   Mục tiêu: cài được như ứng dụng, mở nhanh, và có trang báo khi mất mạng.
   Nguyên tắc an toàn:
   - KHÔNG BAO GIỜ đụng tới /api/* (dữ liệu, đăng nhập, cookie làm mới phiên):
     để trình duyệt tự gửi đi như không có service worker.
   - Trang HTML: luôn lấy mạng trước → bản deploy mới hiện ngay; chỉ khi mất
     mạng mới trả trang offline.
   - /assets/* (tên có mã băm, không bao giờ đổi nội dung): lấy bộ đệm trước.
   - Thông báo đẩy: backend gửi {title, body, url, tag} (helpers/webPush.ts).
   Đổi VERSION khi sửa file này để dọn bộ đệm cũ.
   ========================================================================== */
const VERSION = 'lh-v1';
const STATIC_CACHE = `${VERSION}-static`;
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/pwa/icon-192.png', '/pwa/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Điều hướng trang: mạng trước, mất mạng thì trang offline
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Trang offline + biểu tượng đã lưu sẵn: lấy bộ đệm trước (trang offline cần
  // hiện được logo khi không có mạng)
  if (PRECACHE.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
    return;
  }

  // File build có mã băm: bộ đệm trước, chưa có thì tải rồi lưu
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone());
        return res;
      })
    );
  }
});

// ─── THÔNG BÁO ĐẨY ────────────────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'LightHuman', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Đang mở và nhìn LightHuman: toast trong app đã báo, không hiện thêm (trừ thông báo thử)
      const watching = wins.some((c) => c.visibilityState === 'visible' && c.focused);
      if (watching && data.tag !== 'lh-test') return;
      await self.registration.showNotification(data.title || 'LightHuman', {
        body: data.body || '',
        icon: '/pwa/icon-192.png',
        badge: '/pwa/icon-192.png',
        tag: data.tag,
        lang: 'vi',
        data: { url: data.url || '/' },
      });
    })()
  );
});

// Bấm thông báo: dùng lại cửa sổ LightHuman đang mở nếu có, không thì mở mới
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find((c) => new URL(c.url).origin === self.location.origin);
      if (win) {
        await win.focus();
        if ('navigate' in win) return win.navigate(target);
        return undefined;
      }
      return self.clients.openWindow(target);
    })()
  );
});
