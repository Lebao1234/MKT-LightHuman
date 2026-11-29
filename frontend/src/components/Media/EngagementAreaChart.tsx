import React, { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNumber } from './MediaUi';
import type { OverviewRange } from '../../types/media';

export interface EngagementPoint {
  key: string;
  label: string;
  title: string;
  current: number;
  previous: number;
  views: number;
  posts: number;
}

interface Props {
  points: EngagementPoint[];
  totalCurrent: number;
  totalPrevious: number | null;
  comparePrev: boolean;
  onToggleCompare: (next: boolean) => void;
  range: OverviewRange;
  onRangeChange: (r: OverviewRange) => void;
}

const CHART_RANGES: { value: OverviewRange; label: string }[] = [
  { value: 'quarter', label: '3 tháng' },
  { value: '30d', label: '30 ngày' },
  { value: '7d', label: '7 ngày' },
];

// Tạo đường cong mượt Catmull-Rom -> Cubic Bezier
const smoothPath = (pts: { x: number; y: number }[]): string => {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
};

export const EngagementAreaChart: React.FC<Props> = ({
  points,
  totalCurrent,
  totalPrevious,
  comparePrev,
  onToggleCompare,
  range,
  onRangeChange,
}) => {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 720;
  const H = 210;
  const padX = 12;
  const padTop = 14;
  const padBottom = 28;
  const plotH = H - padTop - padBottom;
  const plotW = W - padX * 2;

  const maxVal = Math.max(
    10,
    ...points.map((p) => (comparePrev ? Math.max(p.current, p.previous) : p.current))
  );

  const toCoords = (vals: number[]) =>
    vals.map((v, i) => ({
      x: padX + (vals.length <= 1 ? plotW / 2 : (i / (vals.length - 1)) * plotW),
      y: padTop + plotH - (v / maxVal) * plotH,
    }));

  const curCoords = toCoords(points.map((p) => p.current));
  const prevCoords = toCoords(points.map((p) => p.previous));
  const curLine = smoothPath(curCoords);
  const prevLine = smoothPath(prevCoords);
  const areaPath = curCoords.length
    ? `${curLine} L ${curCoords[curCoords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${curCoords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
    : '';

  // Đường phẳng ở mức 0 không nói được gì → coi như chưa có số liệu
  const hasData = points.some((p) => p.current > 0 || p.previous > 0);
  const labelStep = Math.max(1, Math.ceil(points.length / 9));
  const active = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="flex flex-col rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-md font-semibold text-fg">Tương tác mạng xã hội</h2>
          <p className="mt-0.5 text-xs text-fg-subtle">Tương tác của các kênh theo thời gian (số liệu nhập theo tuần)</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleCompare(!comparePrev)}
            aria-pressed={comparePrev}
            className={`h-8 cursor-pointer rounded-control border px-2.5 text-xs font-medium transition ${
              comparePrev
                ? 'border-brand bg-brand-soft text-brand-text'
                : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg'
            }`}
          >
            {comparePrev ? 'Đang so sánh kỳ trước' : 'So sánh kỳ trước'}
          </button>

          <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
            {CHART_RANGES.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => onRangeChange(r.value)}
                className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium transition ${
                  range === r.value ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle hover:text-fg'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-baseline gap-6">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <span className="h-2 w-2 rounded-full bg-fg" />
            <span>Kỳ hiện tại</span>
          </div>
          <div className="tnum mt-0.5 text-2xl font-semibold text-fg">{formatNumber(totalCurrent)}</div>
        </div>

        {comparePrev && totalPrevious !== null && (
          <div>
            <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
              <span className="h-2 w-2 rounded-full bg-fg-faint" />
              <span>Kỳ trước</span>
            </div>
            <div className="tnum mt-0.5 text-2xl font-semibold text-fg-muted">{formatNumber(totalPrevious)}</div>
          </div>
        )}

        {active && (
          <div className="ml-auto rounded-control border border-line bg-surface-alt px-3 py-1.5 text-xs">
            <span className="font-medium text-fg">{active.title}</span>
            <span className="ml-2 text-fg-subtle">
              Hiện tại: <strong className="tnum text-fg">{formatNumber(active.current)}</strong>
            </span>
            {comparePrev && (
              <span className="ml-2 text-fg-subtle">
                · Kỳ trước: <strong className="tnum text-fg-muted">{formatNumber(active.previous)}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 w-full overflow-hidden">
        {!hasData ? (
          <div className="flex h-[210px] flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm text-fg-muted">Chưa có số liệu tương tác trong khoảng thời gian này.</p>
            <Link to="/media/metrics" className="text-sm font-medium text-brand-text hover:underline">
              Nhập số liệu kênh →
            </Link>
          </div>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[210px] w-full select-none overflow-visible">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.14" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Lưới ngang */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padTop + plotH * t;
              return (
                <line
                  key={t}
                  x1={padX}
                  x2={W - padX}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={t === 1 ? 0.14 : 0.06}
                  strokeDasharray={t === 1 ? undefined : '3 3'}
                />
              );
            })}

            {/* Vùng tô dưới đường chính */}
            {areaPath && <path d={areaPath} fill={`url(#${gradId})`} className="text-fg" />}

            {/* Đường kỳ trước */}
            {comparePrev && prevLine && (
              <path
                d={prevLine}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeOpacity={0.38}
                className="text-fg-muted"
              />
            )}

            {/* Đường kỳ hiện tại */}
            {curLine && (
              <path
                d={curLine}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.25}
                className="text-fg"
              />
            )}

            {/* Điểm hover & nhãn trục X */}
            {points.map((p, i) => {
              const cx = curCoords[i]?.x ?? 0;
              const cy = curCoords[i]?.y ?? 0;
              const isHover = hoverIdx === i;
              return (
                <g key={p.key}>
                  {i % labelStep === 0 && (
                    <text
                      x={cx}
                      y={H - 6}
                      textAnchor="middle"
                      className="fill-fg-subtle text-xs"
                    >
                      {p.label}
                    </text>
                  )}
                  {isHover && (
                    <>
                      <line
                        x1={cx}
                        x2={cx}
                        y1={padTop}
                        y2={padTop + plotH}
                        stroke="currentColor"
                        strokeOpacity={0.2}
                        strokeDasharray="2 2"
                      />
                      <circle cx={cx} cy={cy} r={4} className="fill-fg stroke-surface" strokeWidth={2} />
                    </>
                  )}
                  <rect
                    x={cx - plotW / Math.max(1, points.length * 2)}
                    y={padTop}
                    width={plotW / Math.max(1, points.length)}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
};

