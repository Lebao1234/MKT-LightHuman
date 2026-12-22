import React, { useState } from 'react';
import { AlertCircle, Bell, ChevronDown, Timer } from 'lucide-react';
import {
  Task,
  TaskStatus,
  TaskPriority,
  type TaskRepeat,
  TASK_REPEATS,
  TASK_REPEAT_LABEL,
  TASK_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUS_LABEL,
  TASK_STATUS_COLOR,
  TASK_PRIORITY_LABEL,
  REMIND_OPTIONS,
} from '../../types/task';
import { TargetOptions } from '../../components/common/TargetOptions';
import { Field, Modal, SelectInput, inputClass, textareaClass } from '../../components/Media/MediaUi';
import { DatePicker, DateTimePicker } from '../../components/ui/date-picker';
import { encodeTarget, decodeTarget } from '../../lib/target';
import { cn } from '../../lib/cn';
import { useUsers } from '../../hooks/useUsers';
import { useAuth } from '../../context/AuthContext';
import { toDateTimeLocalValue, fromDateTimeLocalValue, addDays, endOfDay } from '../../utils/datetime';

/* ==========================================================================
   FORM THÊM / SỬA CÔNG VIỆC
   --------------------------------------------------------------------------
   Trước đây 12 ô xếp một cột, ba ô ngày giờ luôn mở và không có ranh giới giữa
   "việc gì", "ai làm", "khi nào". Giờ chia bốn nhóm theo đúng thứ tự người ta
   nghĩ về một việc:
     1. Nội dung  — tiêu đề, mô tả
     2. Tiến độ   — trạng thái, ưu tiên (chọn một chạm, không mở danh sách)
     3. Ai làm    — người thực hiện, người phối hợp
     4. Hạn       — hạn chót + nút chọn nhanh; giờ làm việc & nhắc việc, địa điểm,
                    gắn với bài đăng, ghi chú chỉ mở ra khi cần
   Dùng Modal chung nên có Esc để đóng và hiện thành bảng trượt trên điện thoại.
   ========================================================================== */

interface Props {
  task: Task | null;
  onClose: () => void;
  onSubmit: (payload: Partial<Task>) => void;
}

// Helper tính thời lượng giữa bắt đầu và kết thúc
const getDurationInfo = (startStr: string, endStr: string): { text: string; isInvalid: boolean } | null => {
  if (!startStr || !endStr) return null;
  const start = new Date(startStr).getTime();
  const end = new Date(endStr).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const diffMs = end - start;
  if (diffMs <= 0) return { text: 'Kết thúc phải sau bắt đầu', isInvalid: true };
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0 && mins > 0) return { text: `${hours} giờ ${mins} phút`, isInvalid: false };
  if (hours > 0) return { text: `${hours} giờ`, isInvalid: false };
  return { text: `${mins} phút`, isInvalid: false };
};

// Mốc nhắc cụ thể để người dùng xem trước
const getReminderInfo = (startStr: string, remindMinutesStr: string): string | null => {
  if (!startStr || !remindMinutesStr) return null;
  const mins = Number(remindMinutesStr);
  if (!mins || Number.isNaN(mins)) return null;
  const startDate = new Date(startStr);
  if (Number.isNaN(startDate.getTime())) return null;
  const remindDate = new Date(startDate.getTime() - mins * 60_000);
  const timeStr = remindDate.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const dateStr = remindDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `Chuông báo sẽ gửi lúc ${timeStr} ngày ${dateStr}`;
};

/** Nhóm trong form: tiêu đề nhỏ + nội dung, ngăn cách nhau bằng một đường kẻ mảnh. */
const Section: React.FC<{ title: string; hint?: string; first?: boolean; children: React.ReactNode }> = ({ title, hint, first, children }) => (
  <section className={cn('flex flex-col gap-3', !first && 'border-t border-divider pt-5')}>
    <div>
      <h3 className="text-[13px] font-semibold text-fg">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p>}
    </div>
    {children}
  </section>
);

/** Chọn một trong vài giá trị bằng một chạm (thay cho ô xổ xuống). */
function Segmented<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; color?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-fg-body">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.value)}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-[13px] transition',
                active
                  ? 'border-line-strong bg-raised font-medium text-fg'
                  : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg'
              )}
            >
              {o.color && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: o.color }} />}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Nút mở / đóng một nhóm tuỳ chọn. */
const Disclosure: React.FC<{ open: boolean; onToggle: () => void; label: string; summary?: string }> = ({ open, onToggle, label, summary }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className="flex w-full cursor-pointer items-center gap-2 rounded-control border border-dashed border-line px-3 py-2 text-left text-[13px] text-fg-muted transition hover:border-line-strong hover:text-fg"
  >
    <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', !open && '-rotate-90')} aria-hidden />
    <span className="font-medium">{label}</span>
    {!open && summary && <span className="min-w-0 flex-1 truncate text-xs text-fg-subtle">· {summary}</span>}
  </button>
);

const chip =
  'inline-flex h-7 cursor-pointer items-center rounded-chip border border-line bg-surface px-2.5 text-xs text-fg-muted transition ' +
  'hover:border-line-strong hover:text-fg active:scale-95';

export const TaskFormModal: React.FC<Props> = ({ task, onClose, onSubmit }) => {
  const isEdit = Boolean(task?.id);
  // Mở việc không được sửa (vd. Ban lãnh đạo xem việc của team): chỉ xem chi tiết
  const locked = isEdit && task?.can_edit === false;

  const [form, setForm] = useState({
    title:       task?.title ?? '',
    description: task?.description ?? '',
    status:      (task?.status ?? 'TODO') as TaskStatus,
    priority:    (task?.priority ?? 'NORMAL') as TaskPriority,
    start_at:    toDateTimeLocalValue(task?.start_at),
    end_at:      toDateTimeLocalValue(task?.end_at),
    due_at:      toDateTimeLocalValue(task?.due_at),
    location:    task?.location ?? '',
    note:        task?.note ?? '',
    target:      encodeTarget(task) as string,
    assignee:    task?.assignee_id ? String(task.assignee_id) : '',
    remind_before_minutes:
      task?.remind_before_minutes !== null && task?.remind_before_minutes !== undefined
        ? String(task.remind_before_minutes)
        : '',
    repeat_rule:  (task?.repeat_rule ?? '') as TaskRepeat | '',
    // "Lặp đến" chỉ cần ngày (YYYY-MM-DD theo giờ máy); backend tính tới hết ngày đó
    repeat_until: task?.repeat_until ? toDateTimeLocalValue(task.repeat_until).slice(0, 10) : '',
  });
  const [collaboratorIds, setCollaboratorIds] = useState<number[]>(
    task?.collaborators?.map((c) => c.user_id) ?? []
  );
  const [error, setError] = useState('');
  // Nhóm tuỳ chọn chỉ mở sẵn khi việc này đã có dữ liệu trong đó
  const [showSchedule, setShowSchedule] = useState(Boolean(task?.start_at || task?.end_at || task?.remind_before_minutes));
  const [showExtra, setShowExtra] = useState(Boolean(task?.post_id || task?.campaign_id || task?.location || task?.note));

  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const toggleCollaborator = (uid: number) =>
    setCollaboratorIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));

  // Người thực hiện: chỉ người giao việc hoặc quản lý được đổi (backend kiểm lại)
  const { user } = useAuth();
  const { users } = useUsers();
  const canReassign = !isEdit || task?.can_reassign !== false;
  const ownerId = task?.owner_id ?? user?.id;
  const assignable = users.filter((u) => u.approved && u.id !== ownerId);
  const collaboratorChoices = users.filter((u) => u.approved && u.id !== ownerId && String(u.id) !== form.assignee);

  // Chọn giờ bắt đầu mà chưa có kết thúc thì gợi ý kết thúc sau 1 giờ
  const handleStartAtChange = (val: string) => {
    setForm((p) => {
      const updated = { ...p, start_at: val };
      if (val && !p.end_at) {
        const start = new Date(val);
        if (!Number.isNaN(start.getTime())) updated.end_at = toDateTimeLocalValue(new Date(start.getTime() + 60 * 60_000));
      }
      return updated;
    });
  };

  const applyDuration = (minutes: number) => {
    if (!form.start_at) return;
    const startDate = new Date(form.start_at);
    if (Number.isNaN(startDate.getTime())) return;
    set('end_at', toDateTimeLocalValue(new Date(startDate.getTime() + minutes * 60_000)));
  };

  // Hạn chót chọn nhanh: luôn chốt cuối ngày (23:59)
  const setDueIn = (days: number | 'sunday' | null) => {
    if (days === null) return set('due_at', '');
    const base = new Date();
    const offset = days === 'sunday' ? (7 - base.getDay()) % 7 : days;
    set('due_at', toDateTimeLocalValue(endOfDay(addDays(base, offset))));
  };

  const durationInfo = getDurationInfo(form.start_at, form.end_at);
  const reminderPreview = getReminderInfo(form.start_at, form.remind_before_minutes);
  const hasStartTime = Boolean(form.start_at);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.title.trim()) return setError('Vui lòng nhập tiêu đề công việc.');
    if (form.start_at && form.end_at && form.end_at < form.start_at) {
      setShowSchedule(true);
      return setError('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    }
    if (form.remind_before_minutes && !form.start_at) {
      setShowSchedule(true);
      return setError('Cần đặt thời điểm bắt đầu để hệ thống có thể tính giờ gửi thông báo nhắc trước.');
    }
    if (form.repeat_rule && !form.due_at && !form.start_at) {
      return setError('Việc lặp lại cần có hạn chót hoặc giờ bắt đầu để biết lần sau rơi vào ngày nào.');
    }

    onSubmit({
      title:       form.title.trim(),
      description: form.description || null,
      status:      form.status,
      priority:    form.priority,
      // Mọi mốc thời gian đều quy về UTC ở đúng một chỗ
      start_at:    fromDateTimeLocalValue(form.start_at),
      end_at:      fromDateTimeLocalValue(form.end_at),
      due_at:      fromDateTimeLocalValue(form.due_at),
      location:    form.location || null,
      note:        form.note.trim() || null,
      ...decodeTarget(form.target),
      ...(canReassign ? { assignee_id: form.assignee ? Number(form.assignee) : null } : {}),
      collaborator_ids: collaboratorIds,
      remind_before_minutes: form.remind_before_minutes ? Number(form.remind_before_minutes) : null,
      repeat_rule:  form.repeat_rule || null,
      repeat_until: form.repeat_rule && form.repeat_until ? fromDateTimeLocalValue(`${form.repeat_until}T00:00`) : null,
    } as Partial<Task>);
  };

  const scheduleSummary = form.start_at ? 'Có giờ làm việc' : 'Chưa đặt';
  const extraSummary = [form.target && 'Gắn bài đăng / chiến dịch', form.location && 'Địa điểm', form.note && 'Ghi chú'].filter(Boolean).join(', ') || 'Chưa có';

  return (
    <Modal
      title={isEdit ? 'Chỉnh sửa công việc' : 'Thêm công việc mới'}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-9 cursor-pointer rounded-control border border-line bg-surface px-4 text-[13px] font-medium text-fg-muted transition hover:border-line-strong hover:bg-surface-alt hover:text-fg"
          >
            {locked ? 'Đóng' : 'Hủy'}
          </button>
          <button
            type="submit"
            form="task-form"
            hidden={locked}
            className="h-9 cursor-pointer rounded-control bg-brand px-5 text-[13px] font-semibold text-white transition hover:bg-brand-hover active:scale-[0.98]"
          >
            {isEdit ? 'Lưu thay đổi' : 'Tạo công việc'}
          </button>
        </>
      }
    >
      <form id="task-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-5 text-[13px]">
        <fieldset disabled={locked} className="contents">
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-control border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        {/* 1 · Nội dung */}
        <Section title="Nội dung" first>
          <Field label="Tiêu đề công việc" required>
            <input
              className={cn(inputClass, 'h-10 font-medium')}
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="VD: Dựng video teaser, Chốt kế hoạch tháng 12…"
              autoFocus
            />
          </Field>
          <Field label="Mô tả chi tiết">
            <textarea
              rows={3}
              className={textareaClass}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="Brief, kịch bản, tư liệu cần chuẩn bị hoặc yêu cầu cụ thể…"
            />
          </Field>
        </Section>

        {/* 2 · Tiến độ */}
        <Section title="Tiến độ">
          <Segmented
            label="Trạng thái"
            value={form.status}
            onChange={(v) => set('status', v)}
            options={TASK_STATUSES.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s], color: TASK_STATUS_COLOR[s] }))}
          />
          <Segmented
            label="Mức ưu tiên"
            value={form.priority}
            onChange={(v) => set('priority', v)}
            options={TASK_PRIORITIES.map((p) => ({ value: p, label: TASK_PRIORITY_LABEL[p], color: p === 'HIGH' ? '#d13b3b' : undefined }))}
          />
        </Section>

        {/* 3 · Ai làm */}
        <Section title="Ai làm">
          <Field
            label="Người thực hiện"
            hint={!canReassign ? 'Chỉ người giao việc hoặc quản lý được đổi.' : form.assignee ? 'Người được giao sẽ nhận thông báo và lời nhắc trước giờ bắt đầu.' : undefined}
          >
            <SelectInput
              value={form.assignee}
              onChange={(e) => {
                set('assignee', e.target.value);
                // Người thực hiện không đồng thời là người phối hợp
                setCollaboratorIds((prev) => prev.filter((id) => String(id) !== e.target.value));
              }}
              disabled={!canReassign}
            >
              <option value="">{isEdit && task?.owner && task.owner.id !== user?.id ? `${task.owner.name} tự làm` : 'Tôi tự làm'}</option>
              {assignable.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </SelectInput>
          </Field>

          {collaboratorChoices.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-fg-body" id="collab-label">Người phối hợp <span className="font-normal text-fg-subtle">(bấm để chọn)</span></span>
              <div role="group" aria-labelledby="collab-label" className="flex flex-wrap gap-1.5">
                {collaboratorChoices.map((u) => {
                  const selected = collaboratorIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleCollaborator(u.id)}
                      className={cn(
                        'h-8 cursor-pointer rounded-control border px-3 text-[13px] transition',
                        selected
                          ? 'border-brand bg-brand/10 font-medium text-brand-text'
                          : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg'
                      )}
                    >
                      {u.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Section>

        {/* 4 · Hạn */}
        <Section title="Hạn" hint="Hạn chót hiện ở cột “Hạn / lịch” và tính “Trễ N ngày” trong danh sách.">
          <Field label="Hạn chót">
            <DateTimePicker
              value={form.due_at}
              onChange={(v) => set('due_at', v)}
              defaultTime="23:59"
              placeholder="Chọn hạn chót"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Chọn nhanh hạn chót">
            <button type="button" className={chip} onClick={() => setDueIn(0)}>Hôm nay</button>
            <button type="button" className={chip} onClick={() => setDueIn(1)}>Ngày mai</button>
            <button type="button" className={chip} onClick={() => setDueIn('sunday')}>Cuối tuần</button>
            <button type="button" className={chip} onClick={() => setDueIn(7)}>Tuần sau</button>
            {form.due_at && <button type="button" className={cn(chip, 'hover:border-danger/40 hover:text-danger')} onClick={() => setDueIn(null)}>Xoá hạn</button>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Lặp lại" hint={form.repeat_rule ? 'Đánh dấu Xong thì tự tạo lần tiếp theo.' : undefined}>
              <SelectInput value={form.repeat_rule} onChange={(e) => set('repeat_rule', e.target.value)}>
                <option value="">Không lặp</option>
                {TASK_REPEATS.map((r) => <option key={r} value={r}>{TASK_REPEAT_LABEL[r]}</option>)}
              </SelectInput>
            </Field>
            {form.repeat_rule && (
              <Field label="Lặp đến ngày" hint="Bỏ trống = lặp mãi.">
                <DatePicker value={form.repeat_until} onChange={(v) => set('repeat_until', v)} placeholder="Không giới hạn" aria-label="Lặp đến ngày" />
              </Field>
            )}
          </div>

          <Disclosure open={showSchedule} onToggle={() => setShowSchedule((v) => !v)} label="Giờ làm việc & nhắc việc" summary={scheduleSummary} />
          {showSchedule && (
            <div className="flex flex-col gap-3 rounded-control border border-line bg-surface-alt/50 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Bắt đầu">
                  <DateTimePicker value={form.start_at} onChange={handleStartAtChange} placeholder="Chọn giờ bắt đầu" />
                </Field>
                <Field label="Kết thúc">
                  <DateTimePicker value={form.end_at} onChange={(v) => set('end_at', v)} placeholder="Chọn giờ kết thúc" />
                </Field>
              </div>

              {form.start_at && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-fg-subtle">Thời lượng nhanh:</span>
                  {[{ label: '+30p', mins: 30 }, { label: '+1h', mins: 60 }, { label: '+1,5h', mins: 90 }, { label: '+2h', mins: 120 }].map((p) => (
                    <button key={p.mins} type="button" className={chip} onClick={() => applyDuration(p.mins)}>{p.label}</button>
                  ))}
                  {durationInfo && (
                    <span className={cn('ml-auto inline-flex items-center gap-1 text-xs font-medium', durationInfo.isInvalid ? 'text-danger' : 'text-ok')}>
                      <Timer className="h-3.5 w-3.5" aria-hidden /> {durationInfo.text}
                    </span>
                  )}
                </div>
              )}

              <Field label="Nhắc trước giờ bắt đầu" hint={!hasStartTime ? 'Đặt giờ “Bắt đầu” để bật nhắc việc.' : undefined}>
                <SelectInput value={form.remind_before_minutes} onChange={(e) => set('remind_before_minutes', e.target.value)} disabled={!hasStartTime}>
                  {REMIND_OPTIONS.map((o) => (
                    <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
                  ))}
                </SelectInput>
              </Field>
              {hasStartTime && form.remind_before_minutes && reminderPreview && (
                <div className="flex items-center gap-2 text-xs text-info">
                  <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="font-medium">{reminderPreview}</span>
                </div>
              )}
            </div>
          )}
        </Section>

        {/* Thông tin thêm */}
        <section className="flex flex-col gap-3 border-t border-divider pt-5">
          <Disclosure open={showExtra} onToggle={() => setShowExtra((v) => !v)} label="Thông tin thêm" summary={extraSummary} />
          {showExtra && (
            <div className="flex flex-col gap-3">
              <Field label="Gắn với bài đăng / chiến dịch">
                <SelectInput value={form.target} onChange={(e) => set('target', e.target.value)}>
                  <TargetOptions emptyLabel="Không gắn (việc cá nhân)" />
                </SelectInput>
              </Field>
              <Field label="Địa điểm">
                <input className={inputClass} value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="VD: Studio tầng 3, địa điểm quay ngoại cảnh" />
              </Field>
              <Field label="Ghi chú / vướng mắc" hint="Hiện ngay dưới tiêu đề trong danh sách.">
                <input className={inputClass} value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="VD: Chờ duyệt kịch bản, thiếu tư liệu…" />
              </Field>
            </div>
          )}
        </section>
        </fieldset>
      </form>
    </Modal>
  );
};
