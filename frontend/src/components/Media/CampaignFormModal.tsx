import React, { useState } from 'react';
import { Field, inputClass, Modal, SelectInput, textareaClass } from './MediaUi';
import { DatePicker } from '../ui/date-picker';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import { toDateValue } from '../../utils/datetime';
import { useSaveCampaign } from '../../hooks/useMedia';
import { CAMPAIGN_STATUSES, CAMPAIGN_STATUS_LABEL, type Campaign, type CampaignStatus } from '../../types/media';

// "YYYY-MM-DD" của ô ngày -> ISO đầu ngày theo giờ máy người dùng
const fromDateValue = (v: string): string | null => (v ? new Date(`${v}T00:00:00`).toISOString() : null);

// Ô tiền hiển thị có dấu chấm phân cách cho dễ đọc; máy chủ tự bỏ ký tự thừa
const formatMoneyInput = (v: string | number | null | undefined) => {
  const digits = String(v ?? '').replace(/\D/g, '');
  return digits ? Number(digits).toLocaleString('vi-VN') : '';
};

export const CampaignFormModal: React.FC<{ campaign?: Campaign | null; onClose: () => void }> = ({ campaign, onClose }) => {
  const save = useSaveCampaign();
  const [form, setForm] = useState({
    code:          campaign?.code ?? '',
    name:          campaign?.name ?? '',
    category:      campaign?.category ?? '',
    channels_note: campaign?.channels_note ?? '',
    doc_url:       campaign?.doc_url ?? '',
    objective:     campaign?.objective ?? '',
    status:        (campaign?.status ?? 'PLANNED') as CampaignStatus,
    start_date:    toDateValue(campaign?.start_date),
    end_date:      toDateValue(campaign?.end_date),
    budget:        formatMoneyInput(campaign?.budget),
    spent:         formatMoneyInput(campaign?.spent),
  });
  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên chiến dịch.');
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      return notify.error('Ngày kết thúc phải sau ngày bắt đầu.');
    }

    try {
      await save.mutateAsync({
        id:            campaign?.id,
        code:          form.code.trim() || null,
        name:          form.name.trim(),
        category:      form.category.trim() || null,
        channels_note: form.channels_note.trim() || null,
        doc_url:       form.doc_url.trim() || null,
        objective:     form.objective.trim() || null,
        status:        form.status,
        start_date:    fromDateValue(form.start_date),
        end_date:      fromDateValue(form.end_date),
        budget:        form.budget || null,
        spent:         form.spent || null,
      });
      notify.success(campaign ? 'Đã cập nhật chiến dịch.' : 'Đã tạo chiến dịch.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được chiến dịch.');
    }
  };

  return (
    <Modal
      title={campaign ? 'Sửa chiến dịch' : 'Tạo chiến dịch'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="campaign-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="campaign-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Mã kế hoạch" hint="Để trống sẽ tự tạo mã dạng KHT{tháng}-{UUID}.">
          <input className={inputClass} value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="VD: KHT12-001" />
        </Field>
        <Field label="Hạng mục">
          <input className={inputClass} value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="VD: Xây dựng kênh, Livestream" />
        </Field>
        <Field label="Tên chiến dịch" required className="sm:col-span-2">
          <input className={inputClass} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        </Field>
        <Field label="Trạng thái">
          <SelectInput value={form.status} onChange={(e) => set('status', e.target.value)}>
            {CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{CAMPAIGN_STATUS_LABEL[s]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Kênh triển khai (ghi chú)">
          <input className={inputClass} value={form.channels_note} onChange={(e) => set('channels_note', e.target.value)} placeholder="VD: TikTok & Facebook Fanpage" />
        </Field>
        <Field label="Link tài liệu (Docs)" className="sm:col-span-2">
          <input type="url" className={inputClass} value={form.doc_url} onChange={(e) => set('doc_url', e.target.value)} placeholder="https://docs.google.com/..." />
        </Field>
        <Field label="Ngày bắt đầu">
          <DatePicker value={form.start_date} onChange={(v) => set('start_date', v)} placeholder="Chọn ngày bắt đầu" />
        </Field>
        <Field label="Ngày kết thúc">
          <DatePicker value={form.end_date} onChange={(v) => set('end_date', v)} placeholder="Chọn ngày kết thúc" />
        </Field>
        <Field label="Ngân sách dự kiến (₫)">
          <input inputMode="numeric" className={`${inputClass} tnum`} value={form.budget} onChange={(e) => set('budget', formatMoneyInput(e.target.value))} placeholder="0" />
        </Field>
        <Field label="Đã chi (₫)">
          <input inputMode="numeric" className={`${inputClass} tnum`} value={form.spent} onChange={(e) => set('spent', formatMoneyInput(e.target.value))} placeholder="0" />
        </Field>
        <Field label="Mục tiêu" className="sm:col-span-2">
          <textarea rows={4} className={textareaClass} value={form.objective} onChange={(e) => set('objective', e.target.value)} placeholder="VD: Tăng nhận diện thương hiệu tuyển dụng, 500.000 lượt xem trong quý" />
        </Field>
      </form>
    </Modal>
  );
};
