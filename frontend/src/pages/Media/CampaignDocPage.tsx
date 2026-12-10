import React from 'react';
import { useParams } from 'react-router-dom';
import {  Printer } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { toolbarButton } from '../../constants/ui';
import { useCampaign, usePosts } from '../../hooks/useMedia';
import { formatCompactNumber } from '../../utils/formatters';
import { formatDate } from '../../utils/datetime';
import { formatVndCompact } from '../../utils/formatters';
import {
  CAMPAIGN_STATUS_COLOR,
  CAMPAIGN_STATUS_LABEL,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  POST_TYPE_LABEL,
} from '../../types/media';

const CampaignDocPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const campaignId = Number(id) || 0;
  const { data: campaign, isLoading } = useCampaign(campaignId);
  const { data: postsData, isLoading: loadingPosts } = usePosts({
    campaign_id: campaignId,
    limit:       100,
    sort:        'newest',
  });

  const posts = postsData?.data ?? [];
  const budget = Number(campaign?.budget ?? 0);
  const spent = Number(campaign?.spent ?? 0);
  const budgetPct = budget > 0 ? Math.round((spent / budget) * 100) : null;

  return (
    <div className="min-h-dvh bg-canvas px-3 py-5 text-fg sm:px-6 sm:py-8">
      {/* Thanh điều hướng trên cùng (ẩn khi in) */}
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-2 print:hidden">

        <button type="button" onClick={() => window.print()} className={toolbarButton}>
          <Printer className="h-4 w-4" />
          In / PDF
        </button>
      </div>

      {/* Trang tài liệu kiểu Google Docs */}
      <article className="mx-auto max-w-3xl rounded-card border border-line bg-surface p-6 shadow-sm sm:p-10 print:border-0 print:p-0 print:shadow-none">
        {isLoading ? (
          <p className="py-10 text-center text-sm text-fg-subtle">Đang tải thông tin chiến dịch…</p>
        ) : !campaign ? (
          <p className="py-10 text-center text-sm text-fg-faint">Không tìm thấy chiến dịch.</p>
        ) : (
          <>
            <header className="border-b border-divider pb-6">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge label={CAMPAIGN_STATUS_LABEL[campaign.status]} color={CAMPAIGN_STATUS_COLOR[campaign.status]} />
                {campaign.code && (
                  <span className="rounded-chip bg-raised px-2 py-0.5 text-xs font-medium text-fg-muted">
                    {campaign.code}
                  </span>
                )}
              </div>

              <h1 className="mt-2.5 text-2xl font-bold text-fg">{campaign.name}</h1>

              <p className="mt-1.5 text-sm text-fg-subtle">
                {campaign.start_date ? formatDate(campaign.start_date) : 'Chưa đặt ngày'} →{' '}
                {campaign.end_date ? formatDate(campaign.end_date) : '…'}
                {campaign.owner && ` · Phụ trách: ${campaign.owner.name}`}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
                  <p className="text-[11px] text-fg-subtle">Số bài đăng</p>
                  <p className="mt-0.5 text-lg font-semibold tnum text-fg">{campaign._count?.posts ?? posts.length}</p>
                </div>
                <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
                  <p className="text-[11px] text-fg-subtle">Tổng lượt xem</p>
                  <p className="mt-0.5 text-lg font-semibold tnum text-fg">{formatCompactNumber(campaign.total_views ?? 0)}</p>
                </div>
                <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
                  <p className="text-[11px] text-fg-subtle">Đã chi</p>
                  <p className="mt-0.5 text-lg font-semibold tnum text-fg">{formatVndCompact(spent)}</p>
                </div>
                <div className="rounded-control bg-surface-alt px-3.5 py-2.5">
                  <p className="text-[11px] text-fg-subtle">Chi phí / 1.000 view</p>
                  <p className="mt-0.5 text-lg font-semibold tnum text-fg">
                    {campaign.cost_per_1k_views != null ? formatVndCompact(campaign.cost_per_1k_views) : '—'}
                  </p>
                </div>
              </div>
            </header>

            <section className="mt-7">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-subtle">
                1. Mục tiêu & Ngân sách
              </h2>
              <div className="mt-3 flex flex-col gap-3 text-sm">
                <div className="rounded-control bg-surface-alt/60 p-3.5">
                  <p className="text-xs font-medium text-fg-subtle">Mục tiêu chiến dịch</p>
                  <p className="mt-1 whitespace-pre-wrap text-fg-body">
                    {campaign.objective || 'Chưa ghi mục tiêu.'}
                  </p>
                </div>
                <div className="rounded-control bg-surface-alt/60 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-fg-subtle">Tiến độ ngân sách</span>
                    <span className="tnum font-semibold text-fg">
                      {budget > 0
                        ? `${formatVndCompact(spent)} / ${formatVndCompact(budget)} (${budgetPct}%)`
                        : spent > 0
                          ? `Đã chi ${formatVndCompact(spent)}`
                          : 'Chưa đặt ngân sách'}
                    </span>
                  </div>
                  {budget > 0 && (
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-raised">
                      <div
                        className={`h-full rounded-full ${budgetPct! > 100 ? 'bg-danger' : 'bg-brand'}`}
                        style={{ width: `${Math.min(100, budgetPct ?? 0)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="mt-8 border-t border-divider pt-6">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-subtle">
                2. Bài đăng trong chiến dịch ({posts.length})
              </h2>
              {loadingPosts ? (
                <p className="py-4 text-sm text-fg-faint">Đang tải danh sách bài đăng…</p>
              ) : posts.length === 0 ? (
                <p className="py-4 text-sm text-fg-faint">Chưa có bài đăng nào trong chiến dịch này.</p>
              ) : (
                <ul className="mt-3 divide-y divide-divider">
                  {posts.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-fg">{p.title}</p>
                        <p className="text-xs text-fg-subtle">
                          {POST_TYPE_LABEL[p.type]}
                          {p.channel && ` · ${p.channel.name}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <StatusBadge label={POST_STATUS_LABEL[p.status]} color={POST_STATUS_COLOR[p.status]} />
                        <span className="w-16 text-right text-sm tnum text-fg-body">
                          {p.latest_metric?.views != null ? formatCompactNumber(p.latest_metric.views) : '—'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </article>
    </div>
  );
};

export default CampaignDocPage;

