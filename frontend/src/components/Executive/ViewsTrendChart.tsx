import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';

/* ==========================================================================
   XU HƯỚNG LƯỢT XEM — kỳ này so với kỳ trước
   --------------------------------------------------------------------------
   Một trục, một chuỗi chính (màu thương hiệu: navy ở nền sáng, gold ở nền
   tối qua --color-brand) và kỳ trước là nét đứt xám làm nền so sánh.
   Rê chuột: đường dóng + tooltip cho cả hai kỳ. Có nút xem dạng bảng để
   không phụ thuộc màu/hình. SVG tự vẽ, đo chiều rộng thật để nét không méo.
   ========================================================================== */

export interface TrendPoint {
  key: string;
  label: string;
  title: string;
  /** null = mốc chưa tới (phần còn lại của kỳ đang chạy): không vẽ thành 0 */
  current: number | null;
  previous: number | null;
  posts: number;
}

const HEIGHT = 240;
const PAD = { top: 16, right: 16, bottom: 28, left: 48 };
const MAX_X_LABELS = 8;

const niceMax = (v: number) => {
  if (v <= 0) return 10;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return step * exp;
};

const useWidth = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
};

const linePath = (pts: { x: number; y: number }[]) =>
  pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/**
 * `staticWidth`: bản in (báo cáo tháng) — chiều rộng cố định vì lúc in không có
 * ResizeObserver chạy kịp, không hiệu ứng (khối đang ẩn thì animation không chạy,
 * bật lên lúc in sẽ in ra trang trắng), không nút xem bảng.
 */
export const ViewsTrendChart: React.FC<{ points: TrendPoint[]; hasPrevious: boolean; staticWidth?: number }> = ({ points, hasPrevious: prevRequested, staticWidth }) => {
  // Kỳ trước toàn 0 (chưa có số liệu) thì không vẽ — một đường phẳng ở đáy chỉ gây nhiễu
  const hasPrevious = prevRequested && points.some((p) => (p.previous ?? 0) > 0);
  const [boxRef, measured] = useWidth<HTMLDivElement>();
  const width = staticWidth ?? measured;
  const still = staticWidth !== undefined;
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const gradId = useId().replace(/:/g, '');

  const geo = useMemo(() => {
    const w = Math.max(width, 280);
    const innerW = w - PAD.left - PAD.right;
    const innerH = HEIGHT - PAD.top - PAD.bottom;
    const max = niceMax(Math.max(1, ...points.map((p) => Math.max(p.current ?? 0, hasPrevious ? p.previous ?? 0 : 0))));
    const step = points.length > 1 ? innerW / (points.length - 1) : 0;
    const x = (i: number) => PAD.left + (points.length > 1 ? i * step : innerW / 2);
    const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
    // Kỳ đang chạy: chỉ vẽ tới mốc cuối có dữ liệu
    const cur = points.flatMap((p, i) => (p.current === null ? [] : [{ x: x(i), y: y(p.current) }]));
    const prev = hasPrevious ? points.flatMap((p, i) => (p.previous === null ? [] : [{ x: x(i), y: y(p.previous) }])) : [];
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ v: max * f, y: y(max * f) }));
    const every = Math.max(1, Math.ceil(points.length / MAX_X_LABELS));
    return { w, innerH, step, x, cur, prev, ticks, every, baseY: PAD.top + innerH };
  }, [width, points, hasPrevious]);

  const area =
    geo.cur.length > 1 ? `${linePath(geo.cur)} L${geo.cur[geo.cur.length - 1].x.toFixed(1)},${geo.baseY} L${geo.cur[0].x.toFixed(1)},${geo.baseY} Z` : '';

  const hp = hover !== null ? points[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(geo.x(hover) - 90, 4), geo.w - 184) : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-brand" /> Kỳ này
        </span>
        {hasPrevious && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-fg-faint" /> Kỳ trước
          </span>
        )}
        {!still && <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="ml-auto cursor-pointer rounded-chip px-2 py-1 font-medium text-fg-muted transition hover:bg-raised hover:text-fg"
          aria-pressed={asTable}
        >
          {asTable ? 'Xem biểu đồ' : 'Xem dạng bảng'}
        </button>}
      </div>

      {asTable ? (
        <div className="custom-scrollbar max-h-[260px] overflow-auto rounded-control border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-canvas text-xs text-fg-subtle">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Thời gian</th>
                <th className="px-3 py-2 text-right font-medium">Lượt xem</th>
                {hasPrevious && <th className="px-3 py-2 text-right font-medium">Kỳ trước</th>}
                <th className="px-3 py-2 text-right font-medium">Bài đăng</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key} className="border-t border-divider">
                  <td className="px-3 py-1.5">{p.title}</td>
                  <td className="tnum px-3 py-1.5 text-right">{p.current === null ? '—' : formatNumber(p.current)}</td>
                  {hasPrevious && <td className="tnum px-3 py-1.5 text-right text-fg-subtle">{p.previous === null ? '—' : formatNumber(p.previous)}</td>}
                  <td className="tnum px-3 py-1.5 text-right text-fg-subtle">{p.posts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={boxRef} className="relative w-full" onMouseLeave={() => setHover(null)} style={still ? { width: staticWidth } : undefined}>
          {width > 0 && points.length > 0 && (
            <svg width={geo.w} height={HEIGHT} role="img" aria-label="Biểu đồ lượt xem theo thời gian, kỳ này so với kỳ trước">
              <defs>
                <linearGradient id={`area-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Lưới ngang + nhãn trục: nhạt, không tranh với dữ liệu */}
              {geo.ticks.map((t) => (
                <g key={t.v}>
                  <line x1={PAD.left} x2={geo.w - PAD.right} y1={t.y} y2={t.y} stroke="var(--color-divider, #e5e5e5)" strokeWidth={1} />
                  <text x={PAD.left - 8} y={t.y + 4} textAnchor="end" className="fill-fg-faint text-[11px] tnum">
                    {formatCompactNumber(t.v)}
                  </text>
                </g>
              ))}

              {points.map((p, i) =>
                // Nhãn cuối chỉ hiện khi cách nhãn gần nhất đủ xa, tránh "29/11" đè "30/11"
                i % geo.every === 0 || (i === points.length - 1 && i % geo.every >= geo.every / 2) ? (
                  <text key={p.key} x={geo.x(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-fg-faint text-[11px]">
                    {p.label}
                  </text>
                ) : null
              )}

              {hasPrevious && geo.prev.length > 1 && (
                <path className={still ? undefined : 'animate-fade-slow'} style={still ? undefined : { animationDelay: '500ms' }} d={linePath(geo.prev)} fill="none" stroke="var(--color-fg-faint)" strokeWidth={1.5} strokeDasharray="5 4" strokeLinejoin="round" />
              )}
              {/* Mở trang: đường kỳ này vẽ dần từ trái (pathLength=1 + .animate-draw), vùng tô mờ dần theo sau */}
              {area && <path className={still ? undefined : 'animate-fade-slow'} style={still ? undefined : { animationDelay: '700ms' }} d={area} fill={`url(#area-${gradId})`} />}
              {geo.cur.length > 0 && (
                <path className={still ? undefined : 'animate-draw'} style={still ? undefined : { animationDelay: '250ms' }} pathLength={1} d={linePath(geo.cur)} fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              )}

              {hover !== null && (
                <g>
                  <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD.top} y2={geo.baseY} stroke="var(--color-fg-faint)" strokeWidth={1} />
                  {hasPrevious && hp?.previous != null && geo.prev[hover] && (
                    <circle cx={geo.prev[hover].x} cy={geo.prev[hover].y} r={4} fill="var(--color-fg-faint)" stroke="var(--color-surface)" strokeWidth={2} />
                  )}
                  {geo.cur[hover] && hover < geo.cur.length && (
                    <circle cx={geo.cur[hover].x} cy={geo.cur[hover].y} r={5} fill="var(--color-brand)" stroke="var(--color-surface)" strokeWidth={2} />
                  )}
                </g>
              )}

              {/* Vùng bắt chuột rộng hơn điểm dữ liệu */}
              {!still && points.map((p, i) => (
                <rect
                  key={p.key}
                  x={geo.x(i) - Math.max(geo.step, 24) / 2}
                  y={PAD.top}
                  width={Math.max(geo.step, 24)}
                  height={geo.innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              ))}
            </svg>
          )}

          {hp && (
            <div
              className="pointer-events-none absolute top-2 z-10 w-[180px] rounded-control border border-line bg-surface px-3 py-2 text-xs shadow-lg"
              style={{ left: tipLeft }}
            >
              <p className="mb-1 font-medium text-fg">{hp.title}</p>
              <p className="flex items-center justify-between gap-2 text-fg-subtle">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand" /> Kỳ này</span>
                <span className="tnum font-semibold text-fg">{hp.current === null ? 'Chưa tới' : formatNumber(hp.current)}</span>
              </p>
              {hasPrevious && (
                <p className="flex items-center justify-between gap-2 text-fg-subtle">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-fg-faint" /> Kỳ trước</span>
                  <span className="tnum text-fg">{hp.previous === null ? '—' : formatNumber(hp.previous)}</span>
                </p>
              )}
              <p className="mt-1 text-fg-faint">{hp.posts} bài đăng</p>
            </div>
          )}

          {points.length === 0 && <p className="py-16 text-center text-sm text-fg-subtle">Chưa có số liệu trong kỳ này.</p>}
        </div>
      )}
    </div>
  );
};
