import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, ExternalLink, Megaphone, RefreshCw, Trophy } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { ChartCard } from '../../components/reports/ChartCard';
import { EngagementAreaChart } from '../../components/Media/EngagementAreaChart';
import { AlertStrip, CampaignProgressPanel, PipelineCard } from '../../components/Media/OverviewExtras';
import { ChangeBadge, formatCompactNumber } from '../../components/Media/MediaUi';
import { AnimatedCounter } from '../../components/common/AnimatedCounter';
import { StatusBadge } from '../../components/common/StatusBadge';
import { iconButton, toolbarSelect } from '../../components/common/ui';
import { EmptyCell, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useCampaigns, useChannels, useMediaOverview } from '../../hooks/useMedia';
import { formatDate } from '../../utils/datetime';
import {
  CAMPAIGN_STATUS_COLOR,
  CAMPAIGN_STATUS_LABEL,
  PLATFORM_LABEL,
  POST_TYPE_LABEL,
  type MediaOverview,
  type OverviewRange,
} from '../../types/media';

/* ==========================================================================
   TỔNG QUAN TRUYỀN THÔNG
   --------------------------------------------------------------------------
   Tập trung hoàn toàn vào số liệu truyền thông: 4 chỉ số trọng tâm (Lượt xem,
   Bài đăng, Tương tác, Người theo dõi), biểu đồ so sánh tương tác mạng xã
   hội, hiệu quả theo kênh, top bài đăng và bảng kế hoạch tháng tới.
   ========================================================================== */

const RANGES: { value: OverviewRange; label: string }[] = [
  { value: '7d', label: '7 ngày qua' },
  { value: '30d', label: '30 ngày qua' },
  { value: 'month', label: 'Tháng này' },
  { value: 'quarter', label: 'Quý này' },
  { value: 'year', label: 'Năm nay' },
  { value: 'all', label: 'Toàn thời gian' },
];

const STORE_KEY = 'lh_overview_range';
const readRange = (): OverviewRange => {
  try {
    const v = localStorage.getItem(STORE_KEY);
    if (RANGES.some((r) => r.value === v)) return v as OverviewRange;
  } catch {
    /* bỏ qua */
  }
  // Team nhập số liệu theo tuần nên "7 ngày qua" thường trống giữa tuần → mặc định theo tháng
  return 'month';
};

const bucketLabel = (key: string, unit: MediaOverview['period']['unit']) => {
  const [y, m, d] = key.split('-').map(Number);
  if (unit === 'year') return { short: `${y}`, long: `Năm ${y}` };
  if (unit === 'month') return { short: `Th${m}`, long: `Tháng ${m}/${y}` };
  return { short: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`, long: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` };
};

const KpiCard: React.FC<{ title: string; value: number | null; change?: number | null; note?: React.ReactNode; idx: number }> = ({ title, value, change, note, idx }) => (
  <div className="flex flex-col rounded-card border border-line bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-line-strong motion-reduce:hover:translate-y-0">
    <span className="text-sm text-fg-subtle">{title}</span>
    <span className="tnum mt-2 text-kpi font-semibold text-fg">
      {value === null ? '—' : <AnimatedCounter value={value} decimals={0} duration={800 + idx * 100} />}
    </span>
    <div className="tnum mt-4 border-t border-divider pt-3">
      {change !== undefined ? <ChangeBadge value={change} /> : <span className="text-xs text-fg-subtle">{note}</span>}
    </div>
  </div>
);

const OverviewPage: React.FC = () => {
  const [range, setRange] = useState<OverviewRange>(readRange);
  const [channelId, setChannelId] = useState<number | ''>('');
  const [campaignId, setCampaignId] = useState<number | ''>('');
  const [comparePrev, setComparePrev] = useState(true);

  const { data: channels = [] } = useChannels();
  const { data: campaigns } = useCampaigns({ limit: 200 });
  const { data, isLoading, isFetching, isPlaceholderData, refetch, error } = useMediaOverview({ range, channel_id: channelId, campaign_id: campaignId });

  const changeRange = (r: OverviewRange) => {
    setRange(r);
    try {
      localStorage.setItem(STORE_KEY, r);
    } catch {
      /* bỏ qua */
    }
  };

  const prevTrend = data?.previous_trend ?? [];
  const engagementPoints = (data?.trend ?? []).map((t, idx) => {
    const label = bucketLabel(t.bucket, data!.period.unit);
    return {
      key: t.bucket,
      label: label.short,
      title: label.long,
      current: t.engagement,
      previous: prevTrend[idx]?.engagement ?? 0,
      views: t.views,
      posts: t.posts,
    };
  });

  const upcoming = data?.upcoming_campaigns ?? [];

  return (
    <AppLayout>
      <div className={`flex flex-col gap-5 transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}>
        <div className="flex flex-col items-start gap-4 pt-1 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-title font-semibold text-fg">Tổng quan truyền thông</h1>
            <p className="mt-1 text-sm text-fg-subtle">Báo cáo hiệu quả các kênh truyền thông, bài đăng và kế hoạch sắp tới.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className={toolbarSelect} value={range} onChange={(e) => changeRange(e.target.value as OverviewRange)} aria-label="Khoảng thời gian">
              {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <select className={toolbarSelect} value={channelId} onChange={(e) => setChannelId(e.target.value ? Number(e.target.value) : '')} aria-label="Kênh">
              <option value="">Mọi kênh</option>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className={toolbarSelect} value={campaignId} onChange={(e) => setCampaignId(e.target.value ? Number(e.target.value) : '')} aria-label="Chiến dịch">
              <option value="">Mọi chiến dịch</option>
              {(campaigns?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button type="button" onClick={() => refetch()} disabled={isFetching} className={`${iconButton} disabled:opacity-50`} aria-label="Làm mới dữ liệu" title="Làm mới dữ liệu">
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-brand' : ''}`} />
            </button>
          </div>
        </div>

        {error && !data && <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{(error as Error).message}</p>}

        {isLoading && !data ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-32" />)}</div>
        ) : data ? (
          <>
            {/* Cần chú ý: bài đến hạn, chiến dịch quá hạn, mục chờ duyệt (chỉ truyền thông) */}
            <AlertStrip data={data} />

            {/* 4 ô KPI truyền thông */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard idx={0} title="Số lượt xem" value={data.kpis.views.value} change={data.kpis.views.change_pct} />
              <KpiCard idx={1} title="Bài đăng" value={data.kpis.posts_published.value} change={data.kpis.posts_published.change_pct} />
              <KpiCard idx={2} title="Tương tác" value={data.kpis.engagement.value} change={data.kpis.engagement.change_pct} />
              <KpiCard
                idx={3}
                title="Người theo dõi"
                value={data.kpis.followers}
                note={
                  data.kpis.follower_growth === null ? 'Chưa có số liệu kênh' : (
                    <>
                      <span className={`font-semibold ${data.kpis.follower_growth >= 0 ? 'text-ok' : 'text-danger'}`}>
                        {data.kpis.follower_growth >= 0 ? '+' : ''}{data.kpis.follower_growth.toLocaleString('vi-VN')}
                      </span>{' '}
                      trong kỳ{data.kpis.engagement_rate !== null && ` · ${data.kpis.engagement_rate.toLocaleString('vi-VN')}% t.tác`}
                    </>
                  )
                }
              />
            </div>

            {/* Biểu đồ lưới so sánh tương tác mạng xã hội */}
            <EngagementAreaChart
              points={engagementPoints}
              totalCurrent={data.kpis.engagement.value}
              totalPrevious={data.kpis.previous_engagement ?? null}
              comparePrev={comparePrev}
              onToggleCompare={setComparePrev}
              range={range}
              onRangeChange={changeRange}
            />

            <PipelineCard pipeline={data.pipeline} />

            <CampaignProgressPanel campaigns={data.campaigns} />

            {/* Theo kênh & Top bài đăng */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <ChartCard title="Theo kênh" icon={Megaphone} flush actions={<Link to="/media/channels" className="text-xs text-fg-subtle hover:text-fg">Quản lý kênh →</Link>}>
                {data.channels.length === 0 ? (
                  <p className="px-6 pb-6 text-xs text-fg-faint">Chưa có kênh nào.</p>
                ) : (
                  <Table style={{ ['--table-edge' as string]: '24px' }}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Kênh</TableHead>
                        <TableHead className="text-right">Bài</TableHead>
                        <TableHead className="text-right">Lượt xem</TableHead>
                        <TableHead className="text-right">Tương tác</TableHead>
                        <TableHead className="text-right">Follower</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.channels.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell><span className="font-medium text-fg">{c.name}</span> <span className="text-xs text-fg-faint">{PLATFORM_LABEL[c.platform]}</span></TableCell>
                          <TableCell className="tnum text-right">{c.posts}</TableCell>
                          <TableCell className="tnum text-right">{formatCompactNumber(c.views)}</TableCell>
                          <TableCell className="tnum text-right">{formatCompactNumber(c.engagement)}</TableCell>
                          <TableCell className="tnum text-right">
                            {c.followers === null ? <EmptyCell /> : formatCompactNumber(c.followers)}
                            {c.follower_growth !== null && c.follower_growth !== 0 && (
                              <span className={`ml-1 text-xs ${c.follower_growth > 0 ? 'text-ok' : 'text-danger'}`}>
                                {c.follower_growth > 0 ? '+' : ''}{formatCompactNumber(c.follower_growth)}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </ChartCard>

              <ChartCard title="Top bài đăng" icon={Trophy} flush>
                {data.top_posts.length === 0 ? (
                  <p className="px-6 pb-6 text-xs text-fg-faint">Chưa có bài nào đăng trong kỳ.</p>
                ) : (
                  <ol className="flex flex-col px-6 pb-4">
                    {data.top_posts.map((p, i) => (
                      <li key={p.id} className="flex items-center gap-3 border-b border-divider py-2.5 last:border-0">
                        <span className="tnum w-5 text-sm font-semibold text-fg-faint">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <Link to={`/media/posts/${p.id}`} className="block truncate text-sm font-medium text-fg hover:text-brand-text">{p.title}</Link>
                          <span className="text-xs text-fg-subtle">{POST_TYPE_LABEL[p.type]}{p.channel_name && ` · ${p.channel_name}`}</span>
                        </div>
                        <div className="tnum text-right text-sm">
                          <div className="font-semibold text-fg">{formatCompactNumber(p.views)}</div>
                          <div className="text-xs text-fg-subtle">{formatCompactNumber(p.engagement)} t.tác</div>
                        </div>
                        {p.url && (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label="Mở bài trên nền tảng" title="Mở bài trên nền tảng" className="-m-2 inline-flex p-2 text-fg-faint transition hover:text-fg"><ExternalLink className="h-3.5 w-3.5" /></a>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </ChartCard>
            </div>

            {/* Mục Report: Bảng kế hoạch tháng tới */}
            <ChartCard
              title="Báo cáo kế hoạch tháng tới"
              icon={CalendarRange}
              flush
              actions={<Link to="/media/campaigns" className="text-xs text-fg-subtle hover:text-fg">Quản lý kế hoạch →</Link>}
            >
              {upcoming.length === 0 ? (
                <p className="px-6 pb-6 text-xs text-fg-faint">Chưa có kế hoạch nào được lên lịch cho tháng tới.</p>
              ) : (
                <Table style={{ ['--table-edge' as string]: '24px' }}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Mã KH</TableHead>
                      <TableHead>Tên kế hoạch</TableHead>
                      <TableHead>Hạng mục</TableHead>
                      <TableHead>Kênh triển khai</TableHead>
                      <TableHead>Thời gian</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead className="text-right">Tài liệu</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {upcoming.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="tnum text-xs text-fg-subtle">{c.code ?? '—'}</TableCell>
                        <TableCell className="font-medium text-fg">
                          <Link to={`/media/campaigns?id=${c.id}`} className="hover:text-brand-text hover:underline">{c.name}</Link>
                        </TableCell>
                        <TableCell className="text-xs text-fg-body">{c.category ?? '—'}</TableCell>
                        <TableCell className="text-xs text-fg-subtle">{c.channels_note ?? '—'}</TableCell>
                        <TableCell className="tnum text-xs text-fg-subtle">
                          {c.start_date ? formatDate(c.start_date) : '—'}
                          {c.end_date ? ` → ${formatDate(c.end_date)}` : ''}
                        </TableCell>
                        <TableCell>
                          <StatusBadge label={CAMPAIGN_STATUS_LABEL[c.status]} color={CAMPAIGN_STATUS_COLOR[c.status]} />
                        </TableCell>
                        <TableCell className="text-right">
                          {c.doc_url ? (
                            <a href={c.doc_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-text hover:underline">
                              Mở <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : <EmptyCell />}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </ChartCard>
          </>
        ) : null}
      </div>
    </AppLayout>
  );
};

export default OverviewPage;
