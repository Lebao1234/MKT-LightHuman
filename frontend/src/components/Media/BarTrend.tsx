import React, { useState } from 'react';
import { formatCompactNumber } from './MediaUi';

/* ==========================================================================
   BIỂU ĐỒ CỘT THEO THỜI GIAN
   --------------------------------------------------------------------------
   Cùng cách vẽ với biểu đồ doanh thu cũ (cột CSS, không thư viện): trục trái
   3 vạch, nhãn cách quãng khi có nhiều cột, tooltip khi rê chuột. Dùng cho xu
   hướng lượt xem ở Tổng quan và lịch sử số liệu của một bài.
   ========================================================================== */

export interface BarPoint {
  key: string;
  /** Nhãn ngắn dưới cột */
  label: string;
  /** Dòng đầu của tooltip */
  title: string;
  value: number;
  /** Dòng phụ của tooltip */
  detail?: string;
}

const niceMax = (v: number) => {
  if (v <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
};

export const BarTrend: React.FC<{ points: BarPoint[]; emptyText?: string; height?: number }> = ({
  points,
  emptyText = 'Chưa có số liệu trong khoảng này',
  height = 240,
}) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const maxAxis = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const labelEvery = points.length > 14 ? Math.ceil(points.length / 8) : 1;

  return (
    <div className="relative flex min-w-0 gap-3 pt-2" style={{ height }}>
      <div className="tnum -mt-2 flex w-11 shrink-0 select-none flex-col justify-between pb-4 text-right text-2xs leading-4 text-fg-faint">
        {[1, 0.5, 0].map((r) => (
          <span key={r}>{formatCompactNumber(Math.round(maxAxis * r))}</span>
        ))}
      </div>

      <div className="relative flex min-w-0 flex-1 items-end gap-1">
        <div className="pointer-events-none absolute inset-x-0 bottom-6 top-0 flex flex-col justify-between">
          {[0, 1, 2].map((i) => (
            <div key={i} className="w-full border-b border-dashed border-line" />
          ))}
        </div>

        {maxAxis === 0 && (
          <div className="absolute inset-x-0 bottom-6 top-0 z-10 flex items-center justify-center">
            <span className="rounded-chip bg-surface px-2 text-xs text-fg-subtle">{emptyText}</span>
          </div>
        )}

        {points.map((p, idx) => {
          const h = maxAxis > 0 ? (p.value / maxAxis) * 100 : 0;
          const active = hovered === idx;
          return (
            <div
              key={p.key}
              className="relative z-10 flex h-full min-w-0 flex-1 flex-col items-center"
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
            >
              {active && (
                <div
                  className={`absolute -top-1 z-30 -translate-y-full whitespace-nowrap rounded-control border border-line bg-surface px-3 py-2 text-xs shadow-lg ${
                    idx < points.length / 3 ? 'left-0' : idx > (points.length * 2) / 3 ? 'right-0' : ''
                  }`}
                >
                  <div className="font-semibold text-fg">{p.title}</div>
                  <div className="tnum mt-0.5 text-fg-muted">{p.detail ?? p.value.toLocaleString('vi-VN')}</div>
                </div>
              )}
              <div className="flex w-full flex-1 flex-col items-center justify-end">
                <div
                  style={{ height: `${h}%`, backgroundColor: 'var(--series-1)' }}
                  className={`w-full max-w-10 rounded-t-[3px] transition-[height,opacity] duration-300 ${
                    hovered !== null && !active ? 'opacity-45' : ''
                  } ${p.value > 0 ? 'min-h-[2px]' : ''}`}
                />
              </div>
              <span
                className={`tnum mt-2 h-4 select-none whitespace-nowrap text-2xs ${active ? 'font-medium text-fg' : 'text-fg-subtle'} ${
                  idx % labelEvery === 0 ? '' : 'invisible'
                }`}
              >
                {p.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
