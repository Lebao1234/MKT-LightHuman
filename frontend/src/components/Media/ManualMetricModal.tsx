import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Field, inputClass, Modal, SelectInput } from './MediaUi';
import { DatePicker } from '../ui/date-picker';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import { useChannelMetrics, useChannels, useSaveChannelMetric } from '../../hooks/useMedia';
import { PLATFORM_LABEL } from '../../types/media';
import { fmtMetric, manualFieldsFor } from '../../lib/channelMetricsView';
import { parseCount, parseDuration } from '../../lib/weeklyMetricsSheet';

/* ==========================================================================
   NHẬP TAY SỐ LIỆU MỘT KÊNH
   --------------------------------------------------------------------------
   Ô nhập đổi theo nền tảng của kênh (Facebook khác LinkedIn khác YouTube).
   Dán thẳng từ sheet được: "3302 (Giảm 19.2%)", "3.273", "25 phút 1 giây".
   Chỉ gửi những ô đã điền — ô trống giữ nguyên số đã lưu của ngày đó.
   ========================================================================== */

const todayValue = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export const ManualMetricModal: React.FC<{ initialChannelId?: number | null; onClose: () => void }> = ({ initialChannelId, onClose }) => {
  const { data: channels = [] } = useChannels();
  const save = useSaveChannelMetric();
  const [channelId, setChannelId] = useState<number | ''>(initialChannelId ?? '');
  const [date, setDate] = useState(todayValue);
  const [values, setValues] = useState<Record<string, string>>({});

  const effectiveId = channelId || channels[0]?.id || null;
  const channel = channels.find((c) => c.id === effectiveId) ?? null;
  const fields = channel ? manualFieldsFor(channel.platform) : [];
  const { data: history = [] } = useChannelMetrics(effectiveId);
  const last = history.length > 0 ? history[history.length - 1] : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channel) return notify.error('Chưa có kênh nào. Thêm kênh ở trang Kênh truyền thông trước.');

    const payload: Record<string, number> = {};
    for (const f of fields) {
      const raw = values[f.field]?.trim();
      if (!raw) continue;
      const n = f.format === 'duration' ? parseDuration(raw) ?? parseCount(raw) : parseCount(raw);
      if (n === null) return notify.error(`Không đọc được "${raw}" ở ô ${f.label}.`);
      payload[f.field] = n;
    }
    if (Object.keys(payload).length === 0) return notify.error('Điền ít nhất một con số.');

    try {
      await save.mutateAsync({ channel_id: channel.id, date, ...payload });
      notify.success('Đã lưu số liệu kênh.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được số liệu kênh.');
    }
  };

  return (
    <Modal
      title="Nhập tay số liệu kênh"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="manual-metric-form" className={primaryButton} disabled={save.isPending || !channel}>
            {save.isPending ? 'Đang lưu…' : 'Lưu số liệu'}
          </button>
        </>
      }
    >
      <form id="manual-metric-form" onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="Kênh">
            <SelectInput
              value={effectiveId ?? ''}
              onChange={(e) => { setChannelId(e.target.value ? Number(e.target.value) : ''); setValues({}); }}
            >
              {channels.length === 0 && <option value="">Chưa có kênh</option>}
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name} ({PLATFORM_LABEL[c.platform]})</option>)}
            </SelectInput>
          </Field>
          <Field label="Ngày">
            <DatePicker value={date} onChange={(v) => v && setDate(v)} clearable={false} />
          </Field>
        </div>
        {channel?.external_id ? (
          // Máy ghi số THEO NGÀY: nhập thêm tổng tuần vào một ngày sẽ bị cộng trùng khi gom tuần / tháng
          <p className="-mt-1 flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2 text-xs text-fg-body">
            <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
            <span>
              Kênh này <b>máy tự lấy số liệu theo từng ngày</b>. Đừng nhập lại tổng tuần của lượt xem / tương tác / người theo
              dõi — sẽ bị cộng trùng. Chỉ nhập chỉ số máy không lấy được (thời gian xem, tiếp cận…) hoặc sửa một ngày bị sai;
              ngày đã sửa tay máy sẽ không ghi đè nữa.
            </span>
          </p>
        ) : (
          <p className="-mt-1 text-xs text-fg-subtle">
            Nhập số tổng của cả tuần thì chọn ngày cuối tuần (07, 14, 21 hoặc ngày cuối tháng) — trùng ngày với file CSV sẽ
            ghi đè chứ không cộng thêm.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((f) => {
            const prev = last ? (last[f.field] as number | null | undefined) ?? null : null;
            return (
              <Field key={f.field} label={f.label} hint={f.format === 'duration' ? 'VD: 25 phút 1 giây, 1 giờ' : undefined}>
                <input
                  className={`${inputClass} tnum`}
                  value={values[f.field] ?? ''}
                  onChange={(e) => setValues({ ...values, [f.field]: e.target.value })}
                  placeholder={prev !== null ? `Lần trước: ${fmtMetric(prev, f.format)}` : ''}
                />
              </Field>
            );
          })}
        </div>
      </form>
    </Modal>
  );
};
