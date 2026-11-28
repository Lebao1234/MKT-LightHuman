import React, { useState } from 'react';
import { CheckCircle2, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { Panel } from '../../components/reports/Panel';
import { Field, inputClass, Modal, SelectInput, textareaClass } from '../../components/Media/MediaUi';
import { StatusBadge } from '../../components/common/StatusBadge';
import { pageTitle, primaryButton, toolbarButton } from '../../components/common/ui';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole } from '../../constants/roles';
import { useUsers } from '../../hooks/useUsers';
import { useAdminTools, useChannels, useCheckAdminTool, useDeleteAdminTool, useSaveAdminTool } from '../../hooks/useMedia';
import { notify } from '../../lib/notify';
import {
  ADMIN_TOOL_STATUS_COLOR,
  ADMIN_TOOL_STATUS_LABEL,
  CHECK_FREQUENCY_LABEL,
  type AdminToolItem,
  type AdminToolStatus,
  type CheckFrequency,
} from '../../types/media';

const AdminToolModal: React.FC<{ tool?: AdminToolItem | null; onClose: () => void }> = ({ tool, onClose }) => {
  const { users } = useUsers();
  const { data: channels = [] } = useChannels();
  const save = useSaveAdminTool();
  const [form, setForm] = useState({
    platform:        tool?.platform ?? '',
    name:            tool?.name ?? '',
    purpose:         tool?.purpose ?? '',
    login_url:       tool?.login_url ?? '',
    page_url:        tool?.page_url ?? '',
    primary_admin:   tool?.primary_admin ?? '',
    secondary_admin: tool?.secondary_admin ?? '',
    checklist:       tool?.checklist ?? '',
    frequency:       (tool?.frequency ?? 'WEEKLY') as CheckFrequency,
    checker_id:      tool?.checker_id ? String(tool.checker_id) : '',
    status:          (tool?.status ?? 'UNCHECKED') as AdminToolStatus,
    channel_id:      tool?.channel_id ? String(tool.channel_id) : '',
    note:            tool?.note ?? '',
    sort_order:      String(tool?.sort_order ?? 0),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.platform.trim() || !form.name.trim()) {
      return notify.error('Vui lòng nhập nền tảng và tên công cụ.');
    }
    try {
      await save.mutateAsync({
        id:              tool?.id,
        platform:        form.platform.trim(),
        name:            form.name.trim(),
        purpose:         form.purpose.trim() || null,
        login_url:       form.login_url.trim() || null,
        page_url:        form.page_url.trim() || null,
        primary_admin:   form.primary_admin.trim() || null,
        secondary_admin: form.secondary_admin.trim() || null,
        checklist:       form.checklist.trim() || null,
        frequency:       form.frequency,
        checker_id:      form.checker_id ? Number(form.checker_id) : null,
        status:          form.status,
        channel_id:      form.channel_id ? Number(form.channel_id) : null,
        note:            form.note.trim() || null,
        sort_order:      Number(form.sort_order) || 0,
      });
      notify.success(tool ? 'Đã cập nhật trang quản trị.' : 'Đã thêm trang quản trị.');
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được trang quản trị.');
    }
  };

  return (
    <Modal
      title={tool ? 'Sửa trang quản trị' : 'Thêm trang quản trị'}
      onClose={onClose}
      width="lg"
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="admin-tool-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="admin-tool-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Nền tảng" required>
          <input className={inputClass} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} placeholder="VD: Meta, TikTok, YouTube, Zalo" />
        </Field>
        <Field label="Tên trang / công cụ" required>
          <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VD: Meta Business Suite" />
        </Field>
        <Field label="Mục đích" className="sm:col-span-2">
          <input className={inputClass} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} />
        </Field>
        <Field label="Link đăng nhập">
          <input type="url" className={inputClass} value={form.login_url} onChange={(e) => setForm({ ...form, login_url: e.target.value })} placeholder="https://..." />
        </Field>
        <Field label="Link trang Light Human">
          <input type="url" className={inputClass} value={form.page_url} onChange={(e) => setForm({ ...form, page_url: e.target.value })} placeholder="https://..." />
        </Field>
        <Field label="Admin chính (tên / email)">
          <input className={inputClass} value={form.primary_admin} onChange={(e) => setForm({ ...form, primary_admin: e.target.value })} />
        </Field>
        <Field label="Admin phụ">
          <input className={inputClass} value={form.secondary_admin} onChange={(e) => setForm({ ...form, secondary_admin: e.target.value })} />
        </Field>
        <Field label="Tần suất check">
          <SelectInput value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value as CheckFrequency })}>
            <option value="DAILY">Hàng ngày</option>
            <option value="WEEKLY">Hàng tuần</option>
            <option value="MONTHLY">Hàng tháng</option>
          </SelectInput>
        </Field>
        <Field label="Người được giao check">
          <SelectInput value={form.checker_id} onChange={(e) => setForm({ ...form, checker_id: e.target.value })}>
            <option value="">Chưa giao</option>
            {users.filter((u) => u.approved).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectInput>
        </Field>
        <Field label="Tình trạng">
          <SelectInput value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AdminToolStatus })}>
            {(Object.keys(ADMIN_TOOL_STATUS_LABEL) as AdminToolStatus[]).map((s) => (
              <option key={s} value={s}>{ADMIN_TOOL_STATUS_LABEL[s]}</option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Kênh liên kết">
          <SelectInput value={form.channel_id} onChange={(e) => setForm({ ...form, channel_id: e.target.value })}>
            <option value="">Không gắn kênh</option>
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectInput>
        </Field>
        <Field label="Việc cần check" className="sm:col-span-2">
          <textarea rows={2} className={textareaClass} value={form.checklist} onChange={(e) => setForm({ ...form, checklist: e.target.value })} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-2">
          <input className={inputClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </form>
    </Modal>
  );
};

const AdminToolsPage: React.FC = () => {
  const { user } = useAuth();
  const isManager = isManagerRole(user?.role);
  const { data: tools = [], isLoading } = useAdminTools();
  const checkTool = useCheckAdminTool();
  const remove = useDeleteAdminTool();
  const [editing, setEditing] = useState<AdminToolItem | null | undefined>(undefined);

  const handleMarkChecked = async (tool: AdminToolItem) => {
    try {
      await checkTool.mutateAsync({ id: tool.id, status: 'OK' });
      notify.success(`Đã đánh dấu kiểm tra "${tool.name}".`);
    } catch (err) {
      notify.error(err, 'Không thể xác nhận kiểm tra.');
    }
  };

  const handleDelete = async (tool: AdminToolItem) => {
    if (!window.confirm(`Xoá "${tool.name}"?`)) return;
    try {
      await remove.mutateAsync(tool.id);
      notify.success('Đã xoá trang quản trị.');
    } catch (err) {
      notify.error(err, 'Không xoá được.');
    }
  };

  return (
    <AppLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Trang quản trị</h1>
            <p className="mt-1 text-sm text-fg-subtle">Danh sách công cụ cần kiểm tra định kỳ (Meta Business Suite, TikTok Studio, YouTube Studio, Zalo OA…).</p>
          </div>
          {isManager && (
            <button type="button" className={primaryButton} onClick={() => setEditing(null)}>
              <Plus className="h-4 w-4" />
              Thêm công cụ
            </button>
          )}
        </div>

        <Panel title="Danh sách trang & công cụ" subtitle="Người được giao check hoặc quản lý có thể bấm “Đã check” để cập nhật ngày kiểm tra.">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-fg-subtle">Đang tải dữ liệu…</p>
          ) : tools.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-faint">Chưa có công cụ nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-divider text-xs font-medium text-fg-subtle">
                    <th className="py-2.5 pr-3">Nền tảng / Công cụ</th>
                    <th className="py-2.5 px-3">Admin</th>
                    <th className="py-2.5 px-3">Việc cần check</th>
                    <th className="py-2.5 px-3">Tần suất</th>
                    <th className="py-2.5 px-3">Người check</th>
                    <th className="py-2.5 px-3">Lần check gần nhất</th>
                    <th className="py-2.5 px-3">Tình trạng</th>
                    <th className="py-2.5 pl-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {tools.map((t) => (
                    <tr key={t.id} className="hover:bg-surface-alt/50">
                      <td className="py-3 pr-3">
                        <div className="font-medium text-fg">{t.name}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-fg-subtle">
                          <span>{t.platform}</span>
                          {t.page_url && (
                            <a href={t.page_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand hover:underline">
                              Mở trang <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-fg-muted">
                        <div>{t.primary_admin ?? '—'}</div>
                        {t.secondary_admin && <div className="text-fg-faint">Phụ: {t.secondary_admin}</div>}
                      </td>
                      <td className="py-3 px-3 max-w-[260px] text-xs text-fg-body">{t.checklist ?? t.purpose ?? '—'}</td>
                      <td className="py-3 px-3 text-xs text-fg-muted">{CHECK_FREQUENCY_LABEL[t.frequency]}</td>
                      <td className="py-3 px-3 text-xs text-fg-body">{t.checker?.name ?? '—'}</td>
                      <td className="py-3 px-3 text-xs tnum text-fg-muted">
                        {t.last_checked_at ? new Date(t.last_checked_at).toLocaleString('vi-VN') : 'Chưa check'}
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge label={ADMIN_TOOL_STATUS_LABEL[t.status]} color={ADMIN_TOOL_STATUS_COLOR[t.status]} />
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {t.can_check && (
                            <button
                              type="button"
                              onClick={() => handleMarkChecked(t)}
                              className="inline-flex h-7 items-center gap-1 rounded-control border border-emerald-500/40 bg-emerald-50 px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-300 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Đã check
                            </button>
                          )}
                          {isManager && (
                            <>
                              <button type="button" className="rounded p-1.5 text-fg-subtle hover:bg-raised hover:text-fg cursor-pointer" onClick={() => setEditing(t)} title="Sửa">
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button type="button" className="rounded p-1.5 text-fg-subtle hover:bg-raised hover:text-danger cursor-pointer" onClick={() => handleDelete(t)} title="Xoá">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {editing !== undefined && <AdminToolModal tool={editing} onClose={() => setEditing(undefined)} />}
    </AppLayout>
  );
};

export default AdminToolsPage;

