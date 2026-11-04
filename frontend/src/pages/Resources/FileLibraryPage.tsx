import React, { useMemo, useRef, useState } from 'react';
import type { AssetScope } from '../../hooks/useResourceAssets';
import { AssetScopeToggle } from '../../components/Resources/AssetScopeToggle';
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  File,
  FileText,
  Image as ImageIcon,
  Loader2,
  Presentation,
  Search,
  Table as TableIcon,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AppLayout } from '../../components/Layout/AppLayout';
import { pageTitle, primaryButton, toolbarSearch } from '../../components/common/ui';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useResourceAssets } from '../../hooks/useResourceAssets';
import { confirmDialog, notify } from '../../lib/notify';
import { formatDate } from '../../utils/datetime';
import type { Asset } from '../../types';
import { FILE_LIBRARY_CATEGORY } from '../../constants/resources';

/* ==========================================================================
   KHO TỆP TIN — /resources/files
   --------------------------------------------------------------------------
   Trang Tài nguyên thương hiệu gom cả link Google Drive lẫn tệp tải lên; trang
   này chỉ hiện tệp thật sự nằm trên kho lưu trữ (bản ghi có `file_name`, do
   POST /assets/upload tạo ra) để tìm, xem trước, tải về và dọn dẹp nhanh.
   Dùng chung bộ đệm với trang Tài nguyên nên hai nơi luôn khớp nhau.
   ========================================================================== */

// Khớp backend/src/middlewares/upload.ts
const MAX_MB = 10;
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif,.zip';
const ACCEPT_EXT = new Set(ACCEPT.split(',').map((e) => e.slice(1)));

type FormatKey = 'all' | 'image' | 'pdf' | 'docs' | 'sheets' | 'slides' | 'archive' | 'other';

const FORMATS: { key: FormatKey; label: string; icon: React.ComponentType<{ className?: string }>; color: string }[] = [
  { key: 'all',     label: 'Tất cả',   icon: File,         color: 'text-fg-subtle' },
  { key: 'image',   label: 'Hình ảnh', icon: ImageIcon,    color: 'text-[#a855f7]' },
  { key: 'pdf',     label: 'PDF',      icon: FileText,     color: 'text-danger' },
  { key: 'docs',    label: 'Văn bản',  icon: FileText,     color: 'text-[#3a6fc4]' },
  { key: 'sheets',  label: 'Bảng tính', icon: TableIcon,   color: 'text-ok' },
  { key: 'slides',  label: 'Trình chiếu', icon: Presentation, color: 'text-warn' },
  { key: 'archive', label: 'Tệp nén',  icon: Archive,      color: 'text-fg-muted' },
  { key: 'other',   label: 'Khác',     icon: File,         color: 'text-fg-subtle' },
];

const formatOf = (a: Asset): FormatKey => {
  const f = (a.format ?? 'other') as FormatKey;
  return FORMATS.some((x) => x.key === f) ? f : 'other';
};

const FormatIcon: React.FC<{ asset: Asset }> = ({ asset }) => {
  const key = formatOf(asset);
  if (key === 'image') {
    return <img src={asset.file_url} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-control border border-line object-cover" />;
  }
  const { icon: Icon, color } = FORMATS.find((f) => f.key === key)!;
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line bg-surface-alt">
      <Icon className={`h-4 w-4 ${color}`} />
    </span>
  );
};

const extOf = (name?: string | null) => name?.split('.').pop()?.toUpperCase() ?? '';

export const FileLibraryPage: React.FC = () => {
  const [scope, setScope] = useState<AssetScope>('mine');
  const { assets, isLoading, uploadAsset, deleteAsset } = useResourceAssets(scope);
  const [format, setFormat] = useState<FormatKey>('all');
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const files = useMemo(() => assets.filter((a) => Boolean(a.file_name)), [assets]);

  const counts = useMemo(() => {
    const c: Record<FormatKey, number> = { all: files.length, image: 0, pdf: 0, docs: 0, sheets: 0, slides: 0, archive: 0, other: 0 };
    files.forEach((f) => { c[formatOf(f)] += 1; });
    return c;
  }, [files]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files
      .filter((f) => format === 'all' || formatOf(f) === format)
      .filter((f) => !q || f.title.toLowerCase().includes(q) || f.file_name?.toLowerCase().includes(q) || f.category?.toLowerCase().includes(q))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [files, format, search]);

  const uploadFiles = async (list: FileList | File[]) => {
    const all = Array.from(list);
    const ok = all.filter((f) => ACCEPT_EXT.has(f.name.split('.').pop()?.toLowerCase() ?? '') && f.size <= MAX_MB * 1024 * 1024);
    const skipped = all.length - ok.length;
    if (skipped) notify.error(`Bỏ qua ${skipped} tệp sai định dạng hoặc lớn hơn ${MAX_MB}MB.`);
    if (!ok.length) return;

    setUploading({ done: 0, total: ok.length });
    let failed = 0;
    // Tải lần lượt: máy chủ giữ tệp trong bộ nhớ, gửi song song dễ chạm giới hạn
    for (const [i, file] of ok.entries()) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', FILE_LIBRARY_CATEGORY);
      try {
        await uploadAsset.mutateAsync(fd);
      } catch {
        failed += 1;
      }
      setUploading({ done: i + 1, total: ok.length });
    }
    setUploading(null);
    if (failed) notify.error(`${failed}/${ok.length} tệp tải lên không thành công.`);
    else notify.success(`Đã tải lên ${ok.length} tệp.`);
  };

  const copyLink = async (a: Asset) => {
    try {
      await navigator.clipboard.writeText(a.file_url);
      setCopiedId(a.id);
      setTimeout(() => setCopiedId((id) => (id === a.id ? null : id)), 1800);
    } catch {
      notify.error('Trình duyệt chặn sao chép. Hãy mở tệp rồi sao chép đường dẫn.');
    }
  };

  const remove = async (a: Asset) => {
    if (!(await confirmDialog({ title: `Xoá tệp "${a.title}"?`, message: 'Tệp sẽ bị gỡ khỏi kho tài nguyên.', danger: true }))) return;
    try {
      await deleteAsset.mutateAsync(a.id);
      notify.success('Đã xoá tệp.');
    } catch (err) {
      notify.error(err, 'Không xoá được tệp.');
    }
  };

  const actionBtn = 'flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-faint transition hover:bg-raised hover:text-fg';

  return (
    <AppLayout>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={pageTitle}>Kho tệp tin</h1>
            <p className="mt-1 text-sm text-fg-subtle">
              {isLoading ? 'Đang tải…' : `${files.length} tệp ${scope === 'team' ? 'của cả team' : 'đã tải lên'} · tối đa ${MAX_MB}MB mỗi tệp`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <AssetScopeToggle scope={scope} onChange={setScope} />
          <button type="button" className={primaryButton} onClick={() => inputRef.current?.click()} disabled={Boolean(uploading)}>
            <UploadCloud className="h-3.5 w-3.5" /> Tải tệp lên
          </button>
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Vùng kéo thả */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
          }}
          onClick={() => !uploading && inputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-card border-2 border-dashed px-6 py-7 text-center transition ${
            dragging ? 'border-brand bg-brand/5' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-alt'
          }`}
        >
          {uploading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-brand" />
              <p className="tnum text-sm font-medium text-fg">Đang tải lên {uploading.done}/{uploading.total} tệp…</p>
            </>
          ) : (
            <>
              <UploadCloud className={`h-6 w-6 ${dragging ? 'text-brand' : 'text-fg-faint'}`} />
              <p className="text-sm font-medium text-fg">Kéo thả tệp vào đây hoặc bấm để chọn</p>
              <p className="text-xs text-fg-subtle">Ảnh, PDF, Word, Excel, PowerPoint, CSV, TXT, ZIP</p>
            </>
          )}
        </div>

        {/* Lọc */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="custom-scrollbar -mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1">
            {FORMATS.filter((f) => f.key === 'all' || counts[f.key] > 0).map(({ key, label, icon: Icon, color }) => (
              <button
                key={key}
                type="button"
                onClick={() => setFormat(key)}
                aria-pressed={format === key}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs transition ${
                  format === key
                    ? 'border-line-strong bg-raised font-medium text-fg'
                    : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${color}`} /> {label}
                <span className="tnum text-fg-faint">{counts[key]}</span>
              </button>
            ))}
          </div>
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo tên tệp…" className={toolbarSearch} aria-label="Tìm tệp" />
          </div>
        </div>

        <TableContainer>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tệp</TableHead>
                <TableHead className="hidden md:table-cell">Danh mục</TableHead>
                <TableHead className="hidden sm:table-cell">Ngày tải</TableHead>
                <TableHead className="w-[150px] text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && files.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-10 text-center text-xs text-fg-faint">Đang tải…</TableCell></TableRow>
              ) : shown.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-12 text-center">
                    <p className="text-sm font-medium text-fg">{files.length ? 'Không có tệp phù hợp' : 'Chưa có tệp nào'}</p>
                    <p className="mt-1 text-xs text-fg-subtle">{files.length ? 'Thử đổi bộ lọc hoặc từ khoá.' : 'Kéo thả tệp vào khung phía trên để bắt đầu.'}</p>
                  </TableCell>
                </TableRow>
              ) : (
                shown.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-3">
                        <FormatIcon asset={a} />
                        <div className="min-w-0">
                          <a
                            href={a.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block max-w-[320px] truncate font-medium text-fg transition hover:text-brand-text"
                          >
                            {a.title}
                          </a>
                          <div className="truncate text-2xs text-fg-faint">
                            {extOf(a.file_name)}{a.file_name ? ` · ${a.file_name}` : ''}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="text-xs text-fg-subtle">{a.category || '—'}</span>
                      {scope === 'team' && a.owner?.name && <div className="text-2xs text-fg-faint">{a.owner.name}</div>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span className="tnum text-xs text-fg-subtle">{formatDate(a.created_at)}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-0.5">
                        <a href={a.file_url} target="_blank" rel="noopener noreferrer" title="Mở tệp" aria-label="Mở tệp" className={actionBtn}>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <a href={a.file_url} download={a.file_name ?? undefined} title="Tải về" aria-label="Tải về" className={actionBtn}>
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        <button type="button" onClick={() => copyLink(a)} title="Sao chép liên kết" aria-label="Sao chép liên kết" className={actionBtn}>
                          {copiedId === a.id ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <button type="button" onClick={() => remove(a)} title="Xoá tệp" aria-label="Xoá tệp" className={`${actionBtn} hover:text-danger`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
    </AppLayout>
  );
};

export default FileLibraryPage;
