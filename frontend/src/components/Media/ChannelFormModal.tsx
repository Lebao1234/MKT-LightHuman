import React, { useState } from 'react';
import { Field, inputClass, Modal, SelectInput } from './MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { Toggle } from '../common/Toggle';
import { notify } from '../../lib/notify';
import { useSaveChannel } from '../../hooks/useMedia';
import { PLATFORMS, PLATFORM_LABEL, type Channel, type Platform } from '../../types/media';

export const ChannelFormModal: React.FC<{ channel?: Channel | null; onClose: () => void }> = ({ channel, onClose }) => {
  const save = useSaveChannel();
  const [form, setForm] = useState({
    name:     channel?.name ?? '',
    platform: (channel?.platform ?? 'FACEBOOK') as Platform,
    url:      channel?.url ?? '',
    handle:   channel?.handle ?? '',
  });
  const [active, setActive] = useState(channel?.is_active ?? true);
  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));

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
        <div className="flex items-end pb-1.5">
          <Toggle checked={active} onChange={setActive} label="Kênh đang hoạt động" variant="plain" />
        </div>
      </form>
    </Modal>
  );
};
