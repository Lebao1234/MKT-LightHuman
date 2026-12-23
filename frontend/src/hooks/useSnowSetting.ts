import { useState } from 'react';

/* Bật/tắt hiệu ứng tuyết rơi ở trang chủ (components/common/Snowfall.tsx). */
const STORAGE_KEY = 'lh_snow';

/** Bật/tắt tuyết, nhớ theo trình duyệt. Mặc định bật. */
export const useSnowSetting = () => {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const toggle = () =>
    setOn((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* trình duyệt chặn lưu trữ: chỉ đổi trong phiên này */
      }
      return next;
    });
  return { on, toggle };
};
