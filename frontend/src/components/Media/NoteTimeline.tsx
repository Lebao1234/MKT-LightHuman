import React, { useState } from 'react';
import { isManagerRole } from '../../constants/roles';
import { Clock, MessageSquare, Pencil, Send, Trash2 } from 'lucide-react';
import { MentionTextarea } from '../MentionTextarea';
import { useAuth } from '../../context/AuthContext';
import { confirmDialog, notify } from '../../lib/notify';
import {
  useDeleteTimelineNote,
  useMentionableUsers,
  useSaveTimelineNote,
  useTimelineNotes,
  type NoteTarget,
} from '../../hooks/useMedia';
import type { TimelineNote } from '../../types/media';

/* ==========================================================================
   GHI CHÚ TIMELINE (bài đăng / chiến dịch)
   --------------------------------------------------------------------------
   Kế thừa CustomerNoteTimeline cũ: gõ @Tên để tag đồng nghiệp, Enter để gửi.
   Khác bản cũ: sửa / xoá được ghi chú của chính mình, và máy chủ chỉ báo cho
   người MỚI được tag nên sửa một ghi chú không làm ai bị báo lại.
   ========================================================================== */

const linkRegex = /(https?:\/\/[^\s)]+)/g;

const renderContent = (text: string, names: string[]) => {
  // Bôi đậm @Tên của những người có thật trong team, biến link thành thẻ <a>
  const mentionPattern = names.length
    ? new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g')
    : null;

  const parts = mentionPattern ? text.split(mentionPattern) : [text];
  return parts.map((part, i) => {
    if (mentionPattern && names.some((n) => part === `@${n}`)) {
      return (
        <span key={i} className="mx-0.5 inline-block rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg">
          {part}
        </span>
      );
    }
    return (
      <React.Fragment key={i}>
        {part.split(linkRegex).map((chunk, j) =>
          /^https?:\/\//.test(chunk) ? (
            <a key={j} href={chunk} target="_blank" rel="noopener noreferrer" className="break-all text-brand-text hover:underline">
              {chunk}
            </a>
          ) : (
            chunk
          )
        )}
      </React.Fragment>
    );
  });
};

const NoteItem: React.FC<{
  note: TimelineNote;
  names: string[];
  canModify: boolean;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ note, names, canModify, onEdit, onDelete }) => (
  <div className="group relative">
    <div className="absolute -left-[26px] top-1.5 h-3 w-3 rounded-full border-2 border-brand bg-surface" />
    <div className="rounded-control border border-line bg-surface p-3.5 text-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-semibold text-fg">{note.writer?.name ?? 'Người dùng đã xoá'}</span>
        <div className="flex items-center gap-1">
          <span className="flex items-center gap-1 text-2xs text-fg-faint">
            <Clock className="h-3 w-3" />
            {new Date(note.created_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
            {note.updated_at !== note.created_at && ' · đã sửa'}
          </span>
          {canModify && (
            <span className="flex opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
              <button type="button" onClick={onEdit} aria-label="Sửa ghi chú" className="rounded p-1 text-fg-faint hover:bg-raised hover:text-fg">
                <Pencil className="h-3 w-3" />
              </button>
              <button type="button" onClick={onDelete} aria-label="Xoá ghi chú" className="rounded p-1 text-fg-faint hover:bg-danger/10 hover:text-danger">
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
      </div>
      <p className="whitespace-pre-wrap leading-relaxed text-fg-body">{renderContent(note.content, names)}</p>
    </div>
  </div>
);

export const NoteTimeline: React.FC<{ target: NoteTarget; className?: string }> = ({ target, className = '' }) => {
  const { user } = useAuth();
  const { data: notes = [], isLoading } = useTimelineNotes(target);
  const { data: team = [] } = useMentionableUsers();
  const saveNote = useSaveTimelineNote(target);
  const deleteNote = useDeleteTimelineNote(target);

  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);

  // Quản lý (admin, trưởng nhóm) sửa / xoá được ghi chú của người khác
  const isAdmin = isManagerRole(user?.role);
  const names = [...team.map((u) => u.name), user?.name].filter((n): n is string => Boolean(n));

  const submit = async () => {
    const text = content.trim();
    if (!text || saveNote.isPending) return;
    try {
      await saveNote.mutateAsync({ id: editingId ?? undefined, content: text });
      setContent('');
      setEditingId(null);
    } catch (err) {
      notify.error(err, 'Không lưu được ghi chú.');
    }
  };

  const remove = async (note: TimelineNote) => {
    if (!(await confirmDialog({ title: 'Xoá ghi chú này?', danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await deleteNote.mutateAsync(note.id);
      if (editingId === note.id) {
        setEditingId(null);
        setContent('');
      }
    } catch (err) {
      notify.error(err, 'Không xoá được ghi chú.');
    }
  };

  return (
    <section className={`flex h-[560px] flex-col rounded-card border border-line bg-surface p-5 ${className}`}>
      <h2 className="mb-4 flex shrink-0 items-center gap-2 border-b border-divider pb-3 text-sm font-semibold text-fg">
        <MessageSquare className="h-4 w-4" />
        Ghi chú & trao đổi
      </h2>

      <div className="custom-scrollbar mb-4 flex-1 overflow-y-auto pr-1">
        {isLoading ? (
          <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="skeleton h-16 w-full" />)}</div>
        ) : notes.length === 0 ? (
          <p className="py-12 text-center text-xs text-fg-faint">Chưa có ghi chú nào. Gõ @Tên để nhờ đồng nghiệp xem giúp.</p>
        ) : (
          <div className="relative ml-3 space-y-4 border-l border-line pl-5">
            {notes.map((note) => (
              <NoteItem
                key={note.id}
                note={note}
                names={names}
                canModify={isAdmin || note.writer_id === user?.id}
                onEdit={() => {
                  setEditingId(note.id);
                  setContent(note.content);
                }}
                onDelete={() => remove(note)}
              />
            ))}
          </div>
        )}
      </div>

      <form
        className="relative mt-auto shrink-0 border-t border-divider pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editingId && (
          <div className="mb-2 flex items-center justify-between text-2xs text-fg-subtle">
            <span>Đang sửa ghi chú</span>
            <button type="button" className="hover:text-fg" onClick={() => { setEditingId(null); setContent(''); }}>Huỷ sửa</button>
          </div>
        )}
        <MentionTextarea
          value={content}
          onChange={setContent}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Nhập ghi chú (gõ @Tên để tag đồng nghiệp)…"
          users={team}
          dropdownDirection="up"
        />
        <button
          type="submit"
          disabled={!content.trim() || saveNote.isPending}
          aria-label="Gửi ghi chú"
          className="absolute right-3 top-[26px] rounded-control bg-brand p-2 text-white transition hover:bg-brand-hover disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
        <p className="ml-1 mt-1.5 text-2xs text-fg-faint">@Tên để tag · Enter để gửi · Shift+Enter xuống dòng</p>
      </form>
    </section>
  );
};
