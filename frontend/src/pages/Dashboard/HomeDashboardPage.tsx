import React from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock, CheckCircle2, Flag, ListChecks, RefreshCw, Target, Users, Eye,
} from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { ChartCard } from '../../components/reports/ChartCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Avatar, formatNumber } from '../../components/Media/MediaUi';
import { iconButton, pageTitle } from '../../constants/ui';
import { EmptyCell, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useMediaOverview, useMonthlyOverview } from '../../hooks/useMedia';
import { formatDate } from '../../utils/datetime';
import { POST_STATUS_COLOR, POST_STATUS_LABEL, POST_TYPE_LABEL, PLATFORM_LABEL, type MediaOverview, type MonthlyOverview } from '../../types/media';

/* ==========================================================================
   TRANG CHỦ — DASHBOARD TỔNG (admin / trưởng nhóm)
   --------------------------------------------------------------------------
   Một cái nhìn cho cả ba mảng: truyền thông, công việc, kế hoạch. Mỗi mảng chỉ
   là phần TÓM TẮT kèm đường dẫn sang trang chi tiết; biểu đồ, bảng kênh, top bài
   nằm ở "Truyền thông → Tổng quan".

   Hai nguồn, không tính lại ở đâu khác nên số liệu không lệch giữa các trang:
     • /reports/overview?range=month   → truyền thông + chiến dịch (cùng nguồn
       với trang Tổng quan truyền thông)
     • /reports/monthly-overview       → công việc, KPI tháng, cảnh báo
   ========================================================================== */

type Tone = 'default' | 'ok' | 'warn' | 'danger';
const TONE_TEXT: Record<Tone, string> = { default: 'text-fg', ok: 'text-ok', warn: 'text-warn', danger: 'text-danger' };

const DAY_MS = 86_400_000;
const monthLabel = (month: string) => {
  const [y, m] = month.split('-');
  return `Tháng ${Number(m)}/${y}`;
};

const Metric: React.FC<{ label: string; value: React.ReactNode; tone?: Tone; hint?: string }> = ({ label, value, tone = 'default', hint }) => (
  <div className="min-w-0">
    <div className="truncate text-xs text-fg-subtle">{label}</div>
    <div className={`tnum mt-0.5 text-2xl font-semibold leading-tight ${TONE_TEXT[tone]}`}>{value}</div>
    {hint && <div className="mt-0.5 truncate text-xs text-fg-faint">{hint}</div>}
  </div>
);

const SummaryCard: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  to: string;
  linkLabel: string;
  children: React.ReactNode;
}> = ({ title, icon: Icon, to, linkLabel, children }) => (
  <section className="flex flex-col rounded-card border border-line bg-surface p-5 shadow-card">
    <header className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-line/70 bg-raised/50 text-fg-subtle">
          <Icon className="h-4 w-4" strokeWidth={1.8} />
        </span>
        {title}
      </h2>
      <Link to={to} className="text-xs text-fg-subtle transition hover:text-fg">{linkLabel} →</Link>
    </header>
    {children}
  </section>
);

const Bar: React.FC<{ pct: number; label: string; tone?: 'brand' | 'danger' }> = ({ pct, label, tone = 'brand' }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
    <div className={`h-full rounded-full transition-all ${tone === 'danger' ? 'bg-danger' : 'bg-brand-text'}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);

const MediaCard: React.FC<{ data: MediaOverview | undefined }> = ({ data }) => (
  <SummaryCard title="Truyền thông" icon={Eye} to="/media" linkLabel="Tổng quan truyền thông">
    {data ? (
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Metric label="Lượt xem" value={formatNumber(data.kpis.views.value)} />
        <Metric label="Tương tác" value={formatNumber(data.kpis.engagement.value)} />
        <Metric label="Bài đã đăng" value={formatNumber(data.kpis.posts_published.value)} />
        <Metric label="Người theo dõi" value={data.kpis.followers === null ? '—' : formatNumber(data.kpis.followers)} />
      </div>
    ) : <div className="skeleton h-28" />}
  </SummaryCard>
);

const TaskCard: React.FC<{ data: MonthlyOverview | undefined }> = ({ data }) => (
  <SummaryCard title="Công việc" icon={ListChecks} to="/tasks/reports" linkLabel="Báo cáo tiến độ">
    {data ? (
      <>
        <div className="flex items-end justify-between gap-3">
          <Metric label="Hoàn thành tháng này" value={`${data.tasks.done}/${data.tasks.total}`} />
          <span className="tnum pb-1 text-sm font-medium text-fg-body">
            {data.tasks.completion_rate === null ? '—' : `${data.tasks.completion_rate.toLocaleString('vi-VN')}%`}
          </span>
        </div>
        <div className="mt-2"><Bar pct={data.tasks.completion_rate ?? 0} label="Tỷ lệ hoàn thành công việc" /></div>
        <div className="mt-4 grid grid-cols-3 gap-x-4">
          <Metric label="Đang làm" value={data.tasks.in_progress} />
          <Metric label="Chờ duyệt" value={data.tasks.review} tone={data.tasks.review > 0 ? 'warn' : 'default'} />
          <Metric label="Trễ hạn" value={data.tasks.overdue} tone={data.tasks.overdue > 0 ? 'danger' : 'ok'} />
        </div>
      </>
    ) : <div className="skeleton h-28" />}
  </SummaryCard>
);

const PlanCard: React.FC<{ media: MediaOverview | undefined; monthly: MonthlyOverview | undefined }> = ({ media, monthly }) => {
  const campaigns = media?.campaigns ?? [];
  const running = campaigns.filter((c) => c.status === 'ACTIVE').length;
  const waiting = campaigns.filter((c) => c.status === 'PLANNED' || c.status === 'PENDING_REVIEW').length;
  const overdue = monthly?.alerts.campaigns_overdue ?? 0;
  const next = media?.upcoming_campaigns?.length ?? 0;
  return (
    <SummaryCard title="Kế hoạch" icon={Flag} to="/media/campaigns" linkLabel="Chiến dịch">
      {media && monthly ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Metric label="Đang chạy" value={running} />
          <Metric label="Chờ chạy / chờ duyệt" value={waiting} />
          <Metric label="Quá hạn chưa đóng" value={overdue} tone={overdue > 0 ? 'danger' : 'ok'} />
          <Metric label="Kế hoạch tháng tới" value={next} hint={next === 0 ? 'Chưa lên lịch' : undefined} />
        </div>
      ) : <div className="skeleton h-28" />}
    </SummaryCard>
  );
};

const MemberTable: React.FC<{ members: MonthlyOverview['member_progress'] }> = ({ members }) => (
  <ChartCard
    title="Tiến độ từng người"
    icon={Users}
    flush
    className="xl:col-span-4"
    actions={<Link to="/tasks/reports" className="text-xs text-fg-subtle hover:text-fg">Báo cáo tiến độ →</Link>}
  >
    {members.length === 0 ? (
      <p className="px-6 pb-6 text-xs text-fg-faint">Chưa có việc nào trong tháng này.</p>
    ) : (
      <Table style={{ ['--table-edge' as string]: '24px' }}>
        <TableHeader>
          <TableRow>
            <TableHead>Thành viên</TableHead>
            <TableHead className="min-w-[150px]">Hoàn thành</TableHead>
            <TableHead className="text-right">Đang làm</TableHead>
            <TableHead className="text-right">Chờ duyệt</TableHead>
            <TableHead className="text-right">Trễ hạn</TableHead>
            <TableHead className="text-right">Bài đăng</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => (
            <TableRow key={m.user.id}>
              <TableCell>
                <div className="flex items-center gap-2.5">
                  <Avatar name={m.user.name} src={m.user.avatar_url} size={28} />
                  <span className="whitespace-nowrap font-medium text-fg">{m.user.name}</span>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-2.5">
                  <div className="w-14 shrink-0"><Bar pct={m.completion_rate ?? 0} label={`Hoàn thành của ${m.user.name}`} /></div>
                  <span className="tnum whitespace-nowrap text-xs text-fg-body">
                    {m.done_tasks}/{m.total_tasks}
                    {m.completion_rate !== null && <span className="ml-1 text-fg-subtle">· {m.completion_rate.toLocaleString('vi-VN')}%</span>}
                  </span>
                </div>
              </TableCell>
              <TableCell className="tnum text-right">{m.in_progress_tasks || <span className="text-fg-faint">—</span>}</TableCell>
              <TableCell className="tnum text-right">
                {m.review_tasks > 0 ? <span className="font-medium text-warn">{m.review_tasks}</span> : <span className="text-fg-faint">—</span>}
              </TableCell>
              <TableCell className="tnum text-right">
                {m.overdue_tasks > 0 ? <span className="font-semibold text-danger">{m.overdue_tasks}</span> : <span className="text-fg-faint">—</span>}
              </TableCell>
              <TableCell className="tnum text-right">{m.posts_published || <span className="text-fg-faint">—</span>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )}
  </ChartCard>
);

const KpiList: React.FC<{ kpis: MonthlyOverview['kpis'] }> = ({ kpis }) => (
  <ChartCard
    title="KPI tháng"
    icon={Target}
    className="xl:col-span-3"
    actions={<Link to="/media/kpis" className="text-xs text-fg-subtle hover:text-fg">Quản lý KPI →</Link>}
  >
    {kpis.length === 0 ? (
      <p className="text-xs text-fg-faint">Chưa có KPI nào cho tháng này.</p>
    ) : (
      <ul className="flex flex-col divide-y divide-divider">
        {kpis.map((k) => {
          const hasTarget = k.target !== null && k.target > 0;
          const pct = hasTarget && k.actual !== null ? (k.actual / (k.target as number)) * 100 : 0;
          return (
            <li key={k.id} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm text-fg" title={k.name}>{k.name}</span>
                <span className="tnum shrink-0 text-sm font-semibold text-fg">
                  {k.actual === null ? '—' : formatNumber(k.actual)}
                  {hasTarget && <span className="font-normal text-fg-subtle"> / {formatNumber(k.target)}{k.unit ? ` ${k.unit}` : ''}</span>}
                </span>
              </div>
              {hasTarget ? (
                <Bar pct={pct} label={`Tiến độ ${k.name}`} />
              ) : (
                <span className="text-xs text-fg-faint">Chưa đặt mục tiêu{k.owner?.name ? ` · ${k.owner.name}` : ''}</span>
              )}
            </li>
          );
        })}
      </ul>
    )}
  </ChartCard>
);

const DuePosts: React.FC<{ posts: MonthlyOverview['due_unpublished_posts']; total: number }> = ({ posts, total }) => {
  const [now] = React.useState(() => Date.now());
  const todayStart = new Date(now).setHours(0, 0, 0, 0);
  const shown = posts.slice(0, 8);
  return (
    <ChartCard
      title="Bài / video đến hạn chưa đăng"
      icon={CalendarClock}
      flush
      actions={<Link to="/media/posts?sort=scheduled" className="text-xs text-fg-subtle hover:text-fg">Xem tất cả{total > shown.length ? ` (${total})` : ''} →</Link>}
    >
      {shown.length === 0 ? (
        <p className="px-6 pb-6 text-xs text-fg-faint">Không có bài nào quá ngày đăng dự kiến.</p>
      ) : (
        <Table style={{ ['--table-edge' as string]: '24px' }}>
          <TableHeader>
            <TableRow>
              <TableHead>Nội dung</TableHead>
              <TableHead>Ngày đăng dự kiến</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead>Kênh</TableHead>
              <TableHead>Người làm</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((p) => {
              const late = p.scheduled_at ? Math.floor((todayStart - new Date(p.scheduled_at).getTime()) / DAY_MS) : 0;
              return (
                <TableRow key={p.id}>
                  <TableCell className="max-w-[340px]">
                    <Link to={`/media/posts/${p.id}`} className="block truncate font-medium text-fg hover:text-brand-text">{p.title}</Link>
                    <span className="text-xs text-fg-subtle">{POST_TYPE_LABEL[p.type]}</span>
                  </TableCell>
                  <TableCell className="tnum whitespace-nowrap">
                    {p.scheduled_at ? formatDate(p.scheduled_at) : <EmptyCell />}
                    {late > 0 && <span className="ml-2 text-xs font-medium text-danger">Trễ {late} ngày</span>}
                  </TableCell>
                  <TableCell><StatusBadge label={POST_STATUS_LABEL[p.status]} color={POST_STATUS_COLOR[p.status]} /></TableCell>
                  <TableCell>
                    {p.channel ? <span className="whitespace-nowrap">{p.channel.name}<span className="ml-1 text-xs text-fg-faint">{PLATFORM_LABEL[p.channel.platform]}</span></span> : <EmptyCell />}
                  </TableCell>
                  <TableCell>{p.owner ? <Avatar name={p.owner.name} src={p.owner.avatar_url} /> : <EmptyCell />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </ChartCard>
  );
};

const HomeDashboardPage: React.FC = () => {
  const media = useMediaOverview({ range: 'month' });
  const monthly = useMonthlyOverview();
  const m = monthly.data;
  const mediaData = media.data;
  const refreshing = media.isFetching || monthly.isFetching;


  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Tổng quan hoạt động</h1>
            <p className="mt-1 text-sm text-fg-subtle">
              Truyền thông, công việc và kế hoạch của cả team{m ? ` · ${monthLabel(m.month)}` : ''}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { void media.refetch(); void monthly.refetch(); }}
            disabled={refreshing}
            className={`${iconButton} disabled:opacity-50`}
            aria-label="Làm mới dữ liệu"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-brand' : ''}`} />
          </button>
        </div>

        {monthly.error && !m && (
          <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{(monthly.error as Error).message}</p>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <MediaCard data={mediaData} />
          <TaskCard data={m} />
          <PlanCard media={mediaData} monthly={m} />
        </div>

        {m ? (
          <>
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-7">
              <MemberTable members={m.member_progress} />
              <KpiList kpis={m.kpis} />
            </div>
            <DuePosts posts={m.due_unpublished_posts} total={m.alerts.posts_due} />
          </>
        ) : !monthly.error ? (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
            <div className="skeleton h-64 xl:col-span-4" />
            <div className="skeleton h-64 xl:col-span-3" />
          </div>
        ) : null}

        <p className="flex items-center gap-1.5 text-xs text-fg-faint">
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.8} />
          Việc đã Hủy không tính vào tổng. Biểu đồ, bảng theo kênh và top bài đăng nằm ở Truyền thông → Tổng quan.
        </p>
      </div>
    </AppLayout>
  );
};

export default HomeDashboardPage;
