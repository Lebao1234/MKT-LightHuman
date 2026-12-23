import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Flag,
  Heart,
  Megaphone,
  Minus,
  Newspaper,
  RefreshCw,
  Snowflake,
  Trophy,
  Users,
} from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { ViewsTrendChart, type TrendPoint } from '../../components/Executive/ViewsTrendChart';
import { AnimatedCounter } from '../../components/common/AnimatedCounter';
import { Snowfall } from '../../components/common/Snowfall';
import { useSnowSetting } from '../../hooks/useSnowSetting';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Avatar } from '../../components/Media/MediaUi';
import { useMediaOverview, useMonthlyOverview } from '../../hooks/useMedia';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';
import { formatDate } from '../../utils/datetime';
import {
  PLATFORM_LABEL,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  POST_TYPE_LABEL,
  type MediaOverview,
  type MonthlyOverview,
  type OverviewRange,
} from '../../types/media';

/* ==========================================================================
   TRANG CHỦ — BẢNG ĐIỀU HÀNH (mọi người trong team đều xem)
   --------------------------------------------------------------------------
   Một màn hình trả lời: truyền thông đang hiệu quả thế nào (chỉ số + xu
   hướng), đội ngũ có đúng tiến độ không (công việc, KPI, từng người), có gì
   cần chú ý, và kênh / chiến dịch / bài nào nổi bật. Chỉ đọc lại
   /reports/overview và /reports/monthly-overview — không có thao tác ghi.

   Hiệu ứng khi mở trang / F5: các khối hiện dần so le (.animate-rise), số
   chạy từ 0 (AnimatedCounter), vòng và thanh tiến độ chạy dần, đường biểu
   đồ vẽ dần. Người bật "giảm chuyển động" ở hệ điều hành thấy ngay kết quả
   cuối (khối prefers-reduced-motion trong index.css + usePrefersReducedMotion).
   ========================================================================== */

const RANGES: { value: OverviewRange; label: string }[] = [
  { value: 'month', label: 'Tháng này' },
  { value: 'quarter', label: 'Quý này' },
  { value: 'year', label: 'Năm nay' },
];

const DAY_MS = 86_400_000;
const pad2 = (n: number) => String(n).padStart(2, '0');

const bucketLabel = (key: string, unit: MediaOverview['period']['unit']) => {
  const [y, m, d] = key.split('-').map(Number);
  if (unit === 'year') return { short: `${y}`, long: `Năm ${y}` };
  if (unit === 'month') return { short: `Th${m}`, long: `Tháng ${m}/${y}` };
  return { short: `${pad2(d)}/${pad2(m)}`, long: `${pad2(d)}/${pad2(m)}/${y}` };
};

const periodText = (p: MediaOverview['period'] | undefined) => {
  if (!p) return '';
  const f = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
  // `end` là mốc mở (đầu ngày sau kỳ, backend lọc `< end`): lùi 1ms để hiện đúng ngày cuối
  return `${f(new Date(p.start))} – ${f(new Date(new Date(p.end).getTime() - 1))}`;
};

const monthText = (ym?: string) => {
  if (!ym) return 'tháng này';
  const [y, m] = ym.split('-').map(Number);
  return `tháng ${m}/${y}`;
};

const clampPct = (v: number | null | undefined) => Math.max(0, Math.min(100, v ?? 0));

/** Độ trễ so le cho hiệu ứng hiện dần (ms). */
const delay = (ms: number): React.CSSProperties => ({ animationDelay: `${ms}ms` });

/** true sau khung hình đầu tiên: dùng để chuyển 0 → giá trị thật bằng CSS transition. */
const useEntered = () => {
  const reduced = usePrefersReducedMotion();
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return entered || reduced;
};

/* ─── Khối dùng chung ──────────────────────────────────────────────────────── */

const Card: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  wait?: number;
  children: React.ReactNode;
}> = ({ title, icon: Icon, subtitle, action, className = '', wait = 0, children }) => (
  <section className={`animate-rise flex min-w-0 flex-col rounded-card border border-line bg-surface shadow-card ${className}`} style={delay(wait)}>
    <header className="flex items-center gap-2.5 px-5 pb-3 pt-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand-text">
        <Icon className="h-4 w-4" strokeWidth={1.9} />
      </span>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
        {subtitle && <p className="text-xs text-fg-subtle">{subtitle}</p>}
      </div>
      {action && <div className="ml-auto shrink-0 text-xs">{action}</div>}
    </header>
    <div className="flex-1 px-5 pb-5">{children}</div>
  </section>
);

/** Thanh tiến độ: phần tô màu chạy dài từ trái khi xuất hiện. */
const Bar: React.FC<{ pct: number; tone?: 'brand' | 'ok' | 'danger' | 'muted'; label: string; wait?: number }> = ({ pct, tone = 'brand', label, wait = 0 }) => {
  const color = tone === 'ok' ? 'bg-ok' : tone === 'danger' ? 'bg-danger' : tone === 'muted' ? 'bg-fg-faint' : 'bg-brand';
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={`animate-grow-x h-full rounded-full ${color}`} style={{ width: `${clampPct(pct)}%`, ...delay(wait) }} />
    </div>
  );
};

const LinkAction: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className="font-medium text-brand-text hover:underline">{children}</Link>
);

// Giá trị trung gian khi chạy số là số thực: làm tròn trước khi định dạng, nếu
// không sẽ thấy "7,008 bài" hay "3.942,948" lướt qua.
const roundedCompact = (v: number) => formatCompactNumber(Math.round(v));

const Count: React.FC<{ value: number; compact?: boolean; suffix?: string; duration?: number; className?: string }> = ({ value, compact, suffix, duration = 900, className }) => (
  <AnimatedCounter value={value} duration={duration} suffix={suffix} formatter={compact ? roundedCompact : undefined} className={className} />
);

/* ─── Dải đầu trang: 4 chỉ số chính ───────────────────────────────────────── */

const Delta: React.FC<{ pct?: number | null; abs?: number | null }> = ({ pct, abs }) => {
  const v = pct ?? abs ?? null;
  if (v === null) return <span className="text-xs text-white/55">Chưa có kỳ trước</span>;
  const up = v > 0;
  const flat = v === 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const tone = flat ? 'text-white/70' : up ? 'text-emerald-300' : 'text-rose-300';
  const text = pct !== undefined && pct !== null ? `${Math.abs(pct).toLocaleString('vi-VN')}%` : `${abs! > 0 ? '+' : abs! < 0 ? '−' : ''}${formatCompactNumber(Math.abs(abs!))}`;
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span className={`inline-flex items-center gap-0.5 font-semibold ${tone}`}>
        <Icon className="h-3.5 w-3.5" strokeWidth={2.4} />
        {flat ? 'Không đổi' : text}
      </span>
      <span className="hidden text-white/60 sm:inline">so với kỳ trước</span>
    </span>
  );
};

const HeroStat: React.FC<{
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: number | null | undefined;
  delta: React.ReactNode;
  wait: number;
}> = ({ icon: Icon, label, value, delta, wait }) => (
  <div className="animate-rise flex min-w-0 flex-col gap-2 rounded-card border border-white/10 bg-white/[0.06] p-4 backdrop-blur-sm transition hover:-translate-y-0.5 hover:bg-white/[0.09]" style={delay(wait)}>
    <span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-white/70">
      <Icon className="h-3.5 w-3.5 text-[#e0c060]" strokeWidth={2} />
      {label}
    </span>
    <span className="text-[30px] font-semibold leading-none tracking-tight text-white" title={value != null ? formatNumber(value) : undefined}>
      {value != null ? <Count value={value} compact duration={1100 + wait} /> : '—'}
    </span>
    {delta}
  </div>
);

/* ─── Công việc tháng: vòng hoàn thành ─────────────────────────────────────── */

const Ring: React.FC<{ pct: number | null }> = ({ pct }) => {
  const entered = useEntered();
  const r = 46;
  const c = 2 * Math.PI * r;
  const v = clampPct(pct);
  return (
    <div className="relative h-[120px] w-[120px] shrink-0">
      <svg width={120} height={120} viewBox="0 0 120 120" role="img" aria-label={`Hoàn thành ${Math.round(v)}% công việc`}>
        <circle cx={60} cy={60} r={r} fill="none" stroke="var(--color-raised)" strokeWidth={10} />
        <circle
          cx={60}
          cy={60}
          r={r}
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={`${entered ? (v / 100) * c : 0} ${c}`}
          transform="rotate(-90 60 60)"
          style={{ transition: 'stroke-dasharray 1.2s cubic-bezier(0.16, 1, 0.3, 1) 0.25s' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[24px] font-semibold leading-none text-fg">{pct == null ? '—' : <Count value={Math.round(v)} suffix="%" duration={1200} />}</span>
        <span className="mt-1 text-[11px] text-fg-subtle">hoàn thành</span>
      </div>
    </div>
  );
};

const TaskHealth: React.FC<{ m: MonthlyOverview; wait: number }> = ({ m, wait }) => {
  const t = m.tasks;
  const rows = [
    { label: 'Đã xong', value: t.done },
    { label: 'Đang làm', value: t.in_progress },
    { label: 'Chờ duyệt', value: t.review },
    { label: 'Chưa bắt đầu', value: t.todo },
  ];
  return (
    <Card title="Công việc" icon={ClipboardCheck} subtitle={`${t.total} việc ${monthText(m.month)}`} action={<LinkAction to="/tasks/by-due">Theo hạn</LinkAction>} wait={wait}>
      <div className="flex items-center gap-5">
        <Ring pct={t.completion_rate} />
        <dl className="flex flex-1 flex-col gap-1.5 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-2">
              <dt className="text-fg-subtle">{r.label}</dt>
              <dd className="font-medium text-fg"><Count value={r.value} /></dd>
            </div>
          ))}
        </dl>
      </div>
      {t.overdue > 0 ? (
        <Link to="/tasks/by-due" className="mt-4 flex items-center gap-2 rounded-control border border-danger/25 bg-danger/5 px-3 py-2 text-sm transition hover:border-danger/50">
          <AlertTriangle className="h-4 w-4 shrink-0 text-danger" />
          <span className="text-fg"><b><Count value={t.overdue} /></b> việc đang quá hạn</span>
        </Link>
      ) : (
        <p className="mt-4 flex items-center gap-2 rounded-control bg-ok/8 px-3 py-2 text-sm text-fg">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-ok" /> Không có việc quá hạn
        </p>
      )}
    </Card>
  );
};

/* ─── KPI tháng ────────────────────────────────────────────────────────────── */

const KpiHealth: React.FC<{ m: MonthlyOverview; wait: number }> = ({ m, wait }) => {
  const kpis = m.kpis.filter((k) => k.target && k.target > 0);
  const avg = kpis.length ? kpis.reduce((s, k) => s + Math.min(100, ((k.actual ?? 0) / (k.target ?? 1)) * 100), 0) / kpis.length : null;
  return (
    <Card
      title="KPI tháng"
      icon={Flag}
      subtitle={avg == null ? `Chưa đặt KPI cho ${monthText(m.month)}` : `Trung bình đạt ${Math.round(avg)}%`}
      action={<LinkAction to="/kpis">Chi tiết</LinkAction>}
      wait={wait}
    >
      {kpis.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Chưa có KPI có chỉ tiêu.</p>
      ) : (
        <ul className="flex flex-col gap-3.5">
          {kpis.slice(0, 5).map((k, i) => {
            const pct = ((k.actual ?? 0) / (k.target ?? 1)) * 100;
            const done = pct >= 100;
            return (
              <li key={k.id} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-fg" title={k.name}>{k.name}</span>
                  <span className="tnum shrink-0 text-xs text-fg-subtle">
                    {formatCompactNumber(k.actual ?? 0)}/{formatCompactNumber(k.target)}{k.unit ? ` ${k.unit}` : ''}
                    <span className={`ml-1.5 inline-flex items-center gap-0.5 font-semibold ${done ? 'text-ok' : 'text-fg'}`}>
                      {done && <CheckCircle2 className="h-3 w-3" />}
                      <Count value={Math.round(pct)} suffix="%" />
                    </span>
                  </span>
                </div>
                <Bar pct={pct} tone={done ? 'ok' : 'brand'} label={`${k.name}: đạt ${Math.round(pct)}%`} wait={wait + 150 + i * 90} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

/* ─── Cần chú ý ────────────────────────────────────────────────────────────── */

const Attention: React.FC<{ m: MonthlyOverview; wait: number }> = ({ m, wait }) => {
  const a = m.alerts;
  const items = [
    { n: a.tasks_overdue, label: 'việc quá hạn', to: '/tasks/by-due', icon: AlertTriangle, critical: true },
    { n: a.posts_due, label: 'bài tới ngày đăng chưa đăng', to: '/media/posts?view=calendar', icon: Clock, critical: true },
    { n: a.campaigns_overdue, label: 'chiến dịch quá hạn', to: '/media/campaigns', icon: Megaphone, critical: true },
    { n: a.posts_review, label: 'bài đang chờ duyệt', to: '/media/posts?view=table&status=REVIEW', icon: ClipboardCheck, critical: false },
    { n: a.tasks_review, label: 'việc chờ duyệt', to: '/tasks', icon: ClipboardCheck, critical: false },
    { n: a.campaigns_review, label: 'chiến dịch chờ duyệt', to: '/media/campaigns', icon: Megaphone, critical: false },
  ].filter((i) => i.n > 0);

  return (
    <Card title="Cần chú ý" icon={AlertTriangle} subtitle="Toàn hệ thống, cập nhật liên tục" wait={wait}>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <CheckCircle2 className="h-8 w-8 text-ok" strokeWidth={1.6} />
          <p className="text-sm font-medium text-fg">Mọi thứ đang đúng tiến độ</p>
          <p className="text-xs text-fg-subtle">Không có việc, bài hay chiến dịch nào trễ hạn.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((i, idx) => (
            <li key={i.label} className="animate-rise" style={delay(wait + 120 + idx * 80)}>
              <Link
                to={i.to}
                className={`flex items-center gap-3 rounded-control border px-3 py-2.5 transition hover:translate-x-0.5 ${
                  i.critical ? 'border-danger/25 bg-danger/5 hover:border-danger/50' : 'border-line bg-canvas hover:border-line-strong'
                }`}
              >
                <i.icon className={`h-4 w-4 shrink-0 ${i.critical ? 'text-danger' : 'text-warn'}`} />
                <span className="text-lg font-semibold leading-none text-fg"><Count value={i.n} /></span>
                <span className="text-sm text-fg-subtle">{i.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

/* ─── Kênh ─────────────────────────────────────────────────────────────────── */

const Channels: React.FC<{ data: MediaOverview; wait: number }> = ({ data, wait }) => {
  const rows = [...data.channels].sort((a, b) => b.views - a.views).slice(0, 8);
  const maxViews = Math.max(1, ...rows.map((r) => r.views));
  return (
    <Card title="Hiệu quả theo kênh" icon={Megaphone} subtitle="Sắp theo lượt xem trong kỳ" action={<LinkAction to="/media/channels">Tất cả kênh</LinkAction>} wait={wait}>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Chưa có kênh nào.</p>
      ) : (
        <div className="custom-scrollbar -mx-5 overflow-x-auto">
          <table className="w-full min-w-[460px] text-sm">
            <thead className="text-xs text-fg-subtle">
              <tr className="border-b border-divider">
                <th className="px-5 py-2 text-left font-medium">Kênh</th>
                <th className="px-3 py-2 text-right font-medium">Bài</th>
                <th className="px-3 py-2 text-right font-medium">Lượt xem</th>
                <th className="px-5 py-2 text-right font-medium">Người theo dõi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c, i) => (
                <tr key={c.id} className="animate-rise border-b border-divider last:border-b-0" style={delay(wait + 150 + i * 70)}>
                  <td className="px-5 py-2.5">
                    <p className="truncate font-medium text-fg">{c.name}</p>
                    <p className="text-xs text-fg-faint">{PLATFORM_LABEL[c.platform]}</p>
                  </td>
                  <td className="tnum px-3 py-2.5 text-right text-fg-muted">{c.posts}</td>
                  <td className="px-3 py-2.5 text-right">
                    <span className="font-medium text-fg"><Count value={c.views} compact /></span>
                    {/* Thanh nhỏ so độ lớn giữa các kênh, cùng một tông màu */}
                    <span className="ml-auto mt-1 block h-1 w-16 overflow-hidden rounded-full bg-raised">
                      <span className="animate-grow-x block h-full rounded-full bg-brand" style={{ width: `${(c.views / maxViews) * 100}%`, ...delay(wait + 250 + i * 70) }} />
                    </span>
                  </td>
                  <td className="tnum px-5 py-2.5 text-right">
                    <span className="text-fg">{c.followers != null ? <Count value={c.followers} compact /> : '—'}</span>
                    {c.follower_growth != null && c.follower_growth !== 0 && (
                      <span className={`ml-1.5 text-xs font-medium ${c.follower_growth > 0 ? 'text-ok' : 'text-danger'}`}>
                        {c.follower_growth > 0 ? '↑' : '↓'}{formatCompactNumber(Math.abs(c.follower_growth))}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

/* ─── Chiến dịch ───────────────────────────────────────────────────────────── */

const timeProgress = (start: string | null, end: string | null) => {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (e <= s) return null;
  return clampPct(((Date.now() - s) / (e - s)) * 100);
};

const Campaigns: React.FC<{ data: MediaOverview; wait: number }> = ({ data, wait }) => {
  const list = [...data.campaigns]
    .sort((a, b) => Number(b.status === 'ACTIVE') - Number(a.status === 'ACTIVE') || b.views - a.views)
    .slice(0, 4);
  return (
    <Card title="Chiến dịch" icon={Flag} subtitle="Tiến độ thời gian và ngân sách" action={<LinkAction to="/media/campaigns">Tất cả</LinkAction>} wait={wait}>
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Chưa có chiến dịch trong kỳ.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {list.map((c, i) => {
            const t = timeProgress(c.start_date, c.end_date);
            const overBudget = (c.budget_used_pct ?? 0) > 100;
            const w = wait + 150 + i * 110;
            return (
              <li key={c.id} className="animate-rise flex flex-col gap-2" style={delay(w)}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-medium text-fg" title={c.name}>{c.name}</span>
                  <span className="shrink-0 text-xs text-fg-subtle">
                    <Eye className="mr-1 inline h-3 w-3" /><Count value={c.views} compact />
                  </span>
                </div>
                <div className="grid grid-cols-[72px_1fr_40px] items-center gap-2 text-xs text-fg-subtle">
                  <span>Thời gian</span>
                  <Bar pct={t ?? 0} tone="muted" label={`${c.name}: đã qua ${Math.round(t ?? 0)}% thời gian`} wait={w + 100} />
                  <span className="tnum text-right">{t == null ? '—' : `${Math.round(t)}%`}</span>
                  <span>Ngân sách</span>
                  <Bar pct={c.budget_used_pct ?? 0} tone={overBudget ? 'danger' : 'brand'} label={`${c.name}: đã dùng ${Math.round(c.budget_used_pct ?? 0)}% ngân sách`} wait={w + 180} />
                  <span className={`tnum text-right ${overBudget ? 'font-semibold text-danger' : ''}`}>
                    {c.budget_used_pct == null ? '—' : `${Math.round(c.budget_used_pct)}%`}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

/* ─── Đội ngũ ──────────────────────────────────────────────────────────────── */

const Team: React.FC<{ m: MonthlyOverview; wait: number }> = ({ m, wait }) => {
  const members = [...m.member_progress].sort((a, b) => b.total_tasks - a.total_tasks);
  return (
    <Card title="Đội ngũ" icon={Users} subtitle={`Tiến độ từng người ${monthText(m.month)}`} action={<LinkAction to="/tasks">Công việc</LinkAction>} wait={wait}>
      {members.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Chưa có công việc nào được giao.</p>
      ) : (
        <ul className="flex flex-col gap-3.5">
          {members.map((p, i) => (
            <li key={p.user.id} className="animate-rise flex items-center gap-3" style={delay(wait + 120 + i * 80)}>
              <Avatar name={p.user.name} src={p.user.avatar_url} size={32} />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium text-fg">{p.user.name ?? 'Chưa đặt tên'}</span>
                  <span className="tnum shrink-0 text-xs text-fg-subtle">
                    {p.done_tasks}/{p.total_tasks} việc · {p.posts_published} bài đăng
                  </span>
                </div>
                <Bar pct={p.completion_rate ?? 0} label={`${p.user.name}: hoàn thành ${Math.round(p.completion_rate ?? 0)}%`} wait={wait + 220 + i * 80} />
              </div>
              {p.overdue_tasks > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-chip bg-danger/10 px-1.5 py-0.5 text-[11px] font-medium text-danger" title={`${p.overdue_tasks} việc quá hạn`}>
                  <AlertTriangle className="h-3 w-3" /> {p.overdue_tasks} trễ
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

/* ─── Bài nổi bật ──────────────────────────────────────────────────────────── */

const TopPosts: React.FC<{ data: MediaOverview; wait: number }> = ({ data, wait }) => (
  <Card title="Bài nổi bật" icon={Trophy} subtitle="Nhiều lượt xem nhất trong kỳ" action={<LinkAction to="/media/posts">Tất cả bài</LinkAction>} wait={wait}>
    {data.top_posts.length === 0 ? (
      <p className="py-6 text-center text-sm text-fg-subtle">Chưa có bài nào có số liệu.</p>
    ) : (
      <ol className="flex flex-col">
        {data.top_posts.slice(0, 5).map((p, i) => (
          <li key={p.id} className="animate-rise" style={delay(wait + 120 + i * 80)}>
            <Link to={`/media/posts/${p.id}`} className="-mx-2 flex items-center gap-3 rounded-control px-2 py-2 transition hover:bg-surface-alt">
              <span
                className={`tnum flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  i === 0 ? 'bg-[#e0c060] text-[#1a1400]' : 'bg-raised text-fg-muted'
                }`}
              >
                {i + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium text-fg">{p.title}</span>
                <span className="truncate text-xs text-fg-faint">
                  {[p.channel_name, p.platform ? PLATFORM_LABEL[p.platform] : null].filter(Boolean).join(' · ') || 'Chưa gắn kênh'}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-fg"><Eye className="h-3 w-3 text-fg-faint" /><Count value={p.views} compact /></span>
                <span className="inline-flex items-center gap-1 text-fg-subtle"><Heart className="h-3 w-3 text-fg-faint" /><Count value={p.engagement} compact /></span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    )}
  </Card>
);

/* ─── Bài tới hạn chưa đăng (chuyển từ trang chủ cũ) ──────────────────────── */

const DuePosts: React.FC<{ m: MonthlyOverview; wait: number }> = ({ m, wait }) => {
  const [todayStart] = useState(() => new Date().setHours(0, 0, 0, 0));
  const total = m.alerts.posts_due;
  const shown = m.due_unpublished_posts.slice(0, 8);
  return (
    <Card
      title="Bài / video tới hạn chưa đăng"
      icon={CalendarClock}
      subtitle="Đã quá ngày đăng dự kiến mà chưa đăng hoặc huỷ"
      action={<LinkAction to="/media/posts?view=calendar">{total > shown.length ? `Xem tất cả (${total})` : 'Mở lịch nội dung'}</LinkAction>}
      wait={wait}
    >
      {shown.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-sm text-fg-subtle">
          <CheckCircle2 className="h-4 w-4 text-ok" /> Không có bài nào quá ngày đăng dự kiến.
        </p>
      ) : (
        <div className="custom-scrollbar -mx-5 overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-xs text-fg-subtle">
              <tr className="border-b border-divider">
                <th className="px-5 py-2 text-left font-medium">Nội dung</th>
                <th className="px-3 py-2 text-left font-medium">Ngày đăng dự kiến</th>
                <th className="px-3 py-2 text-left font-medium">Trạng thái</th>
                <th className="px-3 py-2 text-left font-medium">Kênh</th>
                <th className="px-5 py-2 text-left font-medium">Người làm</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p, i) => {
                const late = p.scheduled_at ? Math.floor((todayStart - new Date(p.scheduled_at).getTime()) / DAY_MS) : 0;
                return (
                  <tr key={p.id} className="animate-rise border-b border-divider last:border-b-0" style={delay(wait + 120 + i * 60)}>
                    <td className="max-w-[320px] px-5 py-2.5">
                      <Link to={`/media/posts/${p.id}`} className="block truncate font-medium text-fg hover:text-brand-text">{p.title}</Link>
                      <span className="text-xs text-fg-subtle">{POST_TYPE_LABEL[p.type]}</span>
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-2.5">
                      {p.scheduled_at ? formatDate(p.scheduled_at) : '—'}
                      {late > 0 && <span className="ml-2 text-xs font-medium text-danger">Trễ {late} ngày</span>}
                    </td>
                    <td className="px-3 py-2.5"><StatusBadge label={POST_STATUS_LABEL[p.status]} color={POST_STATUS_COLOR[p.status]} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {p.channel ? <>{p.channel.name}<span className="ml-1 text-xs text-fg-faint">{PLATFORM_LABEL[p.channel.platform]}</span></> : '—'}
                    </td>
                    <td className="px-5 py-2.5">{p.owner ? <Avatar name={p.owner.name} src={p.owner.avatar_url} /> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

/* ─── Trang ────────────────────────────────────────────────────────────────── */

const ExecutiveDashboardPage: React.FC = () => {
  const [range, setRange] = useState<OverviewRange>('month');
  const media = useMediaOverview({ range });
  const monthly = useMonthlyOverview();

  const data = media.data;
  const m = monthly.data;
  const refreshing = media.isFetching || monthly.isFetching;

  const trend: TrendPoint[] = useMemo(() => {
    if (!data) return [];
    const prev = data.previous_trend ?? [];
    // Mốc sau hôm nay (phần còn lại của tháng/quý/năm đang chạy) chưa có dữ liệu: để trống, không vẽ thành 0.
    // Kỳ trước cũng cắt ở cùng mốc — backend chỉ so tới cùng thời điểm của kỳ trước.
    const t0 = new Date();
    const todayKey = `${t0.getFullYear()}-${pad2(t0.getMonth() + 1)}-${pad2(t0.getDate())}`;
    return data.trend.map((t, i) => {
      const l = bucketLabel(t.bucket, data.period.unit);
      const future = t.bucket.slice(0, 10) > todayKey;
      return { key: t.bucket, label: l.short, title: l.long, current: future ? null : t.views, previous: future ? null : prev[i]?.views ?? null, posts: t.posts };
    });
  }, [data]);
  const hasPrevious = (data?.previous_trend?.length ?? 0) > 0;

  const k = data?.kpis;
  const error = (media.error ?? monthly.error) as Error | null;
  const snow = useSnowSetting();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <AppLayout>
      {snow.on && <Snowfall />}
      <div className={`flex flex-col gap-5 transition-opacity ${media.isPlaceholderData ? 'opacity-70' : ''}`}>
        {/* Dải đầu trang: luôn nền navy, chữ trắng, điểm nhấn gold */}
        <section className="animate-rise relative overflow-hidden rounded-[20px] bg-[linear-gradient(135deg,#000040_0%,#0b1d4f_55%,#13294b_100%)] px-5 py-6 text-white shadow-[0_12px_40px_-16px_rgba(0,0,64,0.55)] ring-1 ring-white/5 sm:px-7 sm:py-7">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#e0c060]/15 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-sky-400/10 blur-3xl" />

          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e0c060]">Bảng điều hành</p>
              <h1 className="mt-1.5 text-[24px] font-semibold leading-tight tracking-tight sm:text-[28px]">Truyền thông &amp; đội ngũ</h1>
              <p className="mt-1 text-sm text-white/65">{data ? periodText(data.period) : 'Đang tải số liệu…'}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex rounded-control bg-white/10 p-0.5 ring-1 ring-white/10" role="group" aria-label="Khoảng thời gian">
                {RANGES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setRange(r.value)}
                    aria-pressed={range === r.value}
                    className={`cursor-pointer rounded-[6px] px-3 py-1.5 text-xs font-medium transition ${
                      range === r.value ? 'bg-[#e0c060] text-[#1a1400] shadow-sm' : 'text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              {!reducedMotion && (
                <button
                  type="button"
                  onClick={snow.toggle}
                  aria-pressed={snow.on}
                  aria-label={snow.on ? 'Tắt tuyết rơi' : 'Bật tuyết rơi'}
                  title={snow.on ? 'Tắt tuyết rơi' : 'Bật tuyết rơi'}
                  className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-control ring-1 transition ${
                    snow.on ? 'bg-[#e0c060]/20 text-[#e0c060] ring-[#e0c060]/40 hover:bg-[#e0c060]/30' : 'bg-white/10 text-white/60 ring-white/10 hover:bg-white/20 hover:text-white'
                  }`}
                >
                  <Snowflake className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => { void media.refetch(); void monthly.refetch(); }}
                disabled={refreshing}
                aria-label="Làm mới dữ liệu"
                title="Làm mới dữ liệu"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control bg-white/10 ring-1 ring-white/10 transition hover:bg-white/20 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <HeroStat icon={Newspaper} label="Bài đã đăng" value={k?.posts_published.value} delta={<Delta pct={k?.posts_published.change_pct} />} wait={120} />
            <HeroStat icon={Eye} label="Lượt xem" value={k?.views.value} delta={<Delta pct={k?.views.change_pct} />} wait={200} />
            <HeroStat icon={Heart} label="Tương tác" value={k?.engagement.value} delta={<Delta pct={k?.engagement.change_pct} />} wait={280} />
            <HeroStat icon={Users} label="Người theo dõi" value={k?.followers} delta={<Delta abs={k?.follower_growth ?? null} />} wait={360} />
          </div>
        </section>

        {error && !data && !m && (
          <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error.message}</p>
        )}

        {/* Sức khoẻ hoạt động */}
        {m ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            <TaskHealth m={m} wait={300} />
            <KpiHealth m={m} wait={400} />
            <Attention m={m} wait={500} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-64" />)}</div>
        )}

        {/* Xu hướng: key theo kỳ để đổi Tháng/Quý/Năm là vẽ lại từ đầu */}
        <Card
          title="Lượt xem theo thời gian"
          icon={Eye}
          subtitle={k ? `${formatNumber(k.views.value)} lượt xem trong kỳ${k.engagement_rate != null ? ` · tỉ lệ tương tác ${k.engagement_rate.toLocaleString('vi-VN')}%` : ''}` : undefined}
          wait={550}
        >
          {data ? <ViewsTrendChart key={range} points={trend} hasPrevious={hasPrevious} /> : <div className="skeleton h-60" />}
        </Card>

        {data ? (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Channels data={data} wait={600} />
            <Campaigns data={data} wait={680} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">{[0, 1].map((i) => <div key={i} className="skeleton h-64" />)}</div>
        )}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {m ? <Team m={m} wait={700} /> : <div className="skeleton h-64" />}
          {data ? <TopPosts data={data} wait={780} /> : <div className="skeleton h-64" />}
        </div>

        {m && <DuePosts m={m} wait={800} />}
      </div>
    </AppLayout>
  );
};

export default ExecutiveDashboardPage;
