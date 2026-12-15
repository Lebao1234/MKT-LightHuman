import React, { useState } from 'react';
import { Field, inputClass, Modal, SelectInput, textareaClass } from '../Media/MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { hasAnyPermission } from '../../constants/roles';
import { useAuth } from '../../context/AuthContext';
import { useUsers } from '../../hooks/useUsers';
import { useSaveCustomer } from '../../hooks/useCustomers';
import { notify } from '../../lib/notify';
import {
  CUSTOMER_STAGES,
  CUSTOMER_STAGE_LABEL,
  CUSTOMER_STATUSES,
  CUSTOMER_STATUS_LABEL,
  CUSTOMER_TYPES,
  CUSTOMER_TYPE_LABEL,
  type Customer,
  type CustomerStage,
  type CustomerStatus,
  type CustomerType,
} from '../../types/customer';

const TAX_CODE_RE = /^\d{10}(-\d{3})?$/;

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="mt-3 rounded-md border-l-4 border-brand-text bg-brand-soft px-3 py-2 text-sm font-semibold text-fg first:mt-0 sm:col-span-2">
    {children}
  </h2>
);

/**
 * Tạo / sửa khách hàng. Khi tạo mới có thêm ô người liên hệ chính; người liên
 * hệ khác và file đính kèm thêm ở trang chi tiết.
 */
export const CustomerFormModal: React.FC<{ customer?: Customer | null; onClose: () => void; onSaved?: (c: Customer) => void }> = ({
  customer,
  onClose,
  onSaved,
}) => {
  const save = useSaveCustomer();
  const { user } = useAuth();
  const { users } = useUsers();
  // Giao khách cho người khác: quản lý (admin, leader, customers.manage)
  const canAssign = hasAnyPermission(user, ['customers.manage']);

  const [form, setForm] = useState({
    name:           customer?.name ?? '',
    customer_type:  (customer?.customer_type ?? 'BUSINESS') as CustomerType,
    industry:       customer?.industry ?? '',
    business_field: customer?.business_field ?? '',
    address:        customer?.address ?? '',
    tax_code:       customer?.tax_code ?? '',
    status:         (customer?.status ?? 'ACTIVE') as CustomerStatus,
    stage:          (customer?.stage ?? 'LEAD') as CustomerStage,
    website:        customer?.website ?? '',
    note:           customer?.note ?? '',
    owner_id:       customer ? (customer.owner_id ? String(customer.owner_id) : '') : String(user?.id ?? ''),
    contact_name:     '',
    contact_position: '',
    contact_phone:    '',
    contact_email:    '',
  });
  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const isBusiness = form.customer_type === 'BUSINESS';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên khách hàng.');
    const taxCode = form.tax_code.trim();
    if (taxCode && !TAX_CODE_RE.test(taxCode)) {
      return notify.error('Mã số thuế gồm 10 số, hoặc 10 số + "-" + 3 số chi nhánh.');
    }
    const hasContact = [form.contact_name, form.contact_phone, form.contact_email].some((v) => v.trim());
    if (!customer && hasContact && !form.contact_name.trim()) return notify.error('Vui lòng nhập tên người liên hệ.');

    try {
      const saved = await save.mutateAsync({
        id:             customer?.id,
        name:           form.name.trim(),
        customer_type:  form.customer_type,
        industry:       form.industry.trim() || null,
        business_field: form.business_field.trim() || null,
        address:        form.address.trim() || null,
        tax_code:       taxCode || null,
        status:         form.status,
        stage:          form.stage,
        website:        form.website.trim() || null,
        note:           form.note.trim() || null,
        ...(canAssign ? { owner_id: form.owner_id ? Number(form.owner_id) : null } : {}),
        ...(!customer && hasContact
          ? {
              contacts: [{
                name:       form.contact_name.trim(),
                position:   form.contact_position.trim() || null,
                phone:      form.contact_phone.trim() || null,
                email:      form.contact_email.trim() || null,
                is_primary: true,
              }],
            }
          : {}),
      });
      notify.success(customer ? 'Đã cập nhật khách hàng.' : 'Đã thêm khách hàng.');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được khách hàng.');
    }
  };

  return (
    <Modal
      title={customer ? 'Sửa khách hàng' : 'Thêm khách hàng'}
      onClose={onClose}
      width="lg"
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="customer-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : customer ? 'Lưu thay đổi' : 'Thêm khách hàng'}
          </button>
        </>
      }
    >
      <form id="customer-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SectionTitle>{isBusiness ? 'Thông tin doanh nghiệp' : 'Thông tin khách hàng'}</SectionTitle>
        <Field label={isBusiness ? 'Tên doanh nghiệp' : 'Họ tên'} required className="sm:col-span-2">
          <input className={inputClass} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        </Field>
        <Field label="Ngành nghề">
          <input className={inputClass} value={form.industry} onChange={(e) => set('industry', e.target.value)} placeholder="VD: Bán lẻ, Giáo dục" />
        </Field>
        <Field label="Lĩnh vực">
          <input className={inputClass} value={form.business_field} onChange={(e) => set('business_field', e.target.value)} placeholder="VD: Chuỗi cửa hàng mỹ phẩm" />
        </Field>
        <Field label="Mã số thuế" hint="10 số, hoặc 10 số + “-” + 3 số chi nhánh. Không được trùng.">
          <input inputMode="numeric" className={`${inputClass} tnum`} value={form.tax_code} onChange={(e) => set('tax_code', e.target.value)} placeholder="0101234567" />
        </Field>
        <Field label="Địa chỉ">
          <input className={inputClass} value={form.address} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field label="Trạng thái">
          <SelectInput value={form.status} onChange={(e) => set('status', e.target.value)}>
            {CUSTOMER_STATUSES.map((s) => <option key={s} value={s}>{CUSTOMER_STATUS_LABEL[s]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Giai đoạn">
          <SelectInput value={form.stage} onChange={(e) => set('stage', e.target.value)}>
            {CUSTOMER_STAGES.map((s) => <option key={s} value={s}>{CUSTOMER_STAGE_LABEL[s]}</option>)}
          </SelectInput>
        </Field>

        {!customer && (
          <>
            <SectionTitle>Người liên hệ chính</SectionTitle>
            <Field label="Họ tên">
              <input className={inputClass} value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} />
            </Field>
            <Field label="Chức vụ">
              <input className={inputClass} value={form.contact_position} onChange={(e) => set('contact_position', e.target.value)} placeholder="VD: Trưởng phòng Marketing" />
            </Field>
            <Field label="Số điện thoại">
              <input type="tel" className={`${inputClass} tnum`} value={form.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} placeholder="0901 234 567" />
            </Field>
            <Field label="Email">
              <input type="email" className={inputClass} value={form.contact_email} onChange={(e) => set('contact_email', e.target.value)} />
            </Field>
          </>
        )}

        <SectionTitle>Thông tin bổ sung</SectionTitle>
        <Field label="Nhóm khách hàng">
          <SelectInput value={form.customer_type} onChange={(e) => set('customer_type', e.target.value)}>
            {CUSTOMER_TYPES.map((t) => <option key={t} value={t}>{CUSTOMER_TYPE_LABEL[t]}</option>)}
          </SelectInput>
        </Field>
        <Field label="Website">
          <input type="url" className={inputClass} value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://..." />
        </Field>
        {canAssign && (
          <Field label="Người phụ trách">
            <SelectInput value={form.owner_id} onChange={(e) => set('owner_id', e.target.value)}>
              <option value="">Chưa giao</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
            </SelectInput>
          </Field>
        )}
        <Field label="Ghi chú" className="sm:col-span-2">
          <textarea rows={3} className={textareaClass} value={form.note} onChange={(e) => set('note', e.target.value)} />
        </Field>
        {!customer && (
          <p className="text-xs text-fg-subtle sm:col-span-2">Thêm người liên hệ khác và tải file đính kèm ở trang chi tiết sau khi lưu.</p>
        )}
      </form>
    </Modal>
  );
};
