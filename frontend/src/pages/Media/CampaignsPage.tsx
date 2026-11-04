import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { CampaignFormModal } from '../../components/Media/CampaignFormModal';
import { NoteTimeline } from '../../components/Media/NoteTimeline';
import { PostFormModal } from '../../components/Media/PostFormModal';
import { EmptyState, formatCompactNumber } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { iconButton, pageTitle, primaryButton, toolbarButton, toolbarSearch, toolbarSelect } from '../../components/common/ui';
import { EmptyCell, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { confirmDialog, notify } from '../../lib/notify';
import { useCampaign, useCampaigns, useDeleteCampaign, usePosts } from '../../hooks/useMedia';
import { formatDate } from '../../utils/datetime';
import { formatVndCompact } from '../../utils/formatters';
import {
  CAMPAIGN_STATUSES,
  CAMPAIGN_STATUS_COLOR,
  CAMPAIGN_STATUS_LABEL,
  POST_STATUS_COLOR,
  POST_STATUS_LABEL,
  POST_TYPE_LABEL,
  type Campaign,
  type CampaignStatus,
} from '../../types/media';

const BudgetBar: React.FC<{ campaign: Campaign }> = ({ campaign }) => {
  const budget = Number(campaign.budget ?? 0);
  const spent = Number(campaign.spent ?? 0);
  if (!budget) return <span className="tnum text-xs text-fg-subtle">{spent ? `Đã chi ${formatVndCompact(spent)}` : '—'}</span>;
  const pct = Math.round((spent / budget) * 100);
  return (
    <div className="flex min-w-[140px] flex-col gap-1">
      <span className="tnum text-xs text-fg-body">{formatVndCompact(spent)} / {formatVndCompact(budget)} <span className="text-fg-faint">({pct}%)</span></span>
      <span className="relative block h-1.5 overflow-hidden rounded-full bg-raised">
        <span className={`absolute inset-y-0 left-0 rounded-full ${pct > 100 ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
    </div>
  );
};

// ─── Chi tiết một chiến dịch ─────────────────────────────────────────────────

const CampaignDetail: React.FC<{ id: number; onBack: () => void }> = ({ id, onBack }) => {
  const { data: campaign, isLoading } = useCampaign(id);
  const { data: posts } = usePosts({ campaign_id: id, limit: 100, sort: 'newest' });
  const remove = useDeleteCampaign();
  const [editing, setEditing] = useState(false);
  const [addingPost, setAddingPost] = useState(false);

  if (isLoading) return <div className="skeleton h-40 w-full" />;
  if (!campaign) return <EmptyState title="Không tìm thấy chiến dịch" action={<button className={toolbarButton} onClick={onBack}>Quay lại</button>} />;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-3">
        <button type="button" onClick={onBack} className={iconButton} aria-label="Quay lại danh sách"><ArrowLeft className="h-4 w-4" /></button>
        <div className="min-w-0 flex-1">
          <StatusBadge label={CAMPAIGN_STATUS_LABEL[campaign.status]} color={CAMPAIGN_STATUS_COLOR[campaign.status]} />
          <h1 className="mt-1.5 text-title font-semibold text-fg">{campaign.name}</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            {campaign.start_date ? formatDate(campaign.start_date) : 'Chưa đặt ngày'} → {campaign.end_date ? formatDate(campaign.end_date) : '…'}
            {campaign.owner && ` · phụ trách: ${campaign.owner.name}`}
          </p>
        </div>
        {campaign.can_edit && (
          <div className="flex gap-2">
            <button type="button" className={toolbarButton} onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" /> Sửa</button>
            <button
              type="button"
              className={`${toolbarButton} hover:text-danger`}
              onClick={async () => {
                if (!(await confirmDialog({ title: 'Xoá chiến dịch?', message: 'Các bài đăng vẫn được giữ lại, chỉ bỏ liên kết với chiến dịch.', danger: true, confirmLabel: 'Xoá' }))) return;
                try {
                  await remove.mutateAsync(campaign.id);
                  notify.success('Đã xoá chiến dịch.');
                  onBack();
                } catch (err) {
                  notify.error(err, 'Không xoá được chiến dịch.');
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Xoá
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ['Số bài', String(campaign._count?.posts ?? 0)],
          ['Tổng lượt xem', formatCompactNumber(campaign.total_views ?? 0)],
          ['Đã chi', formatVndCompact(Number(campaign.spent ?? 0))],
          ['Chi phí / 1.000 view', campaign.cost_per_1k_views != null ? formatVndCompact(campaign.cost_per_1k_views) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-card border border-line bg-surface p-4 transition hover:border-line-strong hover:shadow-card">
            <span className="text-xs text-fg-subtle">{label}</span>
            <div className="tnum mt-1 text-xl font-semibold text-fg">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          {campaign.objective && (
            <Panel title="Mục tiêu"><p className="whitespace-pre-wrap text-sm text-fg-body">{campaign.objective}</p></Panel>
          )}
          <Panel title="Ngân sách"><BudgetBar campaign={campaign} /></Panel>
          <Panel
            title="Bài đăng trong chiến dịch"
            actions={<button type="button" className={toolbarButton} onClick={() => setAddingPost(true)}><Plus className="h-3.5 w-3.5" /> Thêm bài</button>}
            bodyClassName=""
          >
            {(posts?.data ?? []).length === 0 ? (
              <p className="p-4 text-xs text-fg-faint">Chưa có bài nào.</p>
            ) : (
              <ul className="divide-y divide-divider">
                {posts!.data.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link to={`/media/posts/${p.id}`} className="block truncate text-sm font-medium text-fg hover:text-brand-text">{p.title}</Link>
                      <span className="text-xs text-fg-subtle">{POST_TYPE_LABEL[p.type]}{p.channel && ` · ${p.channel.name}`}</span>
                    </div>
                    <StatusBadge label={POST_STATUS_LABEL[p.status]} color={POST_STATUS_COLOR[p.status]} />
                    <span className="tnum w-16 text-right text-sm text-fg-body">{p.latest_metric?.views != null ? formatCompactNumber(p.latest_metric.views) : '—'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <NoteTimeline target={{ campaign_id: campaign.id }} />
      </div>

      {editing && <CampaignFormModal campaign={campaign} onClose={() => setEditing(false)} />}
      {addingPost && <PostFormModal defaults={{ campaign_id: campaign.id }} onClose={() => setAddingPost(false)} />}
    </div>
  );
};

// ─── Danh sách ───────────────────────────────────────────────────────────────

const CampaignsPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get('id')) || null;
  const [status, setStatus] = useState<CampaignStatus | ''>('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const { data, isLoading } = useCampaigns({ status, search: search.trim() || undefined, limit: 100 });
  const campaigns = data?.data ?? [];

  const open = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('id', String(id));
    else next.delete('id');
    setParams(next);
  };

  return (
    <AppLayout>
      {selectedId ? (
        <CampaignDetail id={selectedId} onBack={() => open(null)} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className={pageTitle}>Chiến dịch</h1>
              <p className="mt-1 text-sm text-fg-subtle">Gom bài đăng theo mục tiêu, theo dõi ngân sách và chi phí trên lượt xem.</p>
            </div>
            <button type="button" className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> Tạo chiến dịch</button>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
              <input className={toolbarSearch} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm chiến dịch…" aria-label="Tìm chiến dịch" />
            </div>
            <select className={toolbarSelect} value={status} onChange={(e) => setStatus(e.target.value as CampaignStatus | '')} aria-label="Trạng thái">
              <option value="">Mọi trạng thái</option>
              {CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{CAMPAIGN_STATUS_LABEL[s]}</option>)}
            </select>
          </div>

          {isLoading ? (
            <div className="skeleton h-40 w-full" />
          ) : campaigns.length === 0 ? (
            <EmptyState title="Chưa có chiến dịch nào" description="Tạo chiến dịch để gom bài đăng theo một mục tiêu chung." action={<button className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> Tạo chiến dịch</button>} />
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Chiến dịch</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Thời gian</TableHead>
                    <TableHead className="text-right">Bài</TableHead>
                    <TableHead className="text-right">Lượt xem</TableHead>
                    <TableHead>Ngân sách</TableHead>
                    <TableHead className="text-right">₫ / 1.000 view</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns.map((c) => (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => open(c.id)}>
                      <TableCell>
                        <span className="font-medium text-fg">{c.name}</span>
                        {c.owner && <div className="text-xs text-fg-subtle">{c.owner.name}</div>}
                      </TableCell>
                      <TableCell><StatusBadge label={CAMPAIGN_STATUS_LABEL[c.status]} color={CAMPAIGN_STATUS_COLOR[c.status]} /></TableCell>
                      <TableCell className="tnum whitespace-nowrap text-xs">
                        {c.start_date ? formatDate(c.start_date) : <EmptyCell />} → {c.end_date ? formatDate(c.end_date) : '…'}
                      </TableCell>
                      <TableCell className="tnum text-right">{c._count?.posts ?? 0}</TableCell>
                      <TableCell className="tnum text-right">{formatCompactNumber(c.total_views ?? 0)}</TableCell>
                      <TableCell><BudgetBar campaign={c} /></TableCell>
                      <TableCell className="tnum text-right">{c.cost_per_1k_views != null ? formatVndCompact(c.cost_per_1k_views) : <EmptyCell />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </div>
      )}

      {creating && <CampaignFormModal onClose={() => setCreating(false)} />}
    </AppLayout>
  );
};

export default CampaignsPage;
