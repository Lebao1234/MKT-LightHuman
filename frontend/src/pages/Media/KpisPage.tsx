import React, { useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { Field, formatNumber, inputClass, Modal, SelectInput, textareaClass } from '../../components/Media/MediaUi';
import { pageTitle, primaryButton, toolbarButton } from '../../components/common/ui';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole } from '../../constants/roles';
import { useUsers } from '../../hooks/useUsers';
import { useDeleteKpi, useKpis, useSaveKpi } from '../../hooks/useMedia';
import { notify } from '../../lib/notify';
import type { KpiItem, KpiSource } from '../../types/media';

const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const AUTO_KEY_OPTIONS = [
  { value: '', label: 'Không chọn (nhập tay)' },
  { value: 'posts_published', label: 'Tổng bài đã đăng trong tháng' },
  { value: 'posts_published:REEL', label: 'Số Reel / Short đã đăng' },
  { value: 'posts_published:VIDEO', label: 'Số Video đã đăng' },
  { value: 'posts_published:ARTICLE', label: 'Số Bài viết đã đăng' },
  { value: 'posts_published:POSTER', label: 'Số Poster đã đăng' },
  { value: 'posts_published:JD', label: 'Số Bài tuyển dụng (JD) đã đăng' },
  { value: 'channel_views', label: 'Tổng lượt xem các kênh' },
  { value: 'channel_engagement', label: 'Tổng tương tác các kênh' },
  { value: 'channel_reach', label: 'Tổng tiếp cận các kênh' },
  { value: 'channel_new_followers', label: 'Tổng follower mới các kênh' },
];

const KpiFormModal: React.FC<{
  month: string;
  kpi?: KpiItem | null;
  onClose: () => void;
}> = ({ month, kpi, onClose }) => {
  const { users } = useUsers();
  const save = useSaveKpi();
  const [form, setForm] = useState({
    name:       kpi?.name ?? '',
    owner_id:   kpi?.owner_id ? String(kpi.owner_id) : '',
    target:     kpi?.target !== null && kpi?.target !== undefined ? String(kpi.target) : '',
    actual:     kpi?.actual !== null && kpi?.actual !== undefined ? String(kpi.actual) : '',
    unit:       kpi?.unit ?? '',
    source:     (kpi?.source ?? 'MANUAL') as KpiSource,
    auto_key:   kpi?.auto_key ?? '',
    note:       kpi?.note ?? '',
    sort_order: String(kpi?.sort_order ?? 0),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return notify.error('Vui lòng nhập tên hạng mục KPI.');
    try {
      await save.mutateAsync({
        id:         kpi?.id,
        month,
        name:       form.name.trim(),
        owner_id:   form.owner_id ? Number(form.owner_id) : null,
        target:     form.target !== '' ? Number(form.target) : null,
        actual:     form.actual !== '' ? Number(form.actual) : null,
        unit:       form.unit.trim() || null,
        source:     form.source,
        auto_key:   form.source === 'AUTO' ? (form.auto_key || null) : null,
        note:       form.note.trim() || null,
        sort_order: Number(form.sort_order) || 0,
      });
      notify.success(kpi ? 'Đã cập nhật KPI.' : 'Đã thêm KPI.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được KPI.');
    }
  };

  return (
    <Modal
      title={kpi ? 'Sửa KPI tháng' : 'Thêm KPI tháng'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="kpi-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="kpi-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Hạng mục KPI" required className="sm:col-span-2">
          <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VD: Video Reels/AI — sản xuất" autoFocus />
        </Field>
        <Field label="Nguồn dữ liệu">
          <SelectInput value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as KpiSource })}>
            <option value="MANUAL">Nhập tay (MANUAL)</option>
            <option value="AUTO">Tự tính từ hệ thống (AUTO)</option>
          </SelectInput>
        </Field>
        <Field label="Người phụ trách">
          <SelectInput value={form.owner_id} onChange={(e) => setForm({ ...form, owner_id: e.target.value })}>
            <option value="">Chung cả team</option>
            {users.filter((u) => u.approved).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectInput>
        </Field>
        {form.source === 'AUTO' && (
          <Field label="Công thức tự tính (auto_key)" className="sm:col-span-2">
            <SelectInput value={form.auto_key} onChange={(e) => setForm({ ...form, auto_key: e.target.value })}>
              {AUTO_KEY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SelectInput>
          </Field>
        )}
        <Field label="Mục tiêu">
          <input type="number" step="any" className={`${inputClass} tnum`} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} placeholder="0" />
        </Field>
        <Field label={form.source === 'AUTO' ? 'Thực tế (tự tính)' : 'Thực tế'}>
          <input
            type="number"
            step="any"
            disabled={form.source === 'AUTO'}
            className={`${inputClass} tnum disabled:opacity-60`}
            value={form.actual}
            onChange={(e) => setForm({ ...form, actual: e.target.value })}
            placeholder="0"
          />
        </Field>
        <Field label="Đơn vị">
          <input className={inputClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="VD: video, lượt xem, bài" />
        </Field>
        <Field label="Thứ tự hiển thị">
          <input type="number" className={`${inputClass} tnum`} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-2">
          <textarea rows={2} className={textareaClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </form>
    </Modal>
  );
};

const KpisPage: React.FC = () => {
  const { user } = useAuth();
  const isManager = isManagerRole(user?.role);
  const [month, setMonth] = useState(currentMonth());
  const { data, isLoading } = useKpis(month);
  const remove = useDeleteKpi();
  const [editing, setEditing] = useState<KpiItem | null | undefined>(undefined);

  const items = data?.items ?? [];

  const handleDelete = async (item: KpiItem) => {
    if (!window.confirm(`Xoá KPI "${item.name}"?`)) return;
    try {
      await remove.mutateAsync(item.id);
      notify.success('Đã xoá KPI.');
    } catch (err) {
      notify.error(err, 'Không xoá được KPI.');
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className={pageTitle}>KPI tháng</h1>
            <p className="mt-1 text-sm text-fg-subtle">Theo dõi mục tiêu và kết quả thực tế theo tháng; KPI tự động cập nhật từ bài đăng & số liệu kênh.</p>
          </div>
          <div className="flex items-center gap-2">
            <input type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} />
            {isManager && (
              <button type="button" className={primaryButton} onClick={() => setEditing(null)}>
                <Plus className="h-4 w-4" />
                Thêm KPI
              </button>
            )}
          </div>
        </div>

        <Panel title={`Bảng KPI tháng ${data?.month ?? month}`} subtitle="Mọi thành viên đều xem được; quản lý có thể thêm, sửa hoặc xoá.">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-fg-subtle">Đang tải dữ liệu…</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-faint">Chưa có KPI nào cho tháng này.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2.5 pr-3">Hạng mục</th>
                    <th className="py-2.5 px-3">Phụ trách</th>
                    <th className="py-2.5 px-3 text-right">Mục tiêu</th>
                    <th className="py-2.5 px-3 text-right">Thực tế</th>
                    <th className="py-2.5 px-3 text-right">Đạt (%)</th>
                    <th className="py-2.5 px-3">Nguồn</th>
                    <th className="py-2.5 px-3">Ghi chú</th>
                    {isManager && <th className="py-2.5 pl-3 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-surface-alt/50">
                      <td className="py-3 pr-3 font-medium text-fg">
                        {item.name}
                        {item.unit && <span className="ml-1.5 text-xs font-normal text-fg-faint">({item.unit})</span>}
                      </td>
                      <td className="py-3 px-3 text-fg-muted">{item.owner?.name ?? 'Cả team'}</td>
                      <td className="py-3 px-3 text-right tnum">{item.target !== null ? formatNumber(item.target) : '—'}</td>
                      <td className="py-3 px-3 text-right font-semibold tnum text-fg">{item.actual !== null ? formatNumber(item.actual) : '—'}</td>
                      <td className="py-3 px-3 text-right tnum">
                        {item.progress_pct !== null && item.progress_pct !== undefined ? (
                          <span className={item.progress_pct >= 100 ? 'font-semibold text-emerald-600' : 'text-fg-body'}>
                            {item.progress_pct}%
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex rounded-chip px-2 py-0.5 text-xs font-medium ${
                          item.source === 'AUTO' ? 'bg-brand-soft text-brand-text' : 'bg-raised text-fg-muted'
                        }`}>
                          {item.source === 'AUTO' ? 'Tự động' : 'Nhập tay'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-fg-subtle">{item.note ?? '—'}</td>
                      {isManager && (
                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" aria-label="Sửa KPI" className="rounded p-2 text-fg-subtle transition hover:bg-raised hover:text-fg cursor-pointer" onClick={() => setEditing(item)} title="Sửa">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button type="button" aria-label="Xoá KPI" className="rounded p-2 text-fg-subtle transition hover:bg-raised hover:text-danger cursor-pointer" onClick={() => handleDelete(item)} title="Xoá">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {editing !== undefined && (
        <KpiFormModal month={month} kpi={editing} onClose={() => setEditing(undefined)} />
      )}
    </AppLayout>
  );
};

export default KpisPage;

