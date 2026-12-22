import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { FileDown, Lightbulb } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { ViewsTrendChart, type TrendPoint } from '../../components/Executive/ViewsTrendChart';
import { useAuth } from '../../context/AuthContext';
import { useMediaOverview, useMonthlyOverview } from '../../hooks/useMedia';
import { formatCompactNumber, formatNumber } from '../../utils/formatters';
import { pageTitle, primaryButton, toolbarSelect } from '../../constants/ui';
import {
  CAMPAIGN_STATUS_LABEL,
  PLATFORM_LABEL,
  type MediaOverview,
  type MonthlyOverview,
} from '../../types/media';
import logoFull from '../../assets/logo-full.png';

/* ==========================================================================
   BÁO CÁO THÁNG — tờ báo cáo A4 để gửi / trình chiếu
   --------------------------------------------------------------------------
   Một tháng cụ thể (?month=YYYY-MM, mặc định tháng vừa kết thúc), so với trọn
   tháng trước. Đọc lại /reports/overview?month= và /reports/monthly-overview
   ?month= — không ghi gì. Phần "Điểm chính" sinh tự động từ số liệu theo quy
   tắc cố định (không dùng AI), để ai đọc cũng kiểm chứng được.

   Xuất PDF = in của trình duyệt: bản in là một portal ngoài #root (.print-only)
   nên không dính sidebar / thanh trên; tờ báo cáo luôn nền sáng (.paper).
   ========================================================================== */

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `Tháng ${m}/${y}`;
};
const PRINT_CHART_WIDTH = 680;

/** 12 tháng gần nhất (mới nhất trước) cho ô chọn tháng. */
const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => ymKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
};

const pct = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString('vi-VN')}%`);
const pctTone = (v: number | null | undefined) => (v == null || v === 0 ? 'text-fg-subtle' : v > 0 ? 'text-ok' : 'text-danger');

/* ─── Điểm chính tự động ───────────────────────────────────────────────────── */

const buildInsights = (data: MediaOverview, m: MonthlyOverview | undefined): string[] => {
  const k = data.kpis;
  const out: string[] = [];
  const change = (v: number | null) => (v == null ? '' : v === 0 ? ', không đổi so với tháng trước' : `, ${v > 0 ? 'tăng' : 'giảm'} ${Math.abs(v).toLocaleString('vi-VN')}% so với tháng trước`);

  out.push(`Đăng ${formatNumber(k.posts_published.value)} bài${change(k.posts_published.change_pct)}.`);
  out.push(`Đạt ${formatNumber(k.views.value)} lượt xem${change(k.views.change_pct)}; ${formatNumber(k.engagement.value)} lượt tương tác${k.engagement_rate != null ? ` (tỉ lệ ${k.engagement_rate.toLocaleString('vi-VN')}%)` : ''}.`);

  const totalViews = data.channels.reduce((s, c) => s + c.views, 0);
  const topCh = [...data.channels].sort((a, b) => b.views - a.views)[0];
  if (topCh && totalViews > 0) {
    out.push(`Kênh hiệu quả nhất: ${topCh.name} (${PLATFORM_LABEL[topCh.platform]}), chiếm ${Math.round((topCh.views / totalViews) * 100)}% lượt xem.`);
  }
  if (k.follower_growth != null && k.follower_growth !== 0) {
    out.push(`Người theo dõi ${k.follower_growth > 0 ? 'tăng' : 'giảm'} ${formatNumber(Math.abs(k.follower_growth))}, tổng ${formatNumber(k.followers)}.`);
  }
  const top = data.top_posts[0];
  if (top) out.push(`Bài nổi bật nhất: “${top.title}” với ${formatNumber(top.views)} lượt xem.`);

  const over = data.campaigns.filter((c) => (c.budget_used_pct ?? 0) > 100);
  if (over.length) out.push(`Vượt ngân sách: ${over.map((c) => `${c.name} (${Math.round(c.budget_used_pct!)}%)`).join(', ')}.`);

  if (m) {
    const withTarget = m.kpis.filter((x) => x.target && x.target > 0);
    if (withTarget.length) {
      const reached = withTarget.filter((x) => (x.actual ?? 0) >= (x.target ?? 0));
      const missed = withTarget.filter((x) => (x.actual ?? 0) < (x.target ?? 0));
      out.push(
        `KPI: đạt ${reached.length}/${withTarget.length} chỉ tiêu` +
          (missed.length ? `; chưa đạt ${missed.map((x) => `${x.name} (${Math.round(((x.actual ?? 0) / (x.target ?? 1)) * 100)}%)`).join(', ')}.` : '.')
      );
    }
    if (m.tasks.total > 0) {
      out.push(`Công việc: hoàn thành ${m.tasks.done}/${m.tasks.total} việc${m.tasks.completion_rate != null ? ` (${Math.round(m.tasks.completion_rate)}%)` : ''}${m.tasks.overdue > 0 ? `, còn ${m.tasks.overdue} việc quá hạn` : ''}.`);
    }
  }
  return out;
};

/* ─── Tờ báo cáo (dùng chung cho màn hình và bản in) ──────────────────────── */

const H2: React.FC<{ n: number; children: React.ReactNode }> = ({ n, children }) => (
  <h2 className="mb-2 mt-6 flex items-baseline gap-2 border-b border-line pb-1.5 text-[15px] font-semibold text-fg">
    <span className="text-brand-text">{n}.</span> {children}
  </h2>
);

const Th: React.FC<{ children: React.ReactNode; right?: boolean }> = ({ children, right }) => (
  <th className={`border-b border-line px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle ${right ? 'text-right' : 'text-left'}`}>{children}</th>
);
const Td: React.FC<{ children: React.ReactNode; right?: boolean; className?: string }> = ({ children, right, className = '' }) => (
  <td className={`border-b border-divider px-2 py-1.5 ${right ? 'tnum text-right' : ''} ${className}`}>{children}</td>
);

const ReportSheet: React.FC<{ ym: string; data: MediaOverview; m?: MonthlyOverview; author?: string | null; print?: boolean }> = ({ ym, data, m, author, print }) => {
  const k = data.kpis;
  const insights = useMemo(() => buildInsights(data, m), [data, m]);
  const trend: TrendPoint[] = useMemo(() => {
    const prev = data.previous_trend ?? [];
    return data.trend.map((t, i) => {
      const [y, mo, d] = t.bucket.split('-').map(Number);
      return { key: t.bucket, label: `${pad2(d)}/${pad2(mo)}`, title: `${pad2(d)}/${pad2(mo)}/${y}`, current: t.views, previous: prev[i]?.views ?? null, posts: t.posts };
    });
  }, [data]);
  const totalViews = data.channels.reduce((s, c) => s + c.views, 0);
  const generated = new Date();

  const rows: { label: string; value: string; change: number | null }[] = [
    { label: 'Bài đã đăng', value: formatNumber(k.posts_published.value), change: k.posts_published.change_pct },
    { label: 'Lượt xem', value: formatNumber(k.views.value), change: k.views.change_pct },
    { label: 'Tương tác', value: formatNumber(k.engagement.value), change: k.engagement.change_pct },
    { label: 'Tiếp cận', value: formatNumber(k.reach.value), change: k.reach.change_pct },
    { label: 'Tỉ lệ tương tác', value: k.engagement_rate != null ? `${k.engagement_rate.toLocaleString('vi-VN')}%` : '—', change: null },
    { label: 'Người theo dõi', value: k.followers != null ? formatNumber(k.followers) : '—', change: null },
  ];

  return (
    <article className={`paper mx-auto w-full max-w-[210mm] text-[13px] leading-relaxed text-fg-body ${print ? '' : 'rounded-card border border-line px-6 py-7 shadow-card sm:px-10 sm:py-9'}`}>
      {/* Đầu báo cáo */}
      <header className="print-keep flex items-start justify-between gap-4 border-b-2 border-brand pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-text">Báo cáo truyền thông</p>
          <h1 className="mt-1 text-[24px] font-semibold leading-tight text-fg">{monthLabel(ym)}</h1>
          <p className="mt-1 text-xs text-fg-subtle">
            So sánh với tháng trước · Lập ngày {pad2(generated.getDate())}/{pad2(generated.getMonth() + 1)}/{generated.getFullYear()}{author ? ` · ${author}` : ''}
          </p>
        </div>
        <img src={logoFull} alt="LightHuman" className="h-12 w-auto shrink-0" />
      </header>

      {/* 1. Điểm chính */}
      <section className="print-keep">
        <H2 n={1}>Điểm chính</H2>
        <ul className="flex flex-col gap-1.5">
          {insights.map((t) => (
            <li key={t} className="flex gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 2. Chỉ số chính */}
      <section className="print-keep">
        <H2 n={2}>Chỉ số chính</H2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rows.map((r) => (
            <div key={r.label} className="rounded-control border border-line px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-fg-subtle">{r.label}</p>
              <p className="tnum text-[20px] font-semibold leading-tight text-fg">{r.value}</p>
              <p className={`tnum text-xs font-medium ${pctTone(r.change)}`}>{r.change == null ? '\u00a0' : `${pct(r.change)} so với tháng trước`}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Xu hướng */}
      <section className="print-keep">
        <H2 n={3}>Lượt xem theo ngày</H2>
        <ViewsTrendChart points={trend} hasPrevious={(data.previous_trend?.length ?? 0) > 0} staticWidth={print ? PRINT_CHART_WIDTH : undefined} />
      </section>

      {/* 4. Kênh */}
      <section className="print-keep">
        <H2 n={4}>Hiệu quả theo kênh</H2>
        {data.channels.length === 0 ? <p className="text-fg-subtle">Chưa có kênh.</p> : (
          <table className="w-full border-collapse">
            <thead><tr><Th>Kênh</Th><Th right>Bài</Th><Th right>Lượt xem</Th><Th right>Tỉ trọng</Th><Th right>Tương tác</Th><Th right>Người theo dõi</Th></tr></thead>
            <tbody>
              {[...data.channels].sort((a, b) => b.views - a.views).map((c) => (
                <tr key={c.id}>
                  <Td><span className="font-medium text-fg">{c.name}</span> <span className="text-xs text-fg-faint">{PLATFORM_LABEL[c.platform]}</span></Td>
                  <Td right>{c.posts}</Td>
                  <Td right>{formatNumber(c.views)}</Td>
                  <Td right>{totalViews > 0 ? `${Math.round((c.views / totalViews) * 100)}%` : '—'}</Td>
                  <Td right>{formatNumber(c.engagement)}</Td>
                  <Td right>
                    {c.followers != null ? formatNumber(c.followers) : '—'}
                    {c.follower_growth ? <span className={`ml-1 text-xs ${c.follower_growth > 0 ? 'text-ok' : 'text-danger'}`}>{c.follower_growth > 0 ? '+' : '−'}{formatCompactNumber(Math.abs(c.follower_growth))}</span> : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 5. Bài nổi bật */}
      <section className="print-keep">
        <H2 n={5}>Bài nổi bật</H2>
        {data.top_posts.length === 0 ? <p className="text-fg-subtle">Chưa có bài nào có số liệu trong tháng.</p> : (
          <table className="w-full border-collapse">
            <thead><tr><Th>#</Th><Th>Bài đăng</Th><Th>Kênh</Th><Th right>Lượt xem</Th><Th right>Tương tác</Th></tr></thead>
            <tbody>
              {data.top_posts.slice(0, 5).map((p, i) => (
                <tr key={p.id}>
                  <Td className="w-6 font-semibold text-brand-text">{i + 1}</Td>
                  <Td><span className="font-medium text-fg">{p.title}</span></Td>
                  <Td>{p.channel_name ?? '—'}</Td>
                  <Td right>{formatNumber(p.views)}</Td>
                  <Td right>{formatNumber(p.engagement)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 6. Chiến dịch */}
      <section className="print-keep">
        <H2 n={6}>Chiến dịch</H2>
        {data.campaigns.length === 0 ? <p className="text-fg-subtle">Không có chiến dịch trong tháng.</p> : (
          <table className="w-full border-collapse">
            <thead><tr><Th>Chiến dịch</Th><Th>Trạng thái</Th><Th right>Ngân sách</Th><Th right>Đã chi</Th><Th right>Đã dùng</Th><Th right>Lượt xem</Th></tr></thead>
            <tbody>
              {data.campaigns.map((c) => {
                const over = (c.budget_used_pct ?? 0) > 100;
                return (
                  <tr key={c.id}>
                    <Td><span className="font-medium text-fg">{c.name}</span></Td>
                    <Td>{CAMPAIGN_STATUS_LABEL[c.status]}</Td>
                    <Td right>{c.budget != null ? `${formatNumber(c.budget)} đ` : '—'}</Td>
                    <Td right>{formatNumber(c.spent)} đ</Td>
                    <Td right className={over ? 'font-semibold text-danger' : ''}>{c.budget_used_pct != null ? `${Math.round(c.budget_used_pct)}%` : '—'}</Td>
                    <Td right>{formatNumber(c.views)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* 7. KPI */}
      <section className="print-keep">
        <H2 n={7}>KPI tháng</H2>
        {!m ? <p className="text-fg-subtle">Đang tải…</p> : m.kpis.length === 0 ? <p className="text-fg-subtle">Chưa đặt KPI cho tháng này.</p> : (
          <table className="w-full border-collapse">
            <thead><tr><Th>Hạng mục</Th><Th>Phụ trách</Th><Th right>Chỉ tiêu</Th><Th right>Thực tế</Th><Th right>Đạt</Th></tr></thead>
            <tbody>
              {m.kpis.map((x) => {
                const p = x.target ? ((x.actual ?? 0) / x.target) * 100 : null;
                return (
                  <tr key={x.id}>
                    <Td><span className="font-medium text-fg">{x.name}</span></Td>
                    <Td>{x.owner?.name ?? 'Cả team'}</Td>
                    <Td right>{x.target != null ? `${formatNumber(x.target)}${x.unit ? ` ${x.unit}` : ''}` : '—'}</Td>
                    <Td right>{x.actual != null ? formatNumber(x.actual) : '—'}</Td>
                    <Td right className={p == null ? '' : p >= 100 ? 'font-semibold text-ok' : 'font-semibold text-fg'}>{p == null ? '—' : `${Math.round(p)}%`}</Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* 8. Công việc & đội ngũ */}
      <section className="print-keep">
        <H2 n={8}>Công việc &amp; đội ngũ</H2>
        {!m ? <p className="text-fg-subtle">Đang tải…</p> : (
          <>
            <p className="mb-2">
              {m.tasks.total} việc trong tháng: <b>{m.tasks.done}</b> đã xong, {m.tasks.in_progress} đang làm, {m.tasks.review} chờ duyệt, {m.tasks.todo} chưa bắt đầu
              {m.tasks.completion_rate != null && <> — hoàn thành <b>{Math.round(m.tasks.completion_rate)}%</b></>}.
            </p>
            {m.member_progress.length > 0 && (
              <table className="w-full border-collapse">
                <thead><tr><Th>Thành viên</Th><Th right>Việc</Th><Th right>Đã xong</Th><Th right>Hoàn thành</Th><Th right>Quá hạn</Th><Th right>Bài đã đăng</Th></tr></thead>
                <tbody>
                  {[...m.member_progress].sort((a, b) => b.total_tasks - a.total_tasks).map((p) => (
                    <tr key={p.user.id}>
                      <Td><span className="font-medium text-fg">{p.user.name ?? '—'}</span></Td>
                      <Td right>{p.total_tasks}</Td>
                      <Td right>{p.done_tasks}</Td>
                      <Td right>{p.completion_rate != null ? `${Math.round(p.completion_rate)}%` : '—'}</Td>
                      <Td right className={p.overdue_tasks > 0 ? 'font-semibold text-danger' : ''}>{p.overdue_tasks}</Td>
                      <Td right>{p.posts_published}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>

      {/* Ngắn, sát nội dung: chân trang không bị đẩy sang một trang riêng khi in */}
      <footer className="mt-4 border-t border-line pt-1.5 text-[10px] text-fg-faint">
        Tạo tự động từ LightHuman · Lượt xem / tương tác theo số liệu kênh nếu có, không thì theo từng bài.
      </footer>
    </article>
  );
};

/* ─── Trang ────────────────────────────────────────────────────────────────── */

const MonthlyReportPage: React.FC = () => {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const months = useMemo(() => recentMonths(), []);
  // Mặc định: tháng vừa kết thúc (báo cáo thường làm cho tháng đã trọn)
  const ym = params.get('month') && /^\d{4}-\d{2}$/.test(params.get('month')!) ? params.get('month')! : months[1];

  const media = useMediaOverview({ range: 'month', month: ym });
  const monthly = useMonthlyOverview(true, ym);
  const data = media.data;
  const error = (media.error ?? monthly.error) as Error | null;

  const choose = (v: string) => {
    const next = new URLSearchParams(params);
    next.set('month', v);
    setParams(next, { replace: true });
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Báo cáo tháng</h1>
            <p className="mt-1 text-sm text-fg-subtle">Tờ báo cáo A4 để gửi hoặc trình chiếu · bấm “Xuất PDF” rồi chọn “Lưu dưới dạng PDF”.</p>
          </div>
          <div className="flex items-center gap-2">
            <select className={toolbarSelect} value={ym} onChange={(e) => choose(e.target.value)} aria-label="Chọn tháng">
              {(months.includes(ym) ? months : [ym, ...months]).map((v, i) => (
                <option key={v} value={v}>{monthLabel(v)}{v === months[0] && i === 0 ? ' (đang chạy)' : ''}</option>
              ))}
            </select>
            <button type="button" className={primaryButton} onClick={() => window.print()} disabled={!data}>
              <FileDown className="h-3.5 w-3.5" /> Xuất PDF
            </button>
          </div>
        </div>

        {ym === months[0] && (
          <p className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-xs text-fg-subtle">
            <Lightbulb className="h-3.5 w-3.5 text-brand-text" /> Tháng này chưa kết thúc: số liệu tính tới hôm nay và so với cùng số ngày trước đó.
          </p>
        )}

        {error && !data ? (
          <p className="rounded-control border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error.message}</p>
        ) : !data ? (
          <div className="skeleton mx-auto h-[900px] w-full max-w-[210mm]" />
        ) : (
          <div className={media.isFetching ? 'opacity-70 transition-opacity' : ''}>
            <ReportSheet ym={ym} data={data} m={monthly.data} author={user?.name} />
          </div>
        )}
      </div>

      {/* Bản in: ngoài #root để không dính sidebar / thanh trên (xem .print-only ở index.css) */}
      {data && createPortal(
        <div className="print-only">
          <ReportSheet ym={ym} data={data} m={monthly.data} author={user?.name} print />
        </div>,
        document.body
      )}
    </AppLayout>
  );
};

export default MonthlyReportPage;
