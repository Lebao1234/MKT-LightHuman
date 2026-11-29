import React, { useMemo, useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { BarTrend } from '../../components/Media/BarTrend';
import { Field, formatNumber, inputClass, SelectInput } from '../../components/Media/MediaUi';
import { pageTitle, primaryButton, toolbarButton } from '../../components/common/ui';
import { notify } from '../../lib/notify';
import {
  useChannelMetrics,
  useChannels,
  useChannelSummary,
  useSaveChannel,
  useSaveChannelMetric,
} from '../../hooks/useMedia';
import { PLATFORM_LABEL, type Platform } from '../../types/media';

/* ==========================================================================
   SỐ LIỆU
   --------------------------------------------------------------------------
   Hỗ trợ nhập tay, dán chuỗi từ sheet ("3302 (Giảm 19.2%)", "1 giờ 12 phút"),
   và xem bảng tổng hợp Tuần / Tháng theo tất cả kênh.
   ========================================================================== */

const todayValue = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * Tự bóc số đầu tiên từ chuỗi sheet:
 *   "3302 (Giảm 19.2%)" -> 3302
 *   "3.273 tăng 3,6K%"  -> 3273
 *   "4,5%"              -> 4.5
 *   "--" / "X" / ""     -> null
 */
const parseSmartNumber = (raw: unknown, allowDecimal = false): number | null => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s || s === '--' || s.toUpperCase() === 'X' || s === '-') return null;

  const match = s.match(/[\d.,]+/);
  if (!match) return null;
  let token = match[0];

  // Dạng nghìn VN: 3.273, 12.850, 2.311
  if (/^\d{1,3}(\.\d{3})+$/.test(token)) {
    token = token.replace(/\./g, '');
  } else if (allowDecimal) {
    token = token.replace(',', '.');
  } else {
    token = token.replace(/[.,]/g, '');
  }

  const n = Number(token);
  if (!Number.isFinite(n)) return null;
  return allowDecimal ? n : Math.round(n);
};

const formatDuration = (seconds: number): string => {
  if (!seconds) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
};

const INITIAL_CHANNEL_FORM = {
  date: todayValue(),
  followers: '',
  views: '',
  reach: '',
  engagement: '',
};

const ChannelMetricPanel: React.FC = () => {
  const { data: channels = [] } = useChannels();
  const save = useSaveChannelMetric();
  const saveChannel = useSaveChannel();
  const [channelId, setChannelId] = useState<number | ''>('');
  const [form, setForm] = useState(INITIAL_CHANNEL_FORM);
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const effectiveId = channelId || channels[0]?.id || null;
  const selectedChannel = channels.find((c) => c.id === effectiveId) ?? null;
  const { data: history = [] } = useChannelMetrics(effectiveId);

  const openEditUrl = () => {
    setUrlDraft(selectedChannel?.url ?? '');
    setEditingUrl(true);
  };

  const saveUrl = async () => {
    if (!selectedChannel) return;
    try {
      await saveChannel.mutateAsync({ id: selectedChannel.id, url: urlDraft.trim() || null });
      notify.success('Đã cập nhật đường dẫn trang.');
      setEditingUrl(false);
    } catch (err) {
      notify.error(err, 'Không lưu được đường dẫn trang.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveId) return notify.error('Chưa có kênh nào để nhập.');

    try {
      await save.mutateAsync({
        channel_id: effectiveId,
        date:       form.date,
        followers:  parseSmartNumber(form.followers),
        views:      parseSmartNumber(form.views),
        reach:      parseSmartNumber(form.reach),
        engagement: parseSmartNumber(form.engagement),
      });
      notify.success('Đã lưu số liệu kênh.');
      setForm({ ...INITIAL_CHANNEL_FORM, date: form.date });
    } catch (err) {
      notify.error(err, 'Không lưu được số liệu kênh.');
    }
  };

  const points = history.map((m) => {
    const [y, mo, d] = m.date.slice(0, 10).split('-');
    return { key: m.date, label: `${d}/${mo}`, title: `${d}/${mo}/${y}`, value: m.followers ?? 0, detail: `${formatNumber(m.followers)} người theo dõi` };
  });

  const smartInput = (label: string, key: keyof typeof INITIAL_CHANNEL_FORM, placeholder = '0 hoặc dán "3302 (Giảm 19%)"') => (
    <Field label={label}>
      <input
        className={`${inputClass} tnum`}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        placeholder={placeholder}
      />
    </Field>
  );

  return (
    <Panel title="Số liệu kênh theo ngày" subtitle="Hỗ trợ dán chuỗi từ sheet (VD: 3302 (Giảm 19.2%)) — tự lấy số đầu tiên.">
      <form onSubmit={submit} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Kênh" className="col-span-2 sm:col-span-2">
          <SelectInput
            value={effectiveId ?? ''}
            onChange={(e) => {
              setChannelId(e.target.value ? Number(e.target.value) : '');
              setEditingUrl(false);
            }}
          >
            {channels.length === 0 && <option value="">Chưa có kênh</option>}
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name} · {PLATFORM_LABEL[c.platform]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Ngày" className="col-span-2 sm:col-span-2"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>

        {selectedChannel && (
          <div className="col-span-2 sm:col-span-4">
            {editingUrl ? (
              <div className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface-alt/60 p-2">
                <input
                  type="url"
                  className={`${inputClass} min-w-0 flex-1`}
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="https://business.facebook.com/latest/insights/overview?asset_id=..."
                  autoFocus
                />
                <button
                  type="button"
                  onClick={saveUrl}
                  disabled={saveChannel.isPending}
                  className={primaryButton}
                >
                  {saveChannel.isPending ? 'Đang lưu…' : 'Lưu link'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingUrl(false)}
                  className={toolbarButton}
                >
                  Huỷ
                </button>
              </div>
            ) : selectedChannel.url ? (
              <div className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface-alt/60 px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 text-fg-subtle">Đường dẫn trang:</span>
                  <a
                    href={selectedChannel.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={selectedChannel.url}
                    className="inline-flex min-w-0 items-center gap-1 font-medium text-brand hover:underline"
                  >
                    <span className="truncate">{selectedChannel.url}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
                <button
                  type="button"
                  onClick={openEditUrl}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-fg-subtle hover:text-fg"
                >
                  <Pencil className="h-3 w-3" />
                  Sửa
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-control border border-dashed border-line px-3 py-1.5 text-xs text-fg-subtle">
                <span>Chưa có đường dẫn trang để mở lấy số liệu.</span>
                <button
                  type="button"
                  onClick={openEditUrl}
                  className="shrink-0 cursor-pointer font-medium text-brand hover:underline"
                >
                  + Thêm đường dẫn
                </button>
              </div>
            )}
          </div>
        )}

        {smartInput('Người theo dõi', 'followers', '0')}
        {smartInput('Lượt xem', 'views')}
        {smartInput('Tiếp cận', 'reach')}
        {smartInput('Tương tác', 'engagement')}

        <div className="col-span-2 flex justify-end sm:col-span-4">
          <button type="submit" className={primaryButton} disabled={save.isPending || !effectiveId}>{save.isPending ? 'Đang lưu…' : 'Lưu số liệu kênh'}</button>
        </div>
      </form>
      {history.length > 0 && (
        <div className="mt-5 border-t border-divider pt-4">
          <p className="mb-2 text-xs font-medium text-fg-subtle">Người theo dõi qua các ngày</p>
          <BarTrend points={points} height={200} />
        </div>
      )}
    </Panel>
  );
};

const ChannelSummaryPanel: React.FC = () => {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const { data: rows = [], isLoading } = useChannelSummary(period);

  const totalsByPeriod = useMemo(() => {
    const map = new Map<string, { period_start: string; views: number; engagement: number; new_followers: number }>();
    for (const r of rows) {
      const cur = map.get(r.period_start) ?? { period_start: r.period_start, views: 0, engagement: 0, new_followers: 0 };
      cur.views += Number(r.views || 0);
      cur.engagement += Number(r.engagement || 0);
      cur.new_followers += Number(r.new_followers || 0);
      map.set(r.period_start, cur);
    }
    return [...map.values()];
  }, [rows]);

  const fmtPeriod = (ymd: string) => {
    const [y, m, d] = ymd.split('-');
    return period === 'month' ? `Tháng ${m}/${y}` : `Tuần từ ${d}/${m}/${y}`;
  };

  return (
    <Panel
      title="Tổng hợp số liệu Social (Mục E & F)"
      subtitle="Cộng dồn lượt xem, tương tác, follower mới theo từng tuần / tháng; follower lấy số cuối kỳ."
      actions={
        <div className="inline-flex rounded-control border border-line bg-surface-alt p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setPeriod('week')}
            className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium ${period === 'week' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
          >
            Theo tuần
          </button>
          <button
            type="button"
            onClick={() => setPeriod('month')}
            className={`cursor-pointer rounded-[6px] px-3 py-1.5 font-medium ${period === 'month' ? 'bg-surface text-fg shadow-xs' : 'text-fg-subtle'}`}
          >
            Theo tháng
          </button>
        </div>
      }
    >
      {isLoading ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Đang tổng hợp dữ liệu…</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-faint">Chưa có số liệu kênh nào được ghi nhận.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">E. Tổng hợp tất cả kênh</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2 pr-3">Kỳ</th>
                    <th className="py-2 px-3 text-right">Tổng lượt xem</th>
                    <th className="py-2 px-3 text-right">Tổng tương tác</th>
                    <th className="py-2 pl-3 text-right">Follower mới</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {totalsByPeriod.map((t) => (
                    <tr key={t.period_start} className="hover:bg-surface-alt/50">
                      <td className="py-2.5 pr-3 font-medium text-fg">{fmtPeriod(t.period_start)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold tnum text-fg">{formatNumber(t.views)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold tnum text-fg">{formatNumber(t.engagement)}</td>
                      <td className="py-2.5 pl-3 text-right tnum text-ok">+{formatNumber(t.new_followers)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-divider pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">F. Chi tiết theo từng kênh</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2 pr-3">Kỳ</th>
                    <th className="py-2 px-3">Kênh</th>
                    <th className="py-2 px-3 text-right">Lượt xem</th>
                    <th className="py-2 px-3 text-right">Tương tác</th>
                    <th className="py-2 px-3 text-right">Follower mới</th>
                    <th className="py-2 px-3 text-right">Follower cuối kỳ</th>
                    <th className="py-2 pl-3 text-right">Thời gian xem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {rows.map((r) => (
                    <tr key={`${r.period_start}-${r.channel_id}`} className="hover:bg-surface-alt/50">
                      <td className="py-2.5 pr-3 text-xs text-fg-subtle">{fmtPeriod(r.period_start)}</td>
                      <td className="py-2.5 px-3 font-medium text-fg">
                        {r.channel_name}{' '}
                        <span className="text-xs font-normal text-fg-faint">· {PLATFORM_LABEL[r.platform as Platform] ?? r.platform}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right tnum">{formatNumber(r.views)}</td>
                      <td className="py-2.5 px-3 text-right tnum">{formatNumber(r.engagement)}</td>
                      <td className="py-2.5 px-3 text-right tnum">{formatNumber(r.new_followers)}</td>
                      <td className="py-2.5 px-3 text-right tnum">{r.followers !== null ? formatNumber(r.followers) : '—'}</td>
                      <td className="py-2.5 pl-3 text-right tnum text-fg-subtle">{formatDuration(Number(r.watch_time_seconds || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
};

const MetricsPage: React.FC = () => {
  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className={pageTitle}>Số liệu</h1>
          <p className="mt-1 text-sm text-fg-subtle">Nhập số liệu kênh theo ngày (Facebook, LinkedIn, YouTube, TikTok).</p>
        </div>

        <ChannelSummaryPanel />

        <ChannelMetricPanel />
      </div>
    </AppLayout>
  );
};

export default MetricsPage;
