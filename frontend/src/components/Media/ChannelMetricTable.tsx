import React, { useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { ExternalLink, Pencil, Plus } from 'lucide-react';
import { inputClass } from './MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import { cn } from '../../lib/cn';
import { useSaveChannel } from '../../hooks/useMedia';
import { PLATFORM_LABEL, type Channel } from '../../types/media';
import { fmtMetric, percentChange, weekRangeLabel, WEEKS, type MetricLine, type MonthRef } from '../../lib/channelMetricsView';

/* ==========================================================================
   BẢNG SỐ LIỆU MỘT KÊNH TRONG THÁNG
   --------------------------------------------------------------------------
   Giống một khối A–D của sheet: chỉ số riêng của nền tảng theo hàng, Tuần 1–4
   theo cột, rồi Tổng tháng và So với tháng trước.
   ========================================================================== */

export const ChangeCell: React.FC<{ now: number | null; before: number | null }> = ({ now, before }) => {
  const pct = percentChange(now, before);
  if (pct === null) return <span className="text-fg-faint">—</span>;
  const tone = pct > 0 ? 'text-ok' : pct < 0 ? 'text-danger' : 'text-fg-faint';
  return (
    <span className={cn('font-medium', tone)}>
      {pct > 0 ? '↑' : pct < 0 ? '↓' : '·'} {Math.abs(pct).toLocaleString('vi-VN')}%
    </span>
  );
};

/** Link trang thống kê của kênh, sửa tại chỗ. */
const StatsLink: React.FC<{ channel: Channel }> = ({ channel }) => {
  const saveChannel = useSaveChannel();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const save = async () => {
    try {
      await saveChannel.mutateAsync({ id: channel.id, url: draft.trim() || null });
      notify.success('Đã lưu đường dẫn trang.');
      setEditing(false);
    } catch (err) {
      notify.error(err, 'Không lưu được đường dẫn trang.');
    }
  };

  if (editing) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2">
        <input
          type="url"
          className={cn(inputClass, 'h-8 min-w-0 flex-1')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="https://business.facebook.com/latest/insights/..."
          aria-label={`Đường dẫn trang thống kê của ${channel.name}`}
          autoFocus
        />
        <button type="button" onClick={save} disabled={saveChannel.isPending} className={primaryButton}>
          {saveChannel.isPending ? 'Đang lưu…' : 'Lưu'}
        </button>
        <button type="button" onClick={() => setEditing(false)} className={toolbarButton}>Huỷ</button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {channel.url ? (
        <a href={channel.url} target="_blank" rel="noopener noreferrer" title={channel.url}
          className="inline-flex items-center gap-1 font-medium text-brand-text hover:underline">
          Mở trang thống kê <ExternalLink className="h-3.5 w-3.5" />
        </a>
      ) : (
        <span className="text-fg-faint">Chưa có đường dẫn trang thống kê</span>
      )}
      <button type="button" onClick={() => { setDraft(channel.url ?? ''); setEditing(true); }}
        className="inline-flex cursor-pointer items-center gap-1 text-fg-subtle hover:text-fg">
        <Pencil className="h-3 w-3" /> {channel.url ? 'Sửa' : 'Thêm'}
      </button>
    </div>
  );
};

interface Props {
  channel: Channel;
  lines: MetricLine[];
  month: MonthRef;
  /** Tháng đang xem chưa kết thúc: tổng tháng còn thiếu tuần, so với tháng trước chỉ để tham khảo */
  partial: boolean;
  onManualEntry: (channelId: number) => void;
}

export const ChannelMetricTable: React.FC<Props> = ({ channel, lines, month, partial, onManualEntry }) => {
  const readOnly = useReadOnly();
  const prevLabel = `T${month.month === 1 ? 12 : month.month - 1}`;
  const hasCurrent = lines.some((l) => l.total !== null);

  return (
    <section className="flex flex-col rounded-card border border-line bg-surface shadow-card">
      <header className="flex flex-col gap-2 border-b border-divider px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-md font-semibold tracking-[-0.01em] text-fg">
            {channel.name}
            <span className="text-xs font-medium text-fg-faint">{PLATFORM_LABEL[channel.platform]}</span>
          </h2>
          <StatsLink channel={channel} />
        </div>
        {!readOnly && (
          <button type="button" className={cn(toolbarButton, 'self-start sm:self-auto')} onClick={() => onManualEntry(channel.id)}>
            <Plus className="h-3.5 w-3.5" /> Nhập tay
          </button>
        )}
      </header>

      {!hasCurrent && (
        <p className="border-b border-divider px-4 py-2.5 text-xs text-fg-subtle">
          Tháng này chưa có số — bảng dưới chỉ hiện tổng tháng trước để đối chiếu.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-divider text-xs text-fg-subtle">
              <th className="sticky left-0 bg-surface py-2 pl-4 pr-3 text-left font-medium">Chỉ số</th>
              {WEEKS.map((w) => (
                <th key={w} className="px-3 py-2 text-right font-medium">
                  Tuần {w}
                  <span className="block text-2xs font-normal text-fg-faint">{weekRangeLabel(month, w)}</span>
                </th>
              ))}
              <th className="bg-surface-alt px-3 py-2 text-right font-semibold text-fg-body">Tổng T{month.month}</th>
              <th className="px-3 py-2 text-right font-medium">{prevLabel}</th>
              <th className="py-2 pl-3 pr-4 text-right font-medium">So với {prevLabel}{partial && '*'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {lines.map((line, i) => {
              const { def } = line;
              return (
                <tr key={`${def.label}-${i}`} className={def.sub ? 'text-fg-subtle' : 'text-fg'}>
                  <td className={cn('sticky left-0 bg-surface py-2 pr-3', def.sub ? 'pl-8 text-xs' : 'pl-4 font-medium')}>
                    {def.label}
                    {def.agg === 'last' && <span className="ml-1 text-2xs font-normal text-fg-faint">(cuối kỳ)</span>}
                  </td>
                  {line.weeks.map((v, w) => (
                    <td key={w} className={cn('tnum px-3 py-2 text-right', def.sub && 'text-xs', v === null && 'text-fg-faint')}>
                      {fmtMetric(v, def.format)}
                    </td>
                  ))}
                  <td className={cn('tnum bg-surface-alt px-3 py-2 text-right', def.sub ? 'text-xs' : 'font-semibold')}>
                    {fmtMetric(line.total, def.format)}
                  </td>
                  <td className={cn('tnum px-3 py-2 text-right text-fg-subtle', def.sub && 'text-xs')}>
                    {fmtMetric(line.prevTotal, def.format)}
                  </td>
                  <td className={cn('tnum py-2 pl-3 pr-4 text-right', def.sub ? 'text-2xs' : 'text-xs')}>
                    <ChangeCell now={line.total} before={line.prevTotal} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {partial && hasCurrent && (
        <p className="border-t border-divider px-4 py-2 text-2xs text-fg-faint">
          * T{month.month} chưa hết tháng nên tổng còn thiếu tuần — so với {prevLabel} chỉ để tham khảo.
        </p>
      )}
    </section>
  );
};
