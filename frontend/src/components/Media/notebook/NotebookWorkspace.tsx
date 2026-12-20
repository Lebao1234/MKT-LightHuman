import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReadOnly } from '../../../hooks/useReadOnly';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  ExternalLink,
  Eye,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Plus,
  Quote,
  Redo2,
  RefreshCw,
  Strikethrough,
  Underline,
  Undo2,
  Unlink,
  Wand2,
} from 'lucide-react';
import { notify } from '../../../lib/notify';
import { primaryButton, toolbarButton } from '../../../constants/ui';
import {
  channelDocumentKey,
  saveChannelDocument,
  syncChannelDocument,
  useNotebookSyncPreview,
  type ChannelDocument,
  type ChannelDocumentMeta,
  type NotebookSyncItem,
  type NotebookSyncStatus,
} from '../../../hooks/usePostNotebook';
import { parseNotebook, syncablePosts, vnDateLabel, type ParsedNotebook, type ParsedPost } from '../../../lib/postNotebook';
import { PLATFORM_LABEL, POST_TYPE_LABEL, type Channel } from '../../../types/media';
import { docBlocks, PostNotebook } from './notebookExtension';

/* ==========================================================================
   KHÔNG GIAN SOẠN SỔ BÀI ĐĂNG (một kênh × một tháng)
   --------------------------------------------------------------------------
   Trái: trang giấy soạn thảo kiểu Word (Tiptap), tự lưu sau khi ngừng gõ.
   Phải: các bài nhận ra trong văn bản + trạng thái đồng bộ sang Bài đăng.
   Component được dựng lại (key) khi đổi kênh / tháng nên mọi state ở đây
   chỉ thuộc về một văn bản.
   ========================================================================== */

const SAVE_DELAY = 1200;
const pad = (n: number) => String(n).padStart(2, '0');

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

const paragraph = (text: string): JSONContent =>
  text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };

const periodLabel = (year: number, month: number) => {
  const now = new Date();
  const isCurrent = now.getFullYear() === year && now.getMonth() + 1 === month;
  const lastDay = new Date(year, month, 0).getDate();
  const end = isCurrent ? now.getDate() : lastDay;
  return `01/${pad(month)}/${year} - ${pad(end)}/${pad(month)}/${year}`;
};

/** Văn bản mới: tiêu đề báo cáo + một bài mẫu để thấy ngay cách viết. */
const templateFor = (channel: Channel, year: number, month: number): JSONContent => {
  const kind = channel.platform === 'FACEBOOK' ? 'FANPAGE' : PLATFORM_LABEL[channel.platform].toUpperCase();
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: `BÁO CÁO BÀI ĐĂNG ${kind}: ${channel.name.toUpperCase()}` }] },
      paragraph(`Thời gian: ${periodLabel(year, month)}`),
      paragraph('Tổng: 0 bài'),
      paragraph('Ngày đăng: '),
      paragraph('Nội dung: '),
      paragraph('Link: '),
    ],
  };
};

const nowStamp = (year: number, month: number) => {
  const now = new Date();
  if (now.getFullYear() !== year || now.getMonth() + 1 !== month) return `dd/${pad(month)}/${year}`;
  return `${pad(now.getDate())}/${pad(month)}/${year} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

const timeLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === today.toDateString() ? hm : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
};

const useDebounced = <T,>(value: T, delay: number): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
};

// ─── THANH CÔNG CỤ ────────────────────────────────────────────────────────────

const ToolButton: React.FC<{
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, active, disabled, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active}
    disabled={disabled}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition disabled:cursor-default disabled:opacity-35 ${
      active ? 'bg-brand-soft text-brand-text' : 'text-fg-muted hover:bg-surface-alt hover:text-fg'
    }`}
  >
    {children}
  </button>
);

const Divider = () => <span className="mx-1 h-5 w-px bg-line" aria-hidden />;

const NotebookToolbar: React.FC<{ editor: Editor; onAddPost: () => void; saveSlot: React.ReactNode }> = ({ editor, onAddPost, saveSlot }) => {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const c = () => editor.chain().focus();

  const openLink = () => {
    setHref(s.href || 'https://');
    setLinkOpen(true);
  };
  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const value = href.trim();
    if (!value || value === 'https://') c().extendMarkRange('link').unsetLink().run();
    else c().extendMarkRange('link').setLink({ href: /^https?:\/\//i.test(value) ? value : `https://${value}` }).run();
    setLinkOpen(false);
  };

  return (
    <div className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5">
        <ToolButton label="Hoàn tác (Ctrl+Z)" disabled={!s.canUndo} onClick={() => c().undo().run()}><Undo2 className="h-4 w-4" /></ToolButton>
        <ToolButton label="Làm lại (Ctrl+Y)" disabled={!s.canRedo} onClick={() => c().redo().run()}><Redo2 className="h-4 w-4" /></ToolButton>
        <Divider />
        <ToolButton label="Tiêu đề lớn" active={s.h1} onClick={() => c().toggleHeading({ level: 1 }).run()}><Heading1 className="h-4 w-4" /></ToolButton>
        <ToolButton label="Tiêu đề" active={s.h2} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /></ToolButton>
        <Divider />
        <ToolButton label="In đậm (Ctrl+B)" active={s.bold} onClick={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></ToolButton>
        <ToolButton label="In nghiêng (Ctrl+I)" active={s.italic} onClick={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></ToolButton>
        <ToolButton label="Gạch chân (Ctrl+U)" active={s.underline} onClick={() => c().toggleUnderline().run()}><Underline className="h-4 w-4" /></ToolButton>
        <ToolButton label="Gạch ngang" active={s.strike} onClick={() => c().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></ToolButton>
        <Divider />
        <ToolButton label="Danh sách" active={s.bullet} onClick={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></ToolButton>
        <ToolButton label="Danh sách đánh số" active={s.ordered} onClick={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></ToolButton>
        <ToolButton label="Trích dẫn" active={s.quote} onClick={() => c().toggleBlockquote().run()}><Quote className="h-4 w-4" /></ToolButton>
        <ToolButton label="Gắn link" active={s.link} onClick={openLink}><Link2 className="h-4 w-4" /></ToolButton>
        {s.link && (
          <ToolButton label="Bỏ link" onClick={() => c().extendMarkRange('link').unsetLink().run()}><Unlink className="h-4 w-4" /></ToolButton>
        )}
        <Divider />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onAddPost}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-brand-text transition hover:bg-brand-soft"
        >
          <Plus className="h-4 w-4" /> Thêm bài
        </button>
        <div className="ml-auto pl-2">{saveSlot}</div>
      </div>
      {linkOpen && (
        <form onSubmit={applyLink} className="flex items-center gap-2 border-t border-line px-3 py-2">
          <Link2 className="h-4 w-4 shrink-0 text-fg-subtle" />
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setLinkOpen(false)}
            placeholder="https://…"
            className="h-8 min-w-0 flex-1 rounded-control border border-line-input bg-surface px-2.5 text-[13px] text-fg outline-none focus:border-brand"
          />
          <button type="submit" className={primaryButton}>Áp dụng</button>
          <button type="button" className={toolbarButton} onClick={() => setLinkOpen(false)}>Huỷ</button>
        </form>
      )}
    </div>
  );
};

// ─── CỘT BÊN PHẢI ─────────────────────────────────────────────────────────────

const STATUS_CHIP: Record<NotebookSyncStatus | 'local', { label: string; className: string }> = {
  create:    { label: 'Mới',            className: 'bg-brand-soft text-brand-text' },
  update:    { label: 'Sẽ cập nhật',    className: 'bg-warn/12 text-warn' },
  same:      { label: 'Đã đồng bộ',     className: 'bg-ok/12 text-ok' },
  forbidden: { label: 'Không có quyền', className: 'bg-danger/10 text-danger' },
  duplicate: { label: 'Trùng link',     className: 'bg-danger/10 text-danger' },
  local:     { label: 'Chưa đồng bộ',   className: 'bg-surface-alt text-fg-subtle' },
};

const Stat: React.FC<{ value: number; label: string; tone: string }> = ({ value, label, tone }) => (
  <div className="rounded-lg bg-surface-alt/70 px-2 py-1.5 text-center">
    <div className={`tnum text-[15px] font-semibold ${value > 0 ? tone : 'text-fg-faint'}`}>{value}</div>
    <div className="text-[10.5px] leading-tight text-fg-subtle">{label}</div>
  </div>
);

const PostCard: React.FC<{
  post: ParsedPost;
  status: NotebookSyncStatus | 'local';
  postId: number | null;
  active: boolean;
  onFocus: () => void;
}> = ({ post, status, postId, active, onFocus }) => {
  const chip = STATUS_CHIP[status];
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active]);
  return (
    <li
      ref={ref}
      role="button"
      tabIndex={0}
      onClick={onFocus}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onFocus())}
      className={`group cursor-pointer rounded-xl border p-3 transition ${
        active ? 'border-brand-text/50 bg-brand-soft/60 shadow-sm' : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="tnum font-semibold text-fg">#{post.index}</span>
        <span className="tnum text-fg-subtle">{post.publishedAt ? vnDateLabel(post.publishedAt, true) : '—'}</span>
        {post.type && <span className="rounded bg-surface-alt px-1.5 py-px text-[10.5px] text-fg-muted">{POST_TYPE_LABEL[post.type]}</span>}
        <span className={`ml-auto rounded-full px-2 py-px text-[10.5px] font-medium ${chip.className}`}>{chip.label}</span>
      </div>
      <p className={`mt-1.5 line-clamp-2 text-[13px] leading-snug ${post.content ? 'text-fg-body' : 'italic text-fg-faint'}`}>
        {post.content || 'Chưa có nội dung'}
      </p>
      {post.warnings.length > 0 && (
        <p className="mt-1.5 flex items-start gap-1 text-[11px] text-warn">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" /> {post.warnings.join(' · ')}
        </p>
      )}
      {(postId || post.url) && (
        <div className="mt-2 flex items-center gap-3 text-[11px]">
          {postId && (
            <Link to={`/media/posts/${postId}`} onClick={(e) => e.stopPropagation()} className="font-medium text-brand-text hover:underline">
              Mở bài đăng
            </Link>
          )}
          {post.url && /^https?:\/\//i.test(post.url) && (
            <a href={post.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-fg-subtle hover:text-fg">
              Xem trên kênh <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </li>
  );
};

// ─── KHÔNG GIAN CHÍNH ─────────────────────────────────────────────────────────

export const NotebookWorkspace: React.FC<{
  channel: Channel;
  year: number;
  month: number;
  doc: ChannelDocument;
  onReload: () => void;
}> = ({ channel, year, month, doc, onReload }) => {
  // Ban lãnh đạo: chỉ đọc văn bản, không soạn / lưu / đồng bộ
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [meta, setMeta] = useState<ChannelDocumentMeta>(doc);
  const [syncing, setSyncing] = useState(false);

  const versionRef = useRef(doc.version);
  const latestJson = useRef<JSONContent | null>(null);
  const postCountRef = useRef(0);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const conflictRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);

  const flush = useCallback(async () => {
    window.clearTimeout(timerRef.current);
    if (savingRef.current || conflictRef.current || !dirtyRef.current || !latestJson.current) return;
    savingRef.current = true;
    dirtyRef.current = false;
    setSaveState('saving');
    const content = latestJson.current;
    try {
      const saved = await saveChannelDocument(channel.id, year, month, {
        content,
        post_count: postCountRef.current,
        base_version: versionRef.current,
      });
      versionRef.current = saved.version;
      setMeta(saved);
      qc.setQueryData(channelDocumentKey(channel.id, year, month), { ...saved, content });
      qc.invalidateQueries({ queryKey: ['channelDocuments', year, month] });
      setSaveState(dirtyRef.current ? 'dirty' : 'saved');
    } catch (err) {
      if (err instanceof AxiosError && err.response?.status === 409) {
        conflictRef.current = true;
        setSaveState('conflict');
      } else {
        dirtyRef.current = true;
        setSaveState('error');
        notify.error(err, 'Không lưu được văn bản.');
      }
    } finally {
      savingRef.current = false;
      if (dirtyRef.current && !conflictRef.current) timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY);
    }
  }, [channel.id, year, month, qc]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const [parsed, setParsed] = useState<ParsedNotebook | null>(null);

  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Placeholder.configure({ placeholder: 'Gõ hoặc dán báo cáo bài đăng của kênh vào đây…' }),
      PostNotebook.configure({ year }),
    ],
    content: doc.content ?? templateFor(channel, year, month),
    editorProps: { attributes: { class: 'nb-prose', spellcheck: 'false' } },
    onCreate: ({ editor: e }) => {
      const p = parseNotebook(docBlocks(e.state.doc), year);
      postCountRef.current = p.posts.length;
      setParsed(p);
    },
    onUpdate: ({ editor: e }) => {
      latestJson.current = e.getJSON();
      const p = parseNotebook(docBlocks(e.state.doc), year);
      postCountRef.current = p.posts.length;
      setParsed(p);
      if (conflictRef.current) return;
      dirtyRef.current = true;
      setSaveState((s) => (s === 'saving' ? s : 'dirty'));
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => void flushRef.current(), SAVE_DELAY);
    },
  });

  // Rời trang / đổi kênh khi còn thay đổi chưa lưu: gửi nốt (không chờ), và
  // nhắc trình duyệt nếu đóng tab giữa chừng.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current || savingRef.current) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushRef.current();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('keydown', onKey);
      void flushRef.current();
    };
  }, []);

  const activeBlock = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? e.state.selection.$from.index(0) : -1),
  });

  const posts = useMemo(() => parsed?.posts ?? [], [parsed]);
  const activeKey = posts.find((p) => activeBlock >= p.firstBlock && activeBlock <= p.lastBlock)?.key ?? null;

  // ── Đồng bộ ──
  const items: NotebookSyncItem[] = useMemo(
    () => syncablePosts(posts).map((p) => ({ key: p.key, url: p.url, published_at: p.publishedAt, content: p.content, type: p.type })),
    [posts],
  );
  const itemsKey = useDebounced(JSON.stringify(items), 700);
  const debouncedItems = useMemo(() => JSON.parse(itemsKey) as NotebookSyncItem[], [itemsKey]);
  const preview = useNotebookSyncPreview(channel.id, year, month, debouncedItems, itemsKey);
  const previewFresh = itemsKey === JSON.stringify(items) && !preview.isPlaceholderData;

  const resultByKey = useMemo(
    () => new Map((items.length > 0 ? preview.data?.results ?? [] : []).map((r) => [r.key, r])),
    [preview.data, items.length],
  );
  const statusOf = (p: ParsedPost): NotebookSyncStatus | 'local' => resultByKey.get(p.key)?.status ?? 'local';

  const counts = useMemo(() => {
    const c = { create: 0, update: 0, same: 0, issue: 0 };
    for (const p of posts) {
      const r = resultByKey.get(p.key)?.status;
      if (r === 'create') c.create++;
      else if (r === 'update') c.update++;
      else if (r === 'same') c.same++;
      if (p.warnings.length > 0 || r === 'forbidden' || r === 'duplicate') c.issue++;
    }
    return c;
  }, [posts, resultByKey]);
  const pending = counts.create + counts.update;

  const runSync = async () => {
    if (pending === 0) return;
    setSyncing(true);
    try {
      await flush();
      const result = await syncChannelDocument(channel.id, year, month, items, false);
      const parts = [result.created && `tạo ${result.created}`, result.updated && `cập nhật ${result.updated}`].filter(Boolean);
      notify.success(`Đã ${parts.join(', ')} bài đăng.`);
      qc.invalidateQueries({ queryKey: ['posts'] });
      qc.invalidateQueries({ queryKey: ['notebookSyncPreview', channel.id, year, month] });
    } catch (err) {
      notify.error(err, 'Không đồng bộ được sang Bài đăng.');
    } finally {
      setSyncing(false);
    }
  };

  // ── Thao tác trên văn bản ──
  const focusPost = (post: ParsedPost) => {
    if (!editor) return;
    const block = docBlocks(editor.state.doc)[post.firstBlock];
    if (!block) return;
    editor.chain().focus().setTextSelection(block.pos + block.size - 1).run();
    (editor.view.nodeDOM(block.pos) as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const addPost = () => {
    if (!editor) return;
    const blocks = docBlocks(editor.state.doc);
    const newestFirst = posts.length >= 2 && (posts[0].publishedAt ?? '') > (posts[posts.length - 1].publishedAt ?? '');
    const at = newestFirst ? blocks[posts[0].firstBlock].pos : editor.state.doc.content.size;
    const dateLine = `Ngày đăng: ${nowStamp(year, month)}`;
    const contentLabel = 'Nội dung: ';
    editor.chain().focus().insertContentAt(at, [paragraph(dateLine), paragraph(contentLabel), paragraph('Link: ')]).run();
    const cursor = at + (dateLine.length + 2) + 1 + contentLabel.length;
    editor.chain().focus().setTextSelection(cursor).run();
    (editor.view.nodeDOM(at) as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const headerOk =
    parsed !== null && parsed.totalBlock !== null && parsed.periodBlock !== null && parsed.writtenTotal === posts.length;

  const fixHeader = () => {
    if (!editor || !parsed) return;
    const blocks = docBlocks(editor.state.doc);
    const periodText = `Thời gian: ${periodLabel(year, month)}`;
    const totalText = `Tổng: ${posts.length} bài`;
    editor.chain().focus().command(({ tr, state }) => {
      const replace: { pos: number; size: number; text: string }[] = [];
      const insert: string[] = [];
      if (parsed.periodBlock !== null) replace.push({ ...blocks[parsed.periodBlock], text: periodText });
      else insert.push(periodText);
      if (parsed.totalBlock !== null) replace.push({ ...blocks[parsed.totalBlock], text: totalText });
      else insert.push(totalText);
      // Thay từ cuối lên để vị trí các khối phía trên không bị lệch.
      for (const r of replace.sort((a, b) => b.pos - a.pos)) {
        tr.replaceWith(r.pos + 1, r.pos + r.size - 1, state.schema.text(r.text));
      }
      if (insert.length > 0) {
        // Chèn ngay dưới dòng tiêu đề (nếu khối đầu không thuộc bài nào).
        const firstIsPost = posts.length > 0 && posts[0].firstBlock === 0;
        const at = !firstIsPost && blocks[0] ? blocks[0].pos + blocks[0].size : 0;
        tr.insert(at, insert.map((t) => state.schema.nodes.paragraph.create(null, state.schema.text(t))));
      }
      return true;
    }).run();
  };

  const copyMine = async () => {
    if (!editor) return;
    try {
      await navigator.clipboard.writeText(editor.getText({ blockSeparator: '\n' }));
      notify.success('Đã sao chép nội dung bạn đang soạn.');
    } catch {
      notify.error('Trình duyệt không cho sao chép tự động.');
    }
  };

  // ── Trạng thái lưu ──
  const saveSlot = (() => {
    const base = 'inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap';
    switch (saveState) {
      case 'saving':
        return <span className={`${base} text-fg-subtle`}><Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang lưu…</span>;
      case 'dirty':
        return <span className={`${base} text-fg-subtle`}><span className="h-1.5 w-1.5 rounded-full bg-warn" /> Chưa lưu</span>;
      case 'error':
        return (
          <button type="button" onClick={() => void flush()} className={`${base} cursor-pointer text-danger hover:underline`}>
            <CloudOff className="h-3.5 w-3.5" /> Lưu lỗi · thử lại
          </button>
        );
      case 'conflict':
        return <span className={`${base} text-danger`}><AlertTriangle className="h-3.5 w-3.5" /> Chưa lưu được</span>;
      default:
        return meta.updated_at ? (
          <span className={`${base} text-fg-subtle`} title={meta.updated_by ? `Lưu bởi ${meta.updated_by.name}` : undefined}>
            <Check className="h-3.5 w-3.5 text-ok" /> Đã lưu · {timeLabel(meta.updated_at)}
            {meta.updated_by && <span className="hidden text-fg-faint xl:inline">· {meta.updated_by.name}</span>}
          </span>
        ) : (
          <span className={`${base} text-fg-faint`}>Tự lưu khi bạn gõ</span>
        );
    }
  })();

  if (!editor) return null;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      {/* ── Trang giấy ── */}
      <div className="min-w-0">
        {saveState === 'conflict' && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-[13px] text-fg-body">
            <AlertTriangle className="h-4 w-4 shrink-0 text-danger" />
            <span className="flex-1">Văn bản này vừa được người khác lưu. Sao chép phần bạn đang soạn rồi tải bản mới nhất để sửa tiếp.</span>
            <button type="button" className={toolbarButton} onClick={() => void copyMine()}><Copy className="h-3.5 w-3.5" /> Sao chép bản của tôi</button>
            <button type="button" className={primaryButton} onClick={onReload}><RefreshCw className="h-3.5 w-3.5" /> Tải bản mới nhất</button>
          </div>
        )}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.12)]">
          {readOnly ? (
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[12.5px] text-fg-subtle">
              <Eye className="h-3.5 w-3.5" /> Chế độ xem — Ban lãnh đạo chỉ đọc được văn bản này
            </div>
          ) : (
            <NotebookToolbar editor={editor} onAddPost={addPost} saveSlot={saveSlot} />
          )}
          <div className="nb-paper">
            <EditorContent editor={editor} />
          </div>
        </div>
        <p className="mt-2.5 px-1 text-[11.5px] leading-relaxed text-fg-faint">
          Mỗi bài gồm các dòng <b className="font-medium text-fg-subtle">Ngày đăng:</b>, <b className="font-medium text-fg-subtle">Nội dung:</b>,{' '}
          <b className="font-medium text-fg-subtle">Link:</b> (thêm <b className="font-medium text-fg-subtle">Loại: Video</b> nếu cần). Dán thẳng từ Word,
          Google Docs hay tin nhắn đều được · Ctrl+S để lưu ngay.
        </p>
      </div>

      {/* ── Cột bài nhận ra ── */}
      <aside className="flex flex-col gap-3 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)]">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-fg-subtle">Tháng {month}/{year}</div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="tnum text-[28px] font-semibold leading-none tracking-tight text-fg">{posts.length}</span>
                <span className="text-[13px] text-fg-muted">bài nhận ra</span>
              </div>
            </div>
            {parsed?.range && (
              <span className="tnum rounded-full bg-surface-alt px-2.5 py-1 text-[11px] text-fg-muted">
                {parsed.range.from.slice(0, 5)} → {parsed.range.to.slice(0, 5)}
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5">
            <Stat value={counts.create} label="Mới" tone="text-brand-text" />
            <Stat value={counts.update} label="Cập nhật" tone="text-warn" />
            <Stat value={counts.same} label="Đã khớp" tone="text-ok" />
            <Stat value={counts.issue} label="Cần sửa" tone="text-danger" />
          </div>

          {!readOnly && <button
            type="button"
            onClick={() => void runSync()}
            disabled={pending === 0 || syncing || !previewFresh}
            className={`${primaryButton} mt-3 h-9 w-full justify-center disabled:cursor-default disabled:opacity-50`}
          >
            {syncing || (preview.isFetching && pending === 0) ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> {syncing ? 'Đang đồng bộ…' : 'Đang kiểm tra…'}</>
            ) : pending > 0 ? (
              <>Đồng bộ {pending} bài sang Bài đăng</>
            ) : (
              <><CheckCircle2 className="h-4 w-4" /> {items.length > 0 ? 'Đã đồng bộ hết' : 'Chưa có bài có link'}</>
            )}
          </button>}

          {!readOnly && !headerOk && posts.length > 0 && (
            <button
              type="button"
              onClick={fixHeader}
              className="mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-control px-2 py-1.5 text-[12px] font-medium text-brand-text transition hover:bg-brand-soft"
            >
              <Wand2 className="h-3.5 w-3.5" /> Điền lại dòng Thời gian &amp; Tổng ({posts.length} bài)
            </button>
          )}
        </div>

        {posts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-fg-subtle">
            Chưa nhận ra bài nào.
            <br />
            Bắt đầu một bài bằng dòng <span className="font-medium text-fg-body">“Ngày đăng: …”</span>
          </div>
        ) : (
          <ul className="-mr-1 flex min-h-0 flex-col gap-2 overflow-y-auto pr-1 pb-1">
            {posts.map((p) => (
              <PostCard
                key={p.key}
                post={p}
                status={statusOf(p)}
                postId={resultByKey.get(p.key)?.post_id ?? null}
                active={p.key === activeKey}
                onFocus={() => focusPost(p)}
              />
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
};
