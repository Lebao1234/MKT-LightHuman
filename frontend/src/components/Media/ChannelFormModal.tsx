import React, { useState } from 'react';
import { Field, inputClass, Modal, SelectInput } from './MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { Toggle } from '../common/Toggle';
import { notify } from '../../lib/notify';
import { useSaveChannel } from '../../hooks/useMedia';
import { useSocialSyncStatus } from '../../hooks/useSocialSync';
import { PLATFORMS, PLATFORM_LABEL, type Channel, type Platform } from '../../types/media';

// Chỉ Facebook / YouTube tự lấy số liệu được (khớp checkExternalId ở backend)
const SYNCABLE: Platform[] = ['FACEBOOK', 'YOUTUBE'];

export const ChannelFormModal: React.FC<{ channel?: Channel | null; onClose: () => void }> = ({ channel, onClose }) => {
  const save = useSaveChannel();
  const [form, setForm] = useState({
    name:     channel?.name ?? '',
    platform: (channel?.platform ?? 'FACEBOOK') as Platform,
    url:      channel?.url ?? '',
    handle:   channel?.handle ?? '',
    external: channel?.external_id ?? '',
  });
  const [active, setActive] = useState(channel?.is_active ?? true);
  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const syncable = SYNCABLE.includes(form.platform);
  const { data: sync } = useSocialSyncStatus(syncable);
  // Fanpage máy chủ đã có token: chọn từ danh sách thay vì gõ ID
  const pages = sync?.facebook_pages ?? [];
  const pickPage = form.platform === 'FACEBOOK' && pages.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên kênh.');
    try {
      await save.mutateAsync({
        id:        channel?.id,
        name:      form.name.trim(),
        platform:  form.platform,
        url:       form.url.trim() || null,
        handle:    form.handle.trim() || null,
        external_id: syncable ? form.external.trim() || null : null,
        is_active: active,
      });
      notify.success(channel ? 'Đã cập nhật kênh.' : 'Đã thêm kênh.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được kênh.');
    }
  };

  return (
    <Modal
      title={channel ? 'Sửa kênh' : 'Thêm kênh truyền thông'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="channel-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="channel-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Tên kênh" required>
          <input className={inputClass} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="VD: LightHuman Fanpage" autoFocus />
        </Field>
        <Field label="Nền tảng">
          <SelectInput value={form.platform} onChange={(e) => set('platform', e.target.value)}>
            {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Link kênh" className="sm:col-span-2">
          <input type="url" className={inputClass} value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Tên hiển thị / handle">
          <input className={inputClass} value={form.handle} onChange={(e) => set('handle', e.target.value)} placeholder="@lighthuman" />
        </Field>
        {syncable && (
          <Field
            label="Tự lấy số liệu — ID trên nền tảng"
            className="sm:col-span-2"
            hint={form.platform === 'FACEBOOK'
              ? 'Mỗi sáng 7h máy tự lấy lượt xem, tương tác, người theo dõi của Fanpage này. Để trống = nhập tay như cũ.'
              : 'Mã kênh dạng UC… (YouTube Studio → Cài đặt → Kênh → Cài đặt nâng cao). Để trống = nhập tay như cũ.'}
          >
            {pickPage ? (
              <SelectInput value={form.external} onChange={(e) => set('external', e.target.value)}>
                <option value="">Không tự lấy (nhập tay)</option>
                {pages.map((p) => (
                  <option key={p.page_id} value={p.page_id} disabled={Boolean(p.channel && p.channel.id !== channel?.id)}>
                    {p.name ?? 'Fanpage'} · {p.page_id}{p.channel && p.channel.id !== channel?.id ? ` (đã gắn: ${p.channel.name})` : ''}
                  </option>
                ))}
                {form.external && !pages.some((p) => p.page_id === form.external) && (
                  <option value={form.external}>{form.external} (máy chủ chưa có token)</option>
                )}
              </SelectInput>
            ) : (
              <input
                className={`${inputClass} tnum`}
                value={form.external}
                onChange={(e) => set('external', e.target.value.trim())}
                placeholder={form.platform === 'FACEBOOK' ? 'VD: 100460245271578' : 'VD: UCNnvKyLnHwSlPQCpOjgyH5w'}
                spellCheck={false}
                autoComplete="off"
              />
            )}
          </Field>
        )}
        <div className="flex items-end pb-1.5">
          <Toggle checked={active} onChange={setActive} label="Kênh đang hoạt động" variant="plain" />
        </div>
      </form>
    </Modal>
  );
};
