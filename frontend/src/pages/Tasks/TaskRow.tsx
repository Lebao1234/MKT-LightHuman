import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, ChevronDown, Circle, CircleDashed, Eye, Flame, Link2, MapPin, Pencil, Repeat, Trash2, XCircle } from 'lucide-react';
import { Avatar } from '../../components/Media/MediaUi';
import { TableContainer, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { BulkActionBar, SelectAllCheckbox, SelectCheckbox } from '../../components/Table/BulkSelect';
import { useRowSelection, type RowSelection } from '../../hooks/useRowSelection';
import { useBulkDelete } from '../../hooks/useBulkDelete';
import { useAuth } from '../../context/AuthContext';
import { useTaskMutations } from '../../hooks/useTasks';
import { cn } from '../../lib/cn';
import { confirmDialog, notify } from '../../lib/notify';
import {
  Task,
  TaskStatus,
  TASK_STATUSES,
  TASK_STATUS_COLOR,
  TASK_STATUS_LABEL,
  taskTargetLabel,
  taskDoer,
  TASK_REPEAT_LABEL,
} from '../../types/task';
import { formatDate, formatTime, startOfDay } from '../../utils/datetime';

/* ==========================================================================
   BẢNG CÔNG VIỆC
   --------------------------------------------------------------------------
   Một dòng trả lời đủ năm câu hỏi, mỗi câu một cột có tiêu đề:
     Việc gì? (tiêu đề + việc gắn với + ghi chú) · Ai làm? · Hạn khi nào? (kèm
     "Trễ 3 ngày" / "Hôm nay") · Đang ở đâu? (đổi trạng thái ngay trên dòng) ·
     Có gấp không?
   Không kẻ sọc nền: mỗi dòng chỉ đổi nền khi rê chuột. Dòng trễ hạn có vạch đỏ
   bên trái nên quét một lượt là thấy. Nút Sửa / Xoá hiện khi rê chuột hoặc khi
   tab vào dòng; trên màn cảm ứng (không có hover) luôn hiện.
   ========================================================================== */

const DAY_MS = 86_400_000;

const dayDiff = (iso: string): number =>
  Math.round((startOfDay(new Date(iso)).getTime() - startOfDay().getTime()) / DAY_MS);

type Tone = 'danger' | 'warn' | 'muted';

interface DueInfo {
  date: string;
  /** Giờ làm việc (nếu việc có lịch bắt đầu) */
  time: string;
  /** "Trễ 3 ngày", "Hôm nay"… chỉ cho việc còn mở */
  rel: { text: string; tone: Tone } | null;
  late: boolean;
}

const dueInfo = (task: Task, closed: boolean): DueInfo | null => {
  const base = task.due_at ?? task.start_at ?? task.end_at;
  if (!base) return null;

  let time = '';
  if (task.start_at) {
    time = formatTime(task.start_at) + (task.end_at ? ` – ${formatTime(task.end_at)}` : '');
    // Lịch làm việc rơi vào ngày khác với hạn chót thì ghi rõ ngày
    if (task.due_at && dayDiff(task.start_at) !== dayDiff(task.due_at)) time = `Lịch ${formatDate(task.start_at)} · ${time}`;
  }

  if (closed) return { date: formatDate(base), time, rel: null, late: false };

  const d = dayDiff(base);
  let rel: DueInfo['rel'] = null;
  if (d < 0) rel = { text: `Trễ ${-d} ngày`, tone: 'danger' };
  else if (d === 0) rel = { text: 'Hôm nay', tone: 'warn' };
  else if (d === 1) rel = { text: 'Ngày mai', tone: 'muted' };
  else if (d <= 7) rel = { text: `Còn ${d} ngày`, tone: 'muted' };

  return { date: formatDate(base), time, rel, late: d < 0 };
};

const REL_TONE: Record<Tone, string> = {
  danger: 'border-danger/30 bg-danger/10 text-danger',
  warn: 'border-warn/30 bg-warn/10 text-warn',
  muted: 'border-line bg-surface-alt text-fg-subtle',
};

const STATUS_ICON: Record<TaskStatus, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  TODO: Circle,
  IN_PROGRESS: CircleDashed,
  REVIEW: Eye,
  DONE: CheckCircle2,
  CANCELLED: XCircle,
};

/**
 * Chip trạng thái: nền nhạt + chữ cùng màu + biểu tượng riêng cho từng trạng
 * thái, nên đọc được ngay cả khi không phân biệt màu. "Chưa làm" giữ màu chữ
 * trung tính vì xám nhạt trên nền sáng không đủ tương phản.
 */
const TaskStatusChip: React.FC<{ status: TaskStatus; interactive?: boolean }> = ({ status, interactive }) => {
  const color = TASK_STATUS_COLOR[status];
  const Icon = STATUS_ICON[status];
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border pl-2 text-[12px] font-medium',
        interactive ? 'pr-1.5' : 'pr-2.5',
        status === 'TODO' && 'text-fg-muted'
      )}
      style={{
        backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
        borderColor: `color-mix(in srgb, ${color} 35%, transparent)`,
        color: status === 'TODO' ? undefined : color,
      }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
      {TASK_STATUS_LABEL[status]}
      {interactive && <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60 transition group-hover/status:opacity-100" aria-hidden />}
    </span>
  );
};

const MenuIcon: React.FC<{ status: TaskStatus }> = ({ status }) => {
  const Icon = STATUS_ICON[status];
  return (
    <span className={cn('inline-flex shrink-0', status === 'TODO' && 'text-fg-muted')} style={status === 'TODO' ? undefined : { color: TASK_STATUS_COLOR[status] }}>
      <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
    </span>
  );
};

/** Chip trạng thái bấm được: mở danh sách để đổi trạng thái ngay trên dòng. */
const StatusMenu: React.FC<{ status: TaskStatus; editable: boolean; onChange: (s: TaskStatus) => void }> = ({ status, editable, onChange }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  if (!editable) return <TaskStatusChip status={status} />;

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open) return setOpen(false);
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    // Hết chỗ phía dưới thì mở lên trên
    const flip = r.bottom + 190 > window.innerHeight;
    setPos(flip ? { bottom: window.innerHeight - r.top + 4, left: r.left } : { top: r.bottom + 4, left: r.left });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Đổi trạng thái"
        aria-label={`Trạng thái: ${TASK_STATUS_LABEL[status]}. Bấm để đổi`}
        className="group/status inline-flex cursor-pointer rounded-full transition hover:brightness-95"
      >
        <TaskStatusChip status={status} interactive />
      </button>
      {open && pos && createPortal(
        <ul
          ref={menuRef}
          role="listbox"
          aria-label="Đổi trạng thái"
          style={{ position: 'fixed', ...pos }}
          className="z-[60] min-w-[168px] rounded-control border border-line bg-surface p-1 shadow-xl animate-fade-in"
        >
          {TASK_STATUSES.map((s) => (
            <li key={s} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={s === status}
                onClick={(e) => { e.stopPropagation(); setOpen(false); if (s !== status) onChange(s); }}
                className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-chip px-2.5 text-left text-[13px] text-fg-body transition hover:bg-raised hover:text-fg"
              >
                <MenuIcon status={s} />
                <span className="flex-1">{TASK_STATUS_LABEL[s]}</span>
                {s === status && <Check className="h-3.5 w-3.5 text-fg-subtle" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>,
        document.body
      )}
    </>
  );
};

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

const TaskTableRow: React.FC<{ task: Task; onOpen: (task: Task) => void; selection: RowSelection }> = ({ task, onOpen, selection }) => {
  const { updateTask, deleteTask } = useTaskMutations();
  const { user } = useAuth();

  const closed = task.status === 'DONE' || task.status === 'CANCELLED';
  const due = dueInfo(task, closed);
  const doer = taskDoer(task);
  const isMine = doer?.id === user?.id;
  const assignedBy = task.owner && doer && task.owner.id !== doer.id ? task.owner : null;
  const target = taskTargetLabel(task);
  const canEdit = task.can_edit !== false;
  const collaborators = task.collaborators ?? [];

  const setStatus = (status: TaskStatus) =>
    updateTask.mutate({ id: task.id, status }, { onError: (err) => notify.error(err, 'Không đổi được trạng thái.') });

  const remove = async () => {
    if (!(await confirmDialog({ title: `Xoá công việc "${task.title}"?`, danger: true }))) return;
    deleteTask.mutate(task.id, { onError: (err) => notify.error(err, 'Không xoá được công việc.') });
  };

  return (
    <TableRow
      onClick={() => onOpen(task)}
      data-state={selection.isSelected(task.id) ? 'selected' : undefined}
      className={cn('cursor-pointer', due?.late && 'shadow-[inset_3px_0_0_0_var(--color-danger)]')}
    >
      {/* Chọn để xoá hàng loạt */}
      <TableCell className="w-9 pr-0" onClick={stop}>
        <SelectCheckbox
          checked={selection.isSelected(task.id)}
          onChange={() => selection.toggle(task.id)}
          disabled={task.can_delete === false}
          label={`Chọn công việc: ${task.title}`}
        />
      </TableCell>
      {/* Việc gì */}
      <TableCell className="min-w-0 max-w-[520px] pl-3 md:min-w-[240px]">
        <button
          type="button"
          onClick={(e) => { stop(e); onOpen(task); }}
          className={cn(
            'block max-w-full cursor-pointer whitespace-normal break-words text-left text-[13px] font-medium transition hover:text-brand-text md:truncate md:whitespace-nowrap',
            closed ? 'text-fg-subtle' : 'text-fg',
            task.status === 'DONE' && 'line-through decoration-fg-faint'
          )}
          title={task.title}
        >
          {task.repeat_rule && (
            <Repeat className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-brand-text" aria-label={`Lặp lại: ${TASK_REPEAT_LABEL[task.repeat_rule]}`} />
          )}
          {task.title}
        </button>

        {(target || task.note || task.location) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-subtle">
            {target && (
              <span className="inline-flex max-w-[240px] items-center gap-1 truncate" title={`Gắn với: ${target}`}>
                <Link2 className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{target}</span>
              </span>
            )}
            {task.location && (
              <span className="inline-flex max-w-[180px] items-center gap-1 truncate">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{task.location}</span>
              </span>
            )}
            {task.note && <span className="max-w-[320px] truncate italic" title={task.note}>{task.note}</span>}
          </div>
        )}

        {/* Màn hẹp: gộp trạng thái + hạn + người làm xuống dưới tiêu đề (cột riêng không đủ chỗ) */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-fg-subtle md:hidden" onClick={stop}>
          <StatusMenu status={task.status} editable={canEdit} onChange={setStatus} />
          {due && <span className={cn('tnum', due.rel?.tone === 'danger' && 'font-medium text-danger')}>{due.rel?.tone === 'danger' ? due.rel.text : due.date}</span>}
          {doer && <span>{isMine ? 'Tôi' : doer.name}</span>}
        </div>
      </TableCell>

      {/* Ai làm */}
      <TableCell className="hidden w-[190px] md:table-cell">
        {doer ? (
          <div className="flex items-center gap-2">
            <Avatar name={doer.name ?? '?'} src={doer.avatar_url} size={26} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13px] text-fg-body" title={doer.name ?? undefined}>
                {isMine ? 'Tôi' : doer.name}
              </div>
              {assignedBy ? (
                <div className="truncate text-xs text-fg-subtle">Giao bởi {assignedBy.id === user?.id ? 'tôi' : assignedBy.name}</div>
              ) : collaborators.length > 0 ? (
                <div className="truncate text-xs text-fg-subtle" title={collaborators.map((c) => c.user.name).join(', ')}>
                  +{collaborators.length} phối hợp
                </div>
              ) : null}
            </div>
          </div>
        ) : <span className="text-fg-faint">—</span>}
      </TableCell>

      {/* Hạn khi nào */}
      <TableCell className="hidden w-[160px] md:table-cell">
        {due ? (
          <div className="flex flex-col items-start gap-1">
            <span className="tnum whitespace-nowrap text-[13px] text-fg-body">{due.date}</span>
            {due.time && <span className="tnum whitespace-nowrap text-xs text-fg-subtle">{due.time}</span>}
            {due.rel && (
              <span className={cn('inline-flex h-5 items-center rounded-chip border px-1.5 text-xs font-medium', REL_TONE[due.rel.tone])}>
                {due.rel.text}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs italic text-fg-faint">Chưa xếp lịch</span>
        )}
      </TableCell>

      {/* Đang ở đâu */}
      <TableCell className="hidden w-[160px] md:table-cell" onClick={stop}>
        <StatusMenu status={task.status} editable={canEdit} onChange={setStatus} />
      </TableCell>

      {/* Có gấp không */}
      <TableCell className="hidden w-[80px] md:table-cell">
        {task.priority === 'HIGH' && !closed ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-danger">
            <Flame className="h-3.5 w-3.5" aria-hidden /> Cao
          </span>
        ) : task.priority === 'LOW' ? (
          <span className="text-xs text-fg-subtle">Thấp</span>
        ) : (
          <span className="text-fg-faint" aria-label="Ưu tiên bình thường">—</span>
        )}
      </TableCell>

      {/* Thao tác — hiện khi rê chuột / tab vào dòng; màn cảm ứng luôn hiện */}
      <TableCell className="w-12 pl-0 md:w-[84px]" onClick={stop}>
        <div className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          {canEdit && (
            <button
              type="button"
              onClick={() => onOpen(task)}
              aria-label={`Sửa công việc: ${task.title}`}
              title="Sửa"
              className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-raised hover:text-fg md:flex"
            >
              <Pencil className="h-4 w-4" />
            </button>
          )}
          {task.can_delete !== false && (
            <button
              type="button"
              onClick={remove}
              aria-label={`Xoá công việc: ${task.title}`}
              title="Xoá"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition hover:bg-danger/10 hover:text-danger"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
};

const isClosed = (t: Task) => t.status === 'DONE' || t.status === 'CANCELLED';

/**
 * Bảng công việc — dùng chung cho Danh sách, Việc của tôi và Báo cáo.
 *
 * Việc đã xong / đã huỷ gom vào một dòng "Đã xong · N việc" (đóng sẵn) nằm dưới
 * việc còn mở. Trước đây 56 việc đã xong chiếm hết màn hình đầu và đẩy việc cần
 * làm xuống cuối danh sách. Nếu không còn việc mở nào (hoặc đang lọc riêng việc
 * đã xong) thì mở sẵn.
 */
export const TaskTable: React.FC<{ tasks: Task[]; onOpen: (task: Task) => void; collapseClosed?: boolean }> = ({ tasks, onOpen, collapseClosed = true }) => {
  const open = collapseClosed ? tasks.filter((t) => !isClosed(t)) : tasks;
  const closed = collapseClosed ? tasks.filter(isClosed) : [];
  const [showClosed, setShowClosed] = useState(false);
  const expanded = showClosed || open.length === 0;

  // Chỉ chọn được những việc đang hiển thị và mình có quyền xoá.
  const visible = expanded ? [...open, ...closed] : open;
  const deletableIds = visible.filter((t) => t.can_delete !== false).map((t) => t.id);
  const selection = useRowSelection(deletableIds);
  const bulkDelete = useBulkDelete({
    path: '/tasks/bulk-delete',
    noun: 'công việc',
    invalidate: ['tasks', 'taskSummary'],
  });

  return (
  <div className="flex flex-col gap-3">
  <BulkActionBar
    count={selection.selectedIds.length}
    noun="công việc"
    busy={bulkDelete.isPending}
    onClear={selection.clear}
    onDelete={async () => { if (await bulkDelete.run(selection.selectedIds)) selection.clear(); }}
  />
  <TableContainer>
    <Table className="[--table-edge:10px] md:[--table-edge:16px]">
      <TableHeader>
        <TableRow className="bg-surface-alt">
          <TableHead className="w-9 pr-0"><SelectAllCheckbox selection={selection} disabled={deletableIds.length === 0} /></TableHead>
          <TableHead className="pl-3">Công việc</TableHead>
          <TableHead className="hidden md:table-cell">Người thực hiện</TableHead>
          <TableHead className="hidden md:table-cell">Hạn / lịch</TableHead>
          <TableHead className="hidden md:table-cell">Trạng thái</TableHead>
          <TableHead className="hidden md:table-cell">Ưu tiên</TableHead>
          <TableHead className="w-12 pl-0 md:w-[84px]"><span className="sr-only">Thao tác</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {open.map((t) => <TaskTableRow key={t.id} task={t} onOpen={onOpen} selection={selection} />)}
        {open.length > 0 && closed.length > 0 && (
          <TableRow className="cursor-pointer bg-surface-alt/60" onClick={() => setShowClosed((v) => !v)}>
            <TableCell colSpan={7} className="py-2">
              <button
                type="button"
                aria-expanded={showClosed}
                onClick={(e) => { stop(e); setShowClosed((v) => !v); }}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-fg-muted transition hover:text-fg"
              >
                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !showClosed && '-rotate-90')} aria-hidden />
                {showClosed ? 'Ẩn' : 'Hiện'} việc đã xong / đã huỷ · {closed.length} việc
              </button>
            </TableCell>
          </TableRow>
        )}
        {expanded && closed.map((t) => <TaskTableRow key={t.id} task={t} onOpen={onOpen} selection={selection} />)}
      </TableBody>
    </Table>
  </TableContainer>
  </div>
  );
};

/** Bảng kèm trạng thái đang tải / rỗng. */
export const TaskListBox: React.FC<{
  tasks: Task[];
  loading?: boolean;
  onOpen: (task: Task) => void;
  emptyTitle?: string;
  emptyText?: string;
}> = ({ tasks, loading, onOpen, emptyTitle = 'Chưa có công việc nào', emptyText = 'Bấm “Thêm công việc” để ghi việc đầu tiên.' }) => {
  if (loading && tasks.length === 0) {
    return (
      <div className="flex flex-col gap-px overflow-hidden rounded-card border border-line bg-surface p-3" aria-busy="true">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton my-1 h-10 w-full" />)}
      </div>
    );
  }
  if (tasks.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1.5 rounded-card border border-line bg-surface px-4 py-14 text-center">
        <p className="text-[13px] font-medium text-fg">{emptyTitle}</p>
        <p className="text-xs text-fg-subtle">{emptyText}</p>
      </div>
    );
  }
  return <TaskTable tasks={tasks} onOpen={onOpen} />;
};
