import React, { useEffect, useRef } from 'react';
import { Trash2, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { toolbarButton } from '../../constants/ui';
import type { RowSelection } from '../../hooks/useRowSelection';

/* ==========================================================================
   CHỌN NHIỀU DÒNG & XOÁ HÀNG LOẠT — dùng chung cho mọi bảng
   --------------------------------------------------------------------------
   - useRowSelection : (hooks/useRowSelection.ts) giữ tập ID đang chọn.
   - SelectCheckbox  : ô chọn ở tiêu đề (có trạng thái "chọn một phần") và ở
                       từng dòng. Chặn click lan lên dòng — nhiều bảng mở chi
                       tiết khi bấm vào dòng.
   - BulkActionBar   : hiện khi đã chọn ít nhất một dòng.
   ========================================================================== */

export const SelectCheckbox: React.FC<{
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
  className?: string;
}> = ({ checked, indeterminate = false, onChange, label, disabled, className }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      title={disabled ? 'Bạn không có quyền xoá mục này' : label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'h-4 w-4 cursor-pointer align-middle accent-[var(--color-brand)] disabled:cursor-not-allowed disabled:opacity-40',
        className
      )}
    />
  );
};

/** Ô chọn ở tiêu đề bảng: chọn / bỏ chọn mọi dòng đang hiển thị. */
export const SelectAllCheckbox: React.FC<{ selection: RowSelection; disabled?: boolean }> = ({ selection, disabled }) => (
  <SelectCheckbox
    checked={selection.allSelected}
    indeterminate={selection.someSelected}
    onChange={selection.toggleAll}
    disabled={disabled}
    label="Chọn tất cả"
  />
);

export const BulkActionBar: React.FC<{
  count: number;
  /** Tên đối tượng, vd "bài đăng", "công việc". */
  noun: string;
  onDelete: () => void;
  onClear: () => void;
  busy?: boolean;
  className?: string;
}> = ({ count, noun, onDelete, onClear, busy = false, className }) => {
  if (count === 0) return null;
  return (
    <div
      role="region"
      aria-label="Thao tác hàng loạt"
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-control border border-line bg-brand-soft px-3 py-2 text-[13px] text-fg',
        className
      )}
    >
      <span className="font-medium">
        Đã chọn <span className="tnum">{count.toLocaleString('vi-VN')}</span> {noun}
      </span>
      <div className="ml-auto flex gap-2">
        <button type="button" className={toolbarButton} onClick={onClear} disabled={busy}>
          <X className="h-3.5 w-3.5" /> Bỏ chọn
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          className={cn(toolbarButton, 'border-danger/40 text-danger hover:border-danger hover:text-danger disabled:cursor-wait disabled:opacity-60')}
        >
          <Trash2 className="h-3.5 w-3.5" /> {busy ? 'Đang xoá…' : 'Xoá đã chọn'}
        </button>
      </div>
    </div>
  );
};
