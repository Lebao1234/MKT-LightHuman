import React, { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '../../components/Layout/AppLayout';
import api from '../../services/api';
import type { Note } from '../../types';
import { decodeTarget } from '../../lib/target';
import { INITIAL_NOTES } from '../../constants/notes';
import { discardNoteImage } from '../../services/noteImages';
import { notify } from '../../lib/notify';
import {
  NotesToolbar,
  NoteCard,
  NoteEditorModal,
} from '../../components/Notes';

const NOTES_STORAGE_KEY = 'lh_personal_notes';

export const NotesPage: React.FC = () => {
  const [notes, setNotes] = useState<Note[]>(() => {
    // Key mới cho LightHuman: ghi chú CRM cũ (gắn khách hàng) không còn ý nghĩa.
    try {
      const saved = localStorage.getItem(NOTES_STORAGE_KEY);
      return saved ? JSON.parse(saved) : INITIAL_NOTES;
    } catch {
      return INITIAL_NOTES;
    }
  });


  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'notes' | 'archive'>('notes');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  useEffect(() => {
    // localStorage chỉ chứa được ~5MB; vượt hạn mức thì setItem ném
    // QuotaExceededError. Bắt lại để trang không sập — ghi chú vẫn còn trong state.
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch (err) {
      console.error('Không lưu được ghi chú vào localStorage:', err);
    }
  }, [notes]);

  const handleOpenAddModal = () => {
    setEditingNote(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (note: Note) => {
    setEditingNote(note);
    setIsModalOpen(true);
  };

  const handleToggleCheckItem = (noteId: string, itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotes((prev) =>
      prev.map((note) => {
        if (note.id !== noteId || !note.checklist) return note;
        return {
          ...note,
          checklist: note.checklist.map((item) =>
            item.id === itemId ? { ...item, done: !item.done } : item
          ),
        };
      })
    );
  };

  const handleSaveNote = (noteData: {
    title: string;
    content?: string;
    imageUrl?: string;
    target?: string | null;
    targetName?: string | null;
    labels: string[];
    checklist?: Note['checklist'];
  }) => {
    if (editingNote) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === editingNote.id
            ? {
                ...n,
                ...noteData,
              }
            : n
        )
      );
    } else {
      const newNote: Note = {
        id: Date.now().toString(),
        ...noteData,
        createdAt: new Date().toISOString(),
      };
      setNotes((prev) => [newNote, ...prev]);
    }

    setIsModalOpen(false);
  };

  const handleDeleteNote = (id: string) => {
    discardNoteImage(notes.find((n) => n.id === id)?.imageUrl);
    setNotes((prev) => prev.filter((n) => n.id !== id));
    setIsModalOpen(false);
  };

  const handleToggleArchive = (note: Note, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotes((prev) =>
      prev.map((n) => (n.id === note.id ? { ...n, archived: !n.archived } : n))
    );
  };

  const handleSyncToTimeline = async (note: Note, e: React.MouseEvent) => {
    e.stopPropagation();
    const ids = note.target ? decodeTarget(note.target) : null;
    if (!ids || (!ids.post_id && !ids.campaign_id)) return;

    try {
      let fullContent = `[Ghi chú]: ${note.title}\n\n`;
      if (note.content) fullContent += `${note.content}\n`;
      if (note.checklist && note.checklist.length > 0) {
        fullContent += '\nChecklist:\n' + note.checklist.map((c) => `${c.done ? '✓' : '□'} ${c.text}`).join('\n');
      }

      await api.post('/notes', {
        ...(ids.post_id ? { post_id: ids.post_id } : { campaign_id: ids.campaign_id }),
        content: fullContent.trim(),
      });

      setNotes((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, isSyncedToExchange: true } : n))
      );

      setSyncFeedback(`Đã đẩy ghi chú vào dòng thời gian của “${note.targetName ?? 'đối tượng'}”.`);
      setTimeout(() => setSyncFeedback(null), 3000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      console.error('Lỗi đồng bộ ghi chú:', err);
      notify.error(err, 'Không thể đồng bộ vào dòng thời gian ghi chú.');
    }
  };

  const filteredNotes = useMemo(() => {
    return notes.filter((note) => {
      const isArchived = Boolean(note.archived);
      if (activeView === 'notes' && isArchived) return false;
      if (activeView === 'archive' && !isArchived) return false;

      if (selectedLabel && !note.labels.includes(selectedLabel)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = note.title.toLowerCase().includes(q);
        const matchContent = note.content?.toLowerCase().includes(q);
        const matchTarget = note.targetName?.toLowerCase().includes(q);
        const matchChecklist = note.checklist?.some((c) => c.text.toLowerCase().includes(q));
        if (!matchTitle && !matchContent && !matchTarget && !matchChecklist) return false;
      }

      return true;
    });
  }, [notes, activeView, selectedLabel, searchQuery]);

  return (
    <AppLayout>
      <div className="flex flex-col gap-3.5 pb-8">
        {/* Toolbar điều khiển */}
        <NotesToolbar
          totalNotes={filteredNotes.length}
          activeView={activeView}
          onViewChange={setActiveView}
          layoutMode={layoutMode}
          onLayoutModeChange={setLayoutMode}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedLabel={selectedLabel}
          onSelectLabel={setSelectedLabel}
          onOpenAddModal={handleOpenAddModal}
          syncFeedback={syncFeedback}
        />

        {/* Nội dung ghi chú: dạng lưới hoặc danh sách */}
        {filteredNotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-line bg-surface py-14 text-center dark:border-line dark:bg-surface">
            <p className="text-[13px] font-medium text-fg">
              {activeView === 'archive' ? 'Thư mục lưu trữ trống' : 'Chưa có ghi chú nào'}
            </p>
            <p className="text-xs text-fg-subtle">
              Bấm “Thêm ghi chú” để ghi chép biên bản hoặc danh mục công việc.
            </p>
          </div>
        ) : layoutMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredNotes.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                layoutMode="grid"
                onEdit={handleOpenEditModal}
                onToggleArchive={handleToggleArchive}
                onSyncTimeline={handleSyncToTimeline}
                onToggleCheckItem={handleToggleCheckItem}
              />
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-line bg-surface dark:border-line dark:bg-surface">
            {filteredNotes.map((note, index) => (
              <NoteCard
                key={note.id}
                note={note}
                layoutMode="list"
                index={index}
                onEdit={handleOpenEditModal}
                onToggleArchive={handleToggleArchive}
                onSyncTimeline={handleSyncToTimeline}
                onToggleCheckItem={handleToggleCheckItem}
              />
            ))}
          </div>
        )}

        {/* Modal thêm/sửa ghi chú */}
        <NoteEditorModal
          isOpen={isModalOpen}
          note={editingNote}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveNote}
          onDelete={handleDeleteNote}
        />
      </div>
    </AppLayout>
  );
};

export default NotesPage;
