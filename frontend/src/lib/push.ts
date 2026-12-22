import api from '../services/api';
import { isIos } from './pwa';

/* ==========================================================================
   THÔNG BÁO ĐẨY — phía trình duyệt
   --------------------------------------------------------------------------
   Bật: xin quyền → lấy khoá VAPID từ server → pushManager.subscribe → gửi
   endpoint + khoá lên POST /push/subscribe. Tắt: huỷ ở trình duyệt và xoá ở
   server. Cần service worker (public/sw.js) — chỉ có ở bản build, nên khi
   chạy \`npm run dev\` sẽ báo "chưa hỗ trợ trên bản thử nghiệm".
   ========================================================================== */

export type PushStatus =
  | 'unsupported'      // trình duyệt không có Push API
  | 'ios-needs-install' // iPhone/iPad: phải cài app ra màn hình chính trước
  | 'no-service-worker' // bản dev / service worker chưa đăng ký
  | 'server-disabled'  // server chưa cấu hình VAPID
  | 'denied'           // người dùng đã chặn quyền thông báo
  | 'off'
  | 'on';

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Khoá VAPID dạng base64url → Uint8Array cho pushManager.subscribe */
const keyToBytes = (base64url: string): Uint8Array => {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const registration = async () => (await navigator.serviceWorker.getRegistration()) ?? null;

export const getPushStatus = async (): Promise<PushStatus> => {
  if (isIos() && !standalone()) return 'ios-needs-install';
  if (!supported()) return 'unsupported';
  const reg = await registration();
  if (!reg) return 'no-service-worker';
  const { data } = await api.get<{ enabled: boolean; public_key: string | null }>('/push/public-key');
  if (!data.enabled) return 'server-disabled';
  if (Notification.permission === 'denied') return 'denied';
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
};

export const enablePush = async (): Promise<void> => {
  const reg = await registration();
  if (!reg) throw new Error('Thông báo đẩy chỉ có trên bản chính thức của LightHuman.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Bạn chưa cho phép LightHuman gửi thông báo.');

  const { data } = await api.get<{ enabled: boolean; public_key: string | null }>('/push/public-key');
  if (!data.enabled || !data.public_key) throw new Error('Máy chủ chưa bật thông báo đẩy.');

  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(data.public_key) as BufferSource }));
  const json = sub.toJSON();
  await api.post('/push/subscribe', { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } });
};

export const disablePush = async (): Promise<void> => {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  // Xoá ở server trước: nếu trình duyệt huỷ trước mà server lỗi, dòng thừa sẽ tự bị dọn khi gửi (410)
  await api.post('/push/unsubscribe', { endpoint: sub.endpoint });
  await sub.unsubscribe();
};

export const sendTestPush = async (): Promise<number> => (await api.post<{ delivered: number }>('/push/test')).data.delivered;
