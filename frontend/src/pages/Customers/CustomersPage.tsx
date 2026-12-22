import React, { useMemo, useRef, useState } from 'react';
import { useReadOnly } from '../../hooks/useReadOnly';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, FileText, Mail, Paperclip, Pencil, Phone, Plus, Search, Star, Trash2, Upload } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/Reports/Panel';
import { EmptyState } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Pagination } from '../../components/ui/pagination';
import { CustomerFormModal } from '../../components/Customers/CustomerFormModal';
import { ContactFormModal } from '../../components/Customers/ContactFormModal';
import { EmptyCell, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { BulkActionBar, SelectAllCheckbox, SelectCheckbox } from '../../components/Table/BulkSelect';
import { iconButton, pageTitle, primaryButton, toolbarButton, toolbarSearch, toolbarSelect } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { useBulkDelete } from '../../hooks/useBulkDelete';
import { useRowSelection } from '../../hooks/useRowSelection';
import {
  useCustomer,
  useCustomers,
  useDeleteContact,
  useDeleteCustomer,
  useDeleteCustomerDocument,
  useUploadCustomerDocument,
} from '../../hooks/useCustomers';
import { formatDate } from '../../utils/datetime';
import {
  CUSTOMER_STAGES,
  CUSTOMER_STAGE_COLOR,
  CUSTOMER_STAGE_LABEL,
  CUSTOMER_STATUSES,
  CUSTOMER_STATUS_COLOR,
  CUSTOMER_STATUS_LABEL,
  CUSTOMER_TYPES,
  CUSTOMER_TYPE_LABEL,
  type Customer,
  type CustomerContact,
  type CustomerStage,
  type CustomerStatus,
  type CustomerType,
} from '../../types/customer';

const MAX_FILE_MB = 10;
const PAGE_SIZE = 50;
const rowAction = 'cursor-pointer rounded p-1.5 text-fg-subtle transition hover:bg-raised';

const confirmDeleteCustomer = () =>
  confirmDialog({
    title: 'Xoá khách hàng?',
    message: 'Người liên hệ và file đính kèm của khách hàng này cũng bị xoá. Thao tác này không thể hoàn tác.',
    danger: true,
    confirmLabel: 'Xoá',
  });

// ─── Chi tiết ────────────────────────────────────────────────────────────────

const InfoRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 py-2 text-sm">
    <dt className="text-fg-subtle">{label}</dt>
    <dd className="min-w-0 break-words text-fg-body">{children ?? <span className="text-fg-faint">—</span>}</dd>
  </div>
);

const ContactsPanel: React.FC<{ customer: Customer }> = ({ customer }) => {
  const [editing, setEditing] = useState<CustomerContact | null | 'new'>(null);
  const remove = useDeleteContact(customer.id);
  const canEdit = customer.can_edit !== false;

  return (
    <Panel
      title="Người liên hệ"
      subtitle={`${customer.contacts.length} người`}
      actions={canEdit && <button type="button" className={toolbarButton} onClick={() => setEditing('new')}><Plus className="h-3.5 w-3.5" /> Thêm</button>}
      bodyClassName=""
    >
      {customer.contacts.length === 0 ? (
        <p className="p-4 text-xs text-fg-faint">Chưa có người liên hệ.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {customer.contacts.map((c) => (
            <li key={c.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-fg">{c.name}</span>
                  {c.is_primary && (
                    <span className="inline-flex items-center gap-1 text-2xs font-medium text-brand-text">
                      <Star className="h-3 w-3 fill-current" /> Liên hệ chính
                    </span>
                  )}
                </div>
                {c.position && <div className="text-xs text-fg-subtle">{c.position}</div>}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {c.phone && <a href={`tel:${c.phone}`} className="tnum inline-flex items-center gap-1 text-fg-body hover:text-brand-text"><Phone className="h-3 w-3" />{c.phone}</a>}
                  {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-fg-body hover:text-brand-text"><Mail className="h-3 w-3" />{c.email}</a>}
                </div>
                {c.note && <p className="mt-1 whitespace-pre-wrap text-xs text-fg-subtle">{c.note}</p>}
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label={`Sửa ${c.name}`} title="Sửa" className={`${rowAction} hover:text-fg`} onClick={() => setEditing(c)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Xoá ${c.name}`}
                    title="Xoá"
                    className={`${rowAction} hover:text-danger`}
                    onClick={async () => {
                      if (!(await confirmDialog({ title: 'Xoá người liên hệ?', message: `Xoá "${c.name}" khỏi khách hàng này.`, danger: true, confirmLabel: 'Xoá' }))) return;
                      try {
                        await remove.mutateAsync(c.id);
                        notify.success('Đã xoá người liên hệ.');
                      } catch (err) {
                        notify.error(err, 'Không xoá được người liên hệ.');
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ContactFormModal customerId={customer.id} contact={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </Panel>
  );
};

const DocumentsPanel: React.FC<{ customer: Customer }> = ({ customer }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadCustomerDocument(customer.id);
  const remove = useDeleteCustomerDocument(customer.id);
  const docs = customer.documents ?? [];
  const canEdit = customer.can_edit !== false;

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    for (const file of files) {
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        notify.error(`"${file.name}" lớn hơn ${MAX_FILE_MB}MB.`);
        continue;
      }
      try {
        await upload.mutateAsync(file);
        notify.success(`Đã tải lên "${file.name}".`);
      } catch (err) {
        notify.error(err, `Không tải được "${file.name}".`);
      }
    }
  };

  return (
    <Panel
      title="File đính kèm"
      subtitle="Hợp đồng, báo giá, hồ sơ năng lực… tối đa 10MB mỗi file"
      actions={
        canEdit && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,image/jpeg,image/png,image/webp,image/gif"
              onChange={onPick}
            />
            <button type="button" className={toolbarButton} disabled={upload.isPending} onClick={() => inputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> {upload.isPending ? 'Đang tải…' : 'Tải file lên'}
            </button>
          </>
        )
      }
      bodyClassName=""
    >
      {docs.length === 0 ? (
        <p className="p-4 text-xs text-fg-faint">Chưa có file nào.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
              <FileText className="h-4 w-4 shrink-0 text-fg-faint" />
              <div className="min-w-0 flex-1">
                <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-fg hover:text-brand-text">
                  {d.file_name || 'Tệp đính kèm'}
                </a>
                <span className="text-xs text-fg-subtle">{formatDate(d.created_at)}{d.uploader?.name && ` · ${d.uploader.name}`}</span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Xoá ${d.file_name ?? 'tệp'}`}
                  title="Xoá"
                  className={`${rowAction} hover:text-danger`}
                  onClick={async () => {
                    if (!(await confirmDialog({ title: 'Xoá file?', message: `Xoá "${d.file_name ?? 'tệp'}" khỏi khách hàng này.`, danger: true, confirmLabel: 'Xoá' }))) return;
                    try {
                      await remove.mutateAsync(d.id);
                      notify.success('Đã xoá file.');
                    } catch (err) {
                      notify.error(err, 'Không xoá được file.');
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

const CustomerDetail: React.FC<{ id: number; onBack: () => void }> = ({ id, onBack }) => {
  const { data: customer, isLoading } = useCustomer(id);
  const remove = useDeleteCustomer();
  const [editing, setEditing] = useState(false);

  if (isLoading) return <div className="skeleton h-40 w-full" />;
  if (!customer) return <EmptyState title="Không tìm thấy khách hàng" action={<button className={toolbarButton} onClick={onBack}>Quay lại</button>} />;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-3">
        <button type="button" onClick={onBack} className={iconButton} aria-label="Quay lại danh sách"><ArrowLeft className="h-4 w-4" /></button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-2">
            <StatusBadge label={CUSTOMER_STAGE_LABEL[customer.stage]} color={CUSTOMER_STAGE_COLOR[customer.stage]} />
            <StatusBadge label={CUSTOMER_STATUS_LABEL[customer.status]} color={CUSTOMER_STATUS_COLOR[customer.status]} />
          </div>
          <h1 className="mt-1.5 text-title font-semibold text-fg">{customer.name}</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            {CUSTOMER_TYPE_LABEL[customer.customer_type]}
            {customer.owner && ` · phụ trách: ${customer.owner.name}`}
            {` · cập nhật ${formatDate(customer.updated_at)}`}
          </p>
        </div>
        {customer.can_edit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={toolbarButton} onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" /> Sửa</button>
            <button
              type="button"
              className={`${toolbarButton} hover:text-danger`}
              onClick={async () => {
                if (!(await confirmDeleteCustomer())) return;
                try {
                  await remove.mutateAsync(customer.id);
                  notify.success('Đã xoá khách hàng.');
                  onBack();
                } catch (err) {
                  notify.error(err, 'Không xoá được khách hàng.');
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Xoá
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title={customer.customer_type === 'BUSINESS' ? 'Thông tin doanh nghiệp' : 'Thông tin khách hàng'}>
            <dl className="divide-y divide-divider">
              <InfoRow label="Ngành nghề">{customer.industry}</InfoRow>
              <InfoRow label="Lĩnh vực">{customer.business_field}</InfoRow>
              <InfoRow label="Mã số thuế">{customer.tax_code && <span className="tnum">{customer.tax_code}</span>}</InfoRow>
              <InfoRow label="Địa chỉ">{customer.address}</InfoRow>
              <InfoRow label="Website">
                {customer.website && (
                  <a href={customer.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-text hover:underline">
                    {customer.website.replace(/^https?:\/\//, '')} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </InfoRow>
            </dl>
          </Panel>
          {customer.note && (
            <Panel title="Ghi chú"><p className="whitespace-pre-wrap text-sm text-fg-body">{customer.note}</p></Panel>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <ContactsPanel customer={customer} />
          <DocumentsPanel customer={customer} />
        </div>
      </div>

      {editing && <CustomerFormModal customer={customer} onClose={() => setEditing(false)} />}
    </div>
  );
};

// ─── Danh sách ───────────────────────────────────────────────────────────────

const CustomersPage: React.FC = () => {
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get('id')) || null;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CustomerStatus | ''>('');
  const [stage, setStage] = useState<CustomerStage | ''>('');
  const [type, setType] = useState<CustomerType | ''>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const remove = useDeleteCustomer();

  const { data, isLoading } = useCustomers({
    search: search.trim() || undefined,
    status,
    stage,
    customer_type: type,
    page,
    limit: PAGE_SIZE,
  });
  const customers = useMemo(() => data?.data ?? [], [data]);
  const filtered = Boolean(search.trim() || status || stage || type);

  const deletableIds = useMemo(() => customers.filter((c) => c.can_edit !== false).map((c) => c.id), [customers]);
  const selection = useRowSelection(deletableIds);
  const bulkDelete = useBulkDelete({
    path: '/customers/bulk-delete',
    noun: 'khách hàng',
    invalidate: ['customers', 'customer'],
    confirmMessage: 'Người liên hệ và file đính kèm của các khách hàng này cũng bị xoá. Thao tác này không thể hoàn tác.',
  });

  const open = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('id', String(id));
    else next.delete('id');
    setParams(next);
  };

  // Đổi bộ lọc thì quay về trang 1
  const filter = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setPage(1); };

  return (
    <AppLayout>
      {selectedId ? (
        <CustomerDetail id={selectedId} onBack={() => open(null)} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className={pageTitle}>Khách hàng</h1>
              <p className="mt-1 text-sm text-fg-subtle">Thông tin doanh nghiệp, người liên hệ và hồ sơ của từng khách hàng.</p>
            </div>
            {!readOnly && <button type="button" className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> Thêm khách hàng</button>}
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
              <input
                className={toolbarSearch}
                value={search}
                onChange={(e) => filter(setSearch)(e.target.value)}
                placeholder="Tìm tên, MST, SĐT, email…"
                aria-label="Tìm khách hàng"
              />
            </div>
            <select className={toolbarSelect} value={stage} onChange={(e) => filter(setStage)(e.target.value as CustomerStage | '')} aria-label="Giai đoạn">
              <option value="">Mọi giai đoạn</option>
              {CUSTOMER_STAGES.map((s) => <option key={s} value={s}>{CUSTOMER_STAGE_LABEL[s]}</option>)}
            </select>
            <select className={toolbarSelect} value={status} onChange={(e) => filter(setStatus)(e.target.value as CustomerStatus | '')} aria-label="Trạng thái">
              <option value="">Mọi trạng thái</option>
              {CUSTOMER_STATUSES.map((s) => <option key={s} value={s}>{CUSTOMER_STATUS_LABEL[s]}</option>)}
            </select>
            <select className={toolbarSelect} value={type} onChange={(e) => filter(setType)(e.target.value as CustomerType | '')} aria-label="Nhóm khách hàng">
              <option value="">Mọi nhóm</option>
              {CUSTOMER_TYPES.map((t) => <option key={t} value={t}>{CUSTOMER_TYPE_LABEL[t]}</option>)}
            </select>
          </div>

          {isLoading ? (
            <div className="skeleton h-40 w-full" />
          ) : customers.length === 0 ? (
            filtered ? (
              <EmptyState title="Không có khách hàng khớp bộ lọc" description="Thử bỏ bớt bộ lọc hoặc đổi từ khoá." />
            ) : (
              <EmptyState
                title="Chưa có khách hàng nào"
                description="Thêm khách hàng đầu tiên cùng người liên hệ chính."
                action={readOnly ? undefined : <button className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> Thêm khách hàng</button>}
              />
            )
          ) : (
            <div className="flex flex-col gap-3">
              <BulkActionBar
                count={selection.selectedIds.length}
                noun="khách hàng"
                busy={bulkDelete.isPending}
                onClear={selection.clear}
                onDelete={async () => { if (await bulkDelete.run(selection.selectedIds)) selection.clear(); }}
              />
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10 pr-0"><SelectAllCheckbox selection={selection} disabled={deletableIds.length === 0} /></TableHead>
                      <TableHead>Khách hàng</TableHead>
                      <TableHead>Người liên hệ</TableHead>
                      <TableHead>Giai đoạn</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead>Phụ trách</TableHead>
                      <TableHead className="text-right">File</TableHead>
                      <TableHead className="text-right">Thao tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customers.map((c) => {
                      const contact = c.contacts[0];
                      return (
                        <TableRow key={c.id} className="cursor-pointer" onClick={() => open(c.id)} data-state={selection.isSelected(c.id) ? 'selected' : undefined}>
                          <TableCell className="w-10 pr-0" onClick={(e) => e.stopPropagation()}>
                            <SelectCheckbox
                              checked={selection.isSelected(c.id)}
                              onChange={() => selection.toggle(c.id)}
                              disabled={c.can_edit === false}
                              label={`Chọn "${c.name}"`}
                            />
                          </TableCell>
                          <TableCell>
                            <span className="font-medium text-fg">{c.name}</span>
                            <div className="text-xs text-fg-subtle">
                              {[CUSTOMER_TYPE_LABEL[c.customer_type], c.industry, c.tax_code && `MST ${c.tax_code}`].filter(Boolean).join(' · ')}
                            </div>
                          </TableCell>
                          <TableCell>
                            {contact ? (
                              <>
                                <span className="text-sm text-fg-body">{contact.name}</span>
                                <div className="tnum text-xs text-fg-subtle">{contact.phone || contact.email || ''}</div>
                              </>
                            ) : <EmptyCell />}
                          </TableCell>
                          <TableCell><StatusBadge label={CUSTOMER_STAGE_LABEL[c.stage]} color={CUSTOMER_STAGE_COLOR[c.stage]} /></TableCell>
                          <TableCell><StatusBadge label={CUSTOMER_STATUS_LABEL[c.status]} color={CUSTOMER_STATUS_COLOR[c.status]} /></TableCell>
                          <TableCell className="text-sm text-fg-body">{c.owner?.name ?? <EmptyCell />}</TableCell>
                          <TableCell className="tnum text-right">
                            {c._count?.documents ? (
                              <span className="inline-flex items-center gap-1 text-fg-body"><Paperclip className="h-3 w-3" />{c._count.documents}</span>
                            ) : <EmptyCell />}
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            {c.can_edit !== false && (
                              <div className="inline-flex items-center justify-end gap-1">
                                <button type="button" aria-label={`Sửa ${c.name}`} title="Sửa" onClick={() => setEditingCustomer(c)} className={`${rowAction} hover:text-fg`}>
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Xoá ${c.name}`}
                                  title="Xoá"
                                  className={`${rowAction} hover:text-danger`}
                                  onClick={async () => {
                                    if (!(await confirmDeleteCustomer())) return;
                                    try {
                                      await remove.mutateAsync(c.id);
                                      notify.success('Đã xoá khách hàng.');
                                    } catch (err) {
                                      notify.error(err, 'Không xoá được khách hàng.');
                                    }
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
              {(data?.totalPages ?? 1) > 1 && (
                <Pagination page={page} totalPages={data!.totalPages} onPageChange={setPage} />
              )}
            </div>
          )}
        </div>
      )}

      {creating && <CustomerFormModal onClose={() => setCreating(false)} onSaved={(c) => open(c.id)} />}
      {editingCustomer && <CustomerFormModal customer={editingCustomer} onClose={() => setEditingCustomer(null)} />}
    </AppLayout>
  );
};

export default CustomersPage;
