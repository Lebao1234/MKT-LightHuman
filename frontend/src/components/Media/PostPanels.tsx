import React, { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { Panel } from '../reports/Panel';
import { Avatar, Field, inputClass, SelectInput } from './MediaUi';
import { primaryButton, toolbarButton } from '../common/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '../../utils/datetime';
import {
  useDeletePostDocument,
  useMentionableUsers,
  useSavePostMetric,
  useSetAssignees,
  useUploadPostDocument,
} from '../../hooks/useMedia';
import { ASSIGNEE_ROLES, ASSIGNEE_ROLE_LABEL, type AssigneeRole, type Post } from '../../types/media';
import { useAuth } from '../../context/AuthContext';

// ─── NGƯỜI THỰC HIỆN ──────────────────────────────────────────────────────────

export const AssigneesPanel: React.FC<{ post: Post }> = ({ post }) => {
  const { user } = useAuth();
  const { data: team = [] } = useMentionableUsers();
  const setAssignees = useSetAssignees(post.id);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState({ user_id: '', role: 'WRITER' as AssigneeRole });

  // Danh sách để chọn: mọi người đã duyệt, kể cả chính mình (mentionable bỏ mình ra)
  const people = [
    ...(user ? [{ id: user.id, name: `${user.name} (bạn)` }] : []),
    ...team.map((u) => ({ id: u.id, name: u.name })),
  ].filter((p) => !post.assignees.some((a) => a.user_id === p.id));

  const commit = async (next: { user_id: number; role: string }[]) => {
    try {
      await setAssignees.mutateAsync(next);
    } catch (err) {
      notify.error(err, 'Không cập nhật được người thực hiện.');
    }
  };

  const current = post.assignees.map((a) => ({ user_id: a.user_id, role: a.role }));

  return (
    <Panel
      title="Người thực hiện"
      subtitle="Người được giao sửa được bài, nhưng không xoá được."
      actions={
        post.can_edit && !adding ? (
          <button type="button" className={toolbarButton} onClick={() => setAdding(true)}>
            <UserPlus className="h-3.5 w-3.5" /> Giao việc
          </button>
        ) : null
      }
    >
      <div className="flex flex-col gap-2">
        {post.owner && (
          <div className="flex items-center gap-2.5 text-sm">
            <Avatar name={post.owner.name} src={post.owner.avatar_url} size={26} />
            <span className="min-w-0 flex-1 truncate text-fg">{post.owner.name}</span>
            <span className="text-xs text-fg-faint">Phụ trách</span>
          </div>
        )}
        {post.assignees.map((a) => (
          <div key={a.user_id} className="flex items-center gap-2.5 text-sm">
            <Avatar name={a.user.name} src={a.user.avatar_url} size={26} />
            <span className="min-w-0 flex-1 truncate text-fg">{a.user.name}</span>
            <span className="text-xs text-fg-subtle">{ASSIGNEE_ROLE_LABEL[a.role]}</span>
            {post.can_edit && (
              <button
                type="button"
                aria-label={`Bỏ giao ${a.user.name}`}
                onClick={() => commit(current.filter((c) => c.user_id !== a.user_id))}
                className="rounded p-1 text-fg-faint hover:bg-danger/10 hover:text-danger"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {post.assignees.length === 0 && !adding && <p className="text-xs text-fg-faint">Chưa giao cho ai.</p>}

        {adding && (
          <div className="mt-1 flex flex-col gap-2 rounded-control border border-line bg-surface-alt p-3">
            <SelectInput value={pick.user_id} onChange={(e) => setPick({ ...pick, user_id: e.target.value })}>
              <option value="">Chọn người…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </SelectInput>
            <SelectInput value={pick.role} onChange={(e) => setPick({ ...pick, role: e.target.value as AssigneeRole })}>
              {ASSIGNEE_ROLES.map((r) => <option key={r} value={r}>{ASSIGNEE_ROLE_LABEL[r]}</option>)}
            </SelectInput>
            <div className="flex justify-end gap-2">
              <button type="button" className={toolbarButton} onClick={() => setAdding(false)}>Huỷ</button>
              <button
                type="button"
                className={primaryButton}
                disabled={!pick.user_id || setAssignees.isPending}
                onClick={async () => {
                  await commit([...current, { user_id: Number(pick.user_id), role: pick.role }]);
                  setAdding(false);
                  setPick({ user_id: '', role: 'WRITER' });
                }}
              >
                Giao
              </button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
};

// ─── TỆP ĐÍNH KÈM ─────────────────────────────────────────────────────────────

export const DocumentsPanel: React.FC<{ post: Post }> = ({ post }) => {
  const upload = useUploadPostDocument(post.id);
  const remove = useDeletePostDocument(post.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const documents = post.documents ?? [];

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await upload.mutateAsync(file);
      notify.success('Đã tải tệp lên.');
    } catch (err) {
      notify.error(err, 'Không tải được tệp lên.');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <Panel
      title="Tệp đính kèm"
      subtitle="Kịch bản, ảnh, file dựng… tối đa 10MB mỗi tệp."
      actions={
        post.can_edit ? (
          <>
            <input ref={inputRef} type="file" className="hidden" onChange={onFile} />
            <button type="button" className={toolbarButton} onClick={() => inputRef.current?.click()} disabled={upload.isPending}>
              {upload.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
              Tải lên
            </button>
          </>
        ) : null
      }
    >
      {documents.length === 0 ? (
        <p className="text-xs text-fg-faint">Chưa có tệp nào.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-divider">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-2.5 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-fg-faint" />
              <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-fg hover:text-brand-text hover:underline">
                {d.file_name ?? 'Tệp đính kèm'}
              </a>
              <span className="hidden text-xs text-fg-faint sm:inline">{d.uploader?.name}</span>
              {post.can_edit && (
                <button
                  type="button"
                  aria-label="Xoá tệp"
                  onClick={async () => {
                    if (!(await confirmDialog({ title: 'Xoá tệp đính kèm?', danger: true, confirmLabel: 'Xoá' }))) return;
                    try {
                      await remove.mutateAsync(d.id);
                    } catch (err) {
                      notify.error(err, 'Không xoá được tệp.');
                    }
                  }}
                  className="rounded p-1 text-fg-faint hover:bg-danger/10 hover:text-danger"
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

// ─── NHẬP NHANH SỐ LIỆU ───────────────────────────────────────────────────────

const METRIC_FIELDS = [
  { key: 'views', label: 'Lượt xem' },
  { key: 'likes', label: 'Lượt thích' },
  { key: 'comments', label: 'Bình luận' },
  { key: 'shares', label: 'Chia sẻ' },
  { key: 'reach', label: 'Tiếp cận' },
  { key: 'impressions', label: 'Hiển thị' },
  { key: 'clicks', label: 'Click' },
  { key: 'watch_time_seconds', label: 'Thời gian xem (giây)' },
] as const;

type MetricKey = (typeof METRIC_FIELDS)[number]['key'];

/**
 * Một form chụp lại số liệu của bài tại một thời điểm. Mỗi lần lưu là một
 * snapshot mới; lưu lại đúng cùng thời điểm thì ghi đè snapshot đó.
 */
export const MetricEntryForm: React.FC<{ postId: number; onDone?: () => void; compact?: boolean }> = ({ postId, onDone, compact }) => {
  const save = useSavePostMetric();
  const [capturedAt, setCapturedAt] = useState(() => toDateTimeLocalValue(new Date()));
  const [values, setValues] = useState<Record<MetricKey, string>>(
    () => Object.fromEntries(METRIC_FIELDS.map((f) => [f.key, ''])) as Record<MetricKey, string>
  );

  const fields = compact ? METRIC_FIELDS.slice(0, 4) : METRIC_FIELDS;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const counts = Object.fromEntries(
      Object.entries(values).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.replace(/[\s.,]/g, '')])
    );
    if (Object.keys(counts).length === 0) return notify.error('Nhập ít nhất một chỉ số.');

    try {
      await save.mutateAsync({ post_id: postId, captured_at: fromDateTimeLocalValue(capturedAt), ...counts });
      notify.success('Đã lưu số liệu.');
      setValues(Object.fromEntries(METRIC_FIELDS.map((f) => [f.key, ''])) as Record<MetricKey, string>);
      onDone?.();
    } catch (err) {
      notify.error(err, 'Không lưu được số liệu.');
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Thời điểm ghi nhận">
        <input type="datetime-local" className={inputClass} value={capturedAt} onChange={(e) => setCapturedAt(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.map((f) => (
          <Field key={f.key} label={f.label}>
            <input
              inputMode="numeric"
              className={`${inputClass} tnum`}
              value={values[f.key]}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              placeholder="0"
            />
          </Field>
        ))}
      </div>
      <div className="flex justify-end">
        <button type="submit" className={primaryButton} disabled={save.isPending}>
          <Plus className="h-3.5 w-3.5" />
          {save.isPending ? 'Đang lưu…' : 'Lưu số liệu'}
        </button>
      </div>
    </form>
  );
};

