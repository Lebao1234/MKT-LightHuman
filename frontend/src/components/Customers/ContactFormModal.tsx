import React, { useState } from 'react';
import { Field, inputClass, Modal, textareaClass } from '../Media/MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { useSaveContact } from '../../hooks/useCustomers';
import { notify } from '../../lib/notify';
import type { CustomerContact } from '../../types/customer';

export const ContactFormModal: React.FC<{ customerId: number; contact?: CustomerContact | null; onClose: () => void }> = ({
  customerId,
  contact,
  onClose,
}) => {
  const save = useSaveContact(customerId);
  const [form, setForm] = useState({
    name:       contact?.name ?? '',
    position:   contact?.position ?? '',
    phone:      contact?.phone ?? '',
    email:      contact?.email ?? '',
    note:       contact?.note ?? '',
    is_primary: contact?.is_primary ?? false,
  });
  const set = (k: 'name' | 'position' | 'phone' | 'email' | 'note', v: string) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên người liên hệ.');
    try {
      await save.mutateAsync({
        id:         contact?.id,
        name:       form.name.trim(),
        position:   form.position.trim() || null,
        phone:      form.phone.trim() || null,
        email:      form.email.trim() || null,
        note:       form.note.trim() || null,
        is_primary: form.is_primary,
      });
      notify.success(contact ? 'Đã cập nhật người liên hệ.' : 'Đã thêm người liên hệ.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được người liên hệ.');
    }
  };

  return (
    <Modal
      title={contact ? 'Sửa người liên hệ' : 'Thêm người liên hệ'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="contact-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="contact-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Họ tên" required>
          <input className={inputClass} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        </Field>
        <Field label="Chức vụ">
          <input className={inputClass} value={form.position} onChange={(e) => set('position', e.target.value)} />
        </Field>
        <Field label="Số điện thoại">
          <input type="tel" className={`${inputClass} tnum`} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Email">
          <input type="email" className={inputClass} value={form.email} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-2">
          <textarea rows={2} className={textareaClass} value={form.note} onChange={(e) => set('note', e.target.value)} />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-fg-body sm:col-span-2">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--color-brand)]"
            checked={form.is_primary}
            onChange={(e) => setForm((p) => ({ ...p, is_primary: e.target.checked }))}
          />
          Người liên hệ chính
        </label>
      </form>
    </Modal>
  );
};
