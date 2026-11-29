import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarX2, CheckCircle2, Clock3, FileCheck2, GitBranch, Megaphone } from 'lucide-react';
import { ChartCard } from '../reports/ChartCard';
import { StatusBadge } from '../common/StatusBadge';
import { EmptyCell, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { formatDate } from '../../utils/datetime';
import {
  CAMPAIGN_STATUS_COLOR,
  CAMPAIGN_STATUS_LABEL,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  type MediaOverview,
  type PostStatus,
} from '../../types/media';

/* ==========================================================================
   TRANG CHỦ — CẦN CHÚ Ý · PIPELINE NỘI DUNG · CHIẾN DỊCH
   --------------------------------------------------------------------------
   Ba khối giúp admin nhìn một lượt "cái gì đang trễ, nội dung đang kẹt ở
   đâu, chiến dịch tới đâu rồi" mà không phải mở từng trang.
   ========================================================================== */

type Tone = 'danger' | 'warn';

const ALERT_TONE: Record<Tone, string> = {
  danger: 'border-danger/30 bg-danger/5 text-danger hover:border-danger/60',
  warn: 'border-warn/30 bg-warn/5 text-warn hover:border-warn/60',
};

interface AlertItem {
  key: string;
  to: string;
  tone: Tone;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  count: number;
  label: string;
}

/** Dải cảnh báo: chỉ liệt kê mục > 0; không có gì thì báo "đúng hạn" bằng một dòng xanh. */
export const AlertStrip: React.FC<{ data: MediaOverview }> = ({ data }) => {
  const a = data.alerts;
  if (!a) return null;

  // Trang này chỉ nói về truyền thông — việc làm có trang riêng, không trộn vào đây
  const reviewTotal = a.posts_review + a.campaigns_review;

  const items: AlertItem[] = [
    { key: 'posts-due', to: '/media/posts?sort=scheduled', tone: 'danger' as const, icon: CalendarX2, count: a.posts_due, label: 'bài đến hạn chưa đăng' },
    { key: 'campaign-overdue', to: '/media/campaigns', tone: 'warn' as const, icon: Megaphone, count: a.campaigns_overdue, label: 'chiến dịch quá hạn chưa đóng' },
    { key: 'review', to: a.posts_review > 0 ? '/media/posts?status=REVIEW' : '/media/campaigns', tone: 'warn' as const, icon: Clock3, count: reviewTotal, label: 'bài / chiến dịch chờ duyệt' },
  ].filter((i) => i.count > 0);

  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-control border border-ok/30 bg-ok/5 px-4 py-2.5 text-sm text-ok" role="status">
        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} />
        Truyền thông đang đúng hạn — không có bài quá hạn, chiến dịch quá hạn hay mục chờ duyệt.
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="region" aria-label="Cần chú ý">
      <span className="mr-1 text-xs font-medium uppercase tracking-wide text-fg-subtle">Cần chú ý</span>
      {items.map((i) => (
        <Link
          key={i.key}
          to={i.to}
          className={`inline-flex min-h-9 items-center gap-2 rounded-control border px-3 text-sm transition ${ALERT_TONE[i.tone]}`}
        >
          <i.icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
          <span className="tnum font-semibold">{i.count}</span>
          <span className="text-fg-body">{i.label}</span>
        </Link>
      ))}
    </div>
  );
};

/* Các chặng nội dung đi theo thứ tự làm việc. Lưu trữ / Huỷ không phải một chặng nên gom ra ngoài. */
const STAGES: PostStatus[] = ['IDEA', 'SCRIPTING', 'PRODUCING', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED'];

export const PipelineCard: React.FC<{ pipeline: MediaOverview['pipeline'] }> = ({ pipeline }) => {
  const count = (s: PostStatus) => pipeline.find((p) => p.status === s)?.count ?? 0;
  const total = STAGES.reduce((sum, s) => sum + count(s), 0);
  const archived = count('ARCHIVED');
  const cancelled = count('CANCELLED');

  return (
    <ChartCard
      title="Pipeline nội dung"
      icon={GitBranch}
      actions={<Link to="/media/posts" className="text-xs text-fg-subtle hover:text-fg">Mở bảng Kanban →</Link>}
    >
      {total === 0 ? (
        <p className="text-xs text-fg-faint">Chưa có nội dung nào.</p>
      ) : (
        <>
          <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Tỷ lệ nội dung theo từng chặng">
            {STAGES.filter((s) => count(s) > 0).map((s) => (
              <div key={s} style={{ flexGrow: count(s), backgroundColor: POST_STATUS_COLOR[s] }} title={`${POST_STATUS_LABEL[s]}: ${count(s)}`} />
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {STAGES.map((s) => (
              <Link
                key={s}
                to={`/media/posts?status=${s}`}
                className="group flex flex-col rounded-control border border-line bg-surface px-3 py-2.5 transition hover:border-line-strong hover:bg-surface-alt"
              >
                <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: POST_STATUS_COLOR[s] }} />
                  <span className="truncate">{POST_STATUS_LABEL[s]}</span>
                </span>
                <span className={`tnum mt-1 text-xl font-semibold ${count(s) === 0 ? 'text-fg-faint' : 'text-fg'}`}>{count(s)}</span>
              </Link>
            ))}
          </div>
          {(archived > 0 || cancelled > 0) && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-subtle">
              <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.8} />
              Không nằm trong pipeline:
              {archived > 0 && <span>Lưu trữ {archived}</span>}
              {cancelled > 0 && <span>· Đã huỷ {cancelled}</span>}
            </p>
          )}
        </>
      )}
    </ChartCard>
  );
};

const DAY_MS = 86_400_000;

const fmtMoney = (v: number) => `${v.toLocaleString('vi-VN')} ₫`;

/** Tỷ lệ thời gian đã trôi qua của chiến dịch (0–100), null nếu thiếu ngày. */
const elapsedPct = (start: string | null, end: string | null, now: number): number | null => {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
  return Math.max(0, Math.min(100, Math.round(((now - s) / (e - s)) * 100)));
};

const OPEN_STATUSES = ['PLANNED', 'ACTIVE', 'PAUSED', 'PENDING_REVIEW'];

export const CampaignProgressPanel: React.FC<{ campaigns: MediaOverview['campaigns'] }> = ({ campaigns }) => {
  // Mốc "hôm nay" tính một lần cho cả bảng
  const [now] = React.useState(() => Date.now());
  const todayStart = new Date(now).setHours(0, 0, 0, 0);

  return (
    <ChartCard
      title="Chiến dịch & ngân sách"
      icon={Megaphone}
      flush
      actions={<Link to="/media/campaigns" className="text-xs text-fg-subtle hover:text-fg">Quản lý chiến dịch →</Link>}
    >
      {campaigns.length === 0 ? (
        <p className="px-6 pb-6 text-xs text-fg-faint">Không có chiến dịch nào trong kỳ đang xem.</p>
      ) : (
        <Table style={{ ['--table-edge' as string]: '24px' }}>
          <TableHeader>
            <TableRow>
              <TableHead>Chiến dịch</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead className="min-w-[200px]">Thời gian</TableHead>
              <TableHead className="text-right">Bài</TableHead>
              <TableHead className="min-w-[160px] text-right">Ngân sách</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.map((c) => {
              const pct = elapsedPct(c.start_date, c.end_date, now);
              const late = c.end_date !== null && new Date(c.end_date).getTime() < todayStart && OPEN_STATUSES.includes(c.status);
              const over = c.budget_used_pct !== null && c.budget_used_pct > 100;
              return (
                <TableRow key={c.id}>
                  <TableCell className="max-w-[320px]">
                    <Link to={`/media/campaigns?id=${c.id}`} className="block truncate font-medium text-fg hover:text-brand-text hover:underline">{c.name}</Link>
                  </TableCell>
                  <TableCell><StatusBadge label={CAMPAIGN_STATUS_LABEL[c.status]} color={CAMPAIGN_STATUS_COLOR[c.status]} /></TableCell>
                  <TableCell>
                    {c.start_date || c.end_date ? (
                      <div className="flex flex-col gap-1.5">
                        <span className="tnum whitespace-nowrap text-xs text-fg-body">
                          {c.start_date ? formatDate(c.start_date) : '…'} → {c.end_date ? formatDate(c.end_date) : '…'}
                          {late && <span className="ml-2 font-medium text-danger">Quá hạn {Math.max(1, Math.ceil((todayStart - new Date(c.end_date as string).getTime()) / DAY_MS))} ngày</span>}
                        </span>
                        {pct !== null && (
                          <div className="h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Thời gian đã trôi qua của ${c.name}`}>
                            <div className={`h-full rounded-full ${late ? 'bg-danger' : 'bg-brand-text'}`} style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                    ) : <EmptyCell />}
                  </TableCell>
                  <TableCell className="tnum text-right">{c.posts || <span className="text-fg-faint">—</span>}</TableCell>
                  <TableCell className="text-right">
                    {c.budget ? (
                      <div className="flex flex-col items-end gap-1.5">
                        <span className={`tnum whitespace-nowrap text-xs ${over ? 'font-medium text-danger' : 'text-fg-body'}`}>
                          {fmtMoney(c.spent)} / {fmtMoney(c.budget)}
                        </span>
                        <div className="h-1.5 w-full max-w-[140px] overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={Math.min(100, c.budget_used_pct ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={`Ngân sách đã dùng của ${c.name}`}>
                          <div className={`h-full rounded-full ${over ? 'bg-danger' : (c.budget_used_pct ?? 0) > 80 ? 'bg-warn' : 'bg-brand-text'}`} style={{ width: `${Math.min(100, c.budget_used_pct ?? 0)}%` }} />
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-fg-faint">Chưa đặt ngân sách</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </ChartCard>
  );
};
