import { useSyncExternalStore } from 'react';

/* ==========================================================================
   PWA — đăng ký service worker + nút "Cài ứng dụng"
   --------------------------------------------------------------------------
   - Service worker (public/sw.js) chỉ đăng ký ở bản build: khi `npm run dev`
     nó sẽ giữ bộ đệm cũ, gây khó hiểu lúc sửa code.
   - Chrome / Edge / Android bắn `beforeinstallprompt` rất sớm, trước khi trang
     Cài đặt kịp mở → bắt ngay từ main.tsx, cất lại để nút "Cài ứng dụng" gọi.
   - iPhone / iPad không có sự kiện đó: chỉ cài được bằng Chia sẻ → Thêm vào
     MH chính, nên giao diện hiện hướng dẫn thay cho nút.
   ========================================================================== */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type InstallState = { canPrompt: boolean; installed: boolean };

let deferred: BeforeInstallPromptEvent | null = null;
let state: InstallState = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();
const set = (next: Partial<InstallState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  // Safari iOS
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

/** Gọi một lần ở main.tsx. */
export const setupPwa = () => {
  if (typeof window === 'undefined') return;
  state = { ...state, installed: isStandalone() };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // tự hiện nút của mình thay cho thanh mặc định
    deferred = e as BeforeInstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    set({ canPrompt: false, installed: true });
  });

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Không đăng ký được service worker:', err));
    });
  }
};

/** Mở hộp thoại cài của trình duyệt; trả về true nếu người dùng đồng ý. */
export const promptInstall = async (): Promise<boolean> => {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  set({ canPrompt: false, installed: outcome === 'accepted' || state.installed });
  return outcome === 'accepted';
};

export const useInstallState = (): InstallState =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state
  );
