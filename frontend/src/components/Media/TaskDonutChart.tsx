import React from 'react';
import { Link } from 'react-router-dom';
import { formatNumber } from './MediaUi';

interface TaskMonthStats {
  total: number;
  done: number;
  completion_rate: number | null;
  by_status: {
    TODO: number;
    IN_PROGRESS: number;
    REVIEW: number;
    DONE: number;
    CANCELLED: number;
  };
}

const SEGMENTS: { key: keyof TaskMonthStats['by_status']; label: string; color: string }[] = [
  { key: 'DONE',        label: 'Hoàn thành', color: '#12805c' },
  { key: 'IN_PROGRESS', label: 'Đang làm',   color: '#3a6fc4' },
  { key: 'REVIEW',      label: 'Chờ duyệt',  color: '#c98a1a' },
  { key: 'TODO',        label: 'Chưa làm',   color: '#cbd5e1' },
];

export const TaskDonutChart: React.FC<{ stats?: TaskMonthStats }> = ({ stats }) => {
  const total = stats?.total ?? 0;
  const activeTotal = total - (stats?.by_status.CANCELLED ?? 0);
  const rate = stats?.completion_rate ?? 0;

  const size = 148;
  const stroke = 18;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  const arcs = SEGMENTS.reduce<Array<(typeof SEGMENTS)[number] & { val: number; len: number; offset: number }>>(
    (acc, seg) => {
      const prev = acc[acc.length - 1];
      const offset = prev ? prev.offset + prev.len : 0;
      const val = stats?.by_status[seg.key] ?? 0;
      const len = activeTotal > 0 ? (val / activeTotal) * circumference : 0;
      return [...acc, { ...seg, val, len, offset }];
    },
    []
  );

  return (
    <div className="flex flex-col justify-between rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-md font-semibold text-fg">Công việc đạt được tháng này</h2>
          <p className="mt-0.5 text-xs text-fg-subtle">Tỉ lệ hoàn thành theo trạng thái</p>
        </div>
        <Link to="/tasks/by-due" className="text-xs font-medium text-brand-text hover:underline">
          Chi tiết →
        </Link>
      </div>

      <div className="my-4 flex items-center justify-center">
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
          <svg width={size} height={size} className="-rotate-90">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth={stroke}
              className="text-raised"
            />
            {arcs.map(
              (a) =>
                a.len > 0 && (
                  <circle
                    key={a.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={a.color}
                    strokeWidth={stroke}
                    strokeDasharray={`${Math.max(0, a.len - 2)} ${circumference}`}
                    strokeDashoffset={-a.offset}
                    strokeLinecap="butt"
                  />
                )
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xs text-fg-subtle">Hoàn thành</span>
            <span className="tnum text-xl font-semibold text-fg">{activeTotal > 0 ? `${rate}%` : '—'}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col divide-y divide-divider text-xs">
        {arcs.map((a) => {
          const pct = activeTotal > 0 ? Math.round((a.val / activeTotal) * 100) : 0;
          return (
            <div key={a.key} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
              <span className="flex items-center gap-2 text-fg-body">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.color }} />
                {a.label}
              </span>
              <span className="tnum flex items-center gap-3">
                <strong className="font-semibold text-fg">{formatNumber(a.val)}</strong>
                <span className="w-8 text-right text-fg-faint">{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

