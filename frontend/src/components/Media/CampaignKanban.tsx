import React, { useState } from 'react';
import { CalendarDays, Eye, FileText } from 'lucide-react';
import { Avatar, formatCompactNumber } from './MediaUi';
import { notify } from '../../lib/notify';
import { cn } from '../../lib/cn';
import { useSaveCampaign } from '../../hooks/useMedia';
import { formatVndCompact } from '../../utils/formatters';
import {
  CAMPAIGN_STATUSES,
  CAMPAIGN_STATUS_COLOR,
  CAMPAIGN_STATUS_LABEL,
  type Campaign,
  type CampaignStatus,
} from '../../types/media';

/* ==========================================================================
   KANBAN CHIẾN DỊCH THEO TRẠNG THÁI
   --------------------------------------------------------------------------
   Cùng cách làm với Kanban bài đăng: kéo thẻ sang cột khác để đổi trạng thái
   (HTML5 drag & drop). Chỉ người phụ trách và quản lý kéo được thẻ — đúng
   quyền sửa chiến dịch ở backend. Bấm thẻ để mở chi tiết.
   ========================================================================== */

const OPEN: CampaignStatus[] = ['PLANNED', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED'];

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) : null;

/** Đã qua ngày kết thúc mà vẫn chưa xong / chưa huỷ */
const isOverdue = (c: Campaign) => {
  if (!c.end_date || !OPEN.includes(c.status)) return false;
  const end = new Date(c.end_date);
  end.setHours(23, 59, 59, 999);
  return end.getTime() < Date.now();
};

const CampaignCard: React.FC<{ campaign: Campaign; onOpen: (id: number) => void; onDragStart: (id: number) => void }> = ({
  campaign: c,
  onOpen,
  onDragStart,
}) => {
  const draggable = c.can_edit !== false;
  const budget = Number(c.budget ?? 0);
  const spent = Number(c.spent ?? 0);
  const pct = budget ? Math.round((spent / budget) * 100) : null;
  const overdue = isOverdue(c);
  const start = shortDate(c.start_date);
  const end = shortDate(c.end_date);

  return (
    <div
      role="button"
      tabIndex={0}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(c.id));
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(c.id);
      }}
      onClick={() => onOpen(c.id)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(c.id))}
      className={cn(
        'block rounded-control border border-line bg-surface p-3 text-left text-xs shadow-card transition hover:border-line-strong',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      )}
    >
      {(c.code || c.category) && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-2xs text-fg-subtle">
          {c.code && <span className="tnum font-medium">{c.code}</span>}
          {c.category && <span>{c.code && '· '}{c.category}</span>}
        </div>
      )}
      <p className="line-clamp-3 text-sm font-medium leading-snug text-fg">{c.name}</p>

      {(start || end) && (
        <p className={cn('tnum mt-2 inline-flex items-center gap-1 text-2xs', overdue ? 'font-medium text-danger' : 'text-fg-subtle')}>
          <CalendarDays className="h-3 w-3" />
          {start ?? '…'} → {end ?? '…'}
          {overdue && ' · quá hạn'}
        </p>
      )}

      {pct !== null && (
        <div className="mt-2 flex flex-col gap-1">
          <span className="tnum text-2xs text-fg-subtle">
            {formatVndCompact(spent)} / {formatVndCompact(budget)} <span className="text-fg-faint">({pct}%)</span>
          </span>
          <span className="relative block h-1 overflow-hidden rounded-full bg-raised">
            <span className={cn('absolute inset-y-0 left-0 rounded-full', pct > 100 ? 'bg-danger' : 'bg-brand')} style={{ width: `${Math.min(100, pct)}%` }} />
          </span>
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2 text-2xs text-fg-faint">
        {c.owner ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <Avatar name={c.owner.name} src={c.owner.avatar_url} size={20} />
            <span className="truncate text-fg-subtle">{c.owner.name}</span>
          </span>
        ) : (
          <span>Chưa có người phụ trách</span>
        )}
        <span className="flex shrink-0 items-center gap-2">
          <span className="tnum inline-flex items-center gap-0.5" title="Số bài"><FileText className="h-3 w-3" />{c._count?.posts ?? 0}</span>
          <span className="tnum inline-flex items-center gap-0.5" title="Lượt xem"><Eye className="h-3 w-3" />{formatCompactNumber(c.total_views ?? 0)}</span>
        </span>
      </div>
    </div>
  );
};

export const CampaignKanban: React.FC<{ campaigns: Campaign[]; onOpen: (id: number) => void }> = ({ campaigns, onOpen }) => {
  const save = useSaveCampaign();
  const [dragId, setDragId] = useState<number | null>(null);
  const [overStatus, setOverStatus] = useState<CampaignStatus | null>(null);

  const drop = async (status: CampaignStatus) => {
    const campaign = campaigns.find((c) => c.id === dragId);
    setDragId(null);
    setOverStatus(null);
    if (!campaign || campaign.status === status) return;
    try {
      await save.mutateAsync({ id: campaign.id, status });
      notify.success(`Đã chuyển “${campaign.name}” sang ${CAMPAIGN_STATUS_LABEL[status]}.`);
    } catch (err) {
      notify.error(err, 'Không đổi được trạng thái chiến dịch.');
    }
  };

  return (
    <div className="custom-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
      {CAMPAIGN_STATUSES.map((status) => {
        const items = campaigns.filter((c) => c.status === status);
        return (
          <section
            key={status}
            aria-label={`${CAMPAIGN_STATUS_LABEL[status]} (${items.length})`}
            onDragOver={(e) => {
              if (dragId === null) return;
              e.preventDefault();
              setOverStatus(status);
            }}
            onDragLeave={() => setOverStatus((s) => (s === status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              drop(status);
            }}
            className={cn(
              'flex min-w-[240px] flex-1 shrink-0 flex-col rounded-card border bg-surface-alt transition',
              overStatus === status ? 'border-brand' : 'border-line'
            )}
          >
            <header className="flex items-center gap-2 px-3 py-2.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CAMPAIGN_STATUS_COLOR[status] }} />
              <span className="text-xs font-semibold text-fg">{CAMPAIGN_STATUS_LABEL[status]}</span>
              <span className="tnum ml-auto text-xs text-fg-faint">{items.length}</span>
            </header>
            <div className="flex min-h-[120px] flex-col gap-2 px-2 pb-2">
              {items.map((c) => <CampaignCard key={c.id} campaign={c} onOpen={onOpen} onDragStart={setDragId} />)}
              {items.length === 0 && (
                <p className="rounded-control border border-dashed border-line px-3 py-4 text-center text-2xs text-fg-faint">
                  {dragId !== null ? 'Thả vào đây' : 'Trống'}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};
