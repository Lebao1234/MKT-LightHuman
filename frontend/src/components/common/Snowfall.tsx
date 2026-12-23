import { useEffect, useRef } from 'react';
import { useTheme } from '../ThemeProvider';
import { isDarkTheme } from '../../lib/themeConfig';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';

/* ==========================================================================
   TUYẾT RƠI — lớp trang trí phủ toàn màn hình (trang chủ)
   --------------------------------------------------------------------------
   Một canvas cố định, không nhận chuột (pointer-events-none) nên không cản
   thao tác. Mật độ theo diện tích màn hình, chuyển động tính theo thời gian
   thực (không phụ thuộc tốc độ khung hình). Tab ẩn thì requestAnimationFrame
   tự dừng. Người bật "giảm chuyển động" ở hệ điều hành: không vẽ gì.
   ========================================================================== */

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;     // px / giây
  sway: number;   // biên độ lắc ngang (px)
  phase: number;
  freq: number;   // tốc độ lắc (rad / giây)
  alpha: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

const makeFlake = (w: number, h: number, anywhere: boolean): Flake => {
  const r = rand(0.6, 2.4);
  return {
    x: rand(0, w),
    y: anywhere ? rand(0, h) : rand(-20, -4),
    r,
    vy: 14 + r * rand(10, 18),
    sway: rand(6, 22),
    phase: rand(0, Math.PI * 2),
    freq: rand(0.4, 1.1),
    alpha: rand(0.35, 0.9),
  };
};

export const Snowfall = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const { theme } = useTheme();
  const dark = isDarkTheme(theme);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || reduced) return;

    // Nền tối: tuyết trắng; nền sáng: xanh xám nhạt để vẫn thấy được
    const color = dark ? '255,255,255' : '120,140,175';
    let w = 0;
    let h = 0;
    const flakes: Flake[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.min(160, Math.round((w * h) / 11000));
      while (flakes.length < target) flakes.push(makeFlake(w, h, true));
      flakes.length = target;
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Tab ẩn lâu rồi quay lại: không để tuyết "nhảy cóc"
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.phase += f.freq * dt;
        const x = f.x + Math.sin(f.phase) * f.sway;
        if (f.y - f.r > h) {
          flakes[i] = makeFlake(w, h, false);
          continue;
        }
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${color},${f.alpha})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [dark, reduced]);

  if (reduced) return null;
  return <canvas ref={ref} aria-hidden className="animate-fade-in pointer-events-none fixed inset-0 z-20 h-full w-full" />;
};
