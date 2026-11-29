import React, { useEffect } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '../../lib/cn';

/* ==========================================================================
   MẢNH GIAO DIỆN DÙNG CHUNG CHO MODULE TRUYỀN THÔNG
   --------------------------------------------------------------------------
   Modal, ô nhập, định dạng số. Giữ đúng kích thước và token màu của phần còn
   lại (common/ui.ts): ô nhập cao 36px, bo --radius-control, viền --color-line.
   ========================================================================== */

export const inputClass =
  'h-9 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg placeholder:text-fg-faint ' +
  'transition hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

export const textareaClass =
  'w-full resize-y rounded-control border border-line bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-faint ' +
  'transition hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

export const Field: React.FC<{ label: string; hint?: string; required?: boolean; children: React.ReactNode; className?: string }> = ({
  label,
  hint,
  required,
  children,
  className,
}) => (
  <label className={cn('flex flex-col gap-1.5', className)}>
    <span className="text-xs font-medium text-fg-body">
      {label}
      {required && <span className="ml-0.5 text-danger">*</span>}
    </span>
    {children}
    {hint && <span className="text-2xs text-fg-faint">{hint}</span>}
  </label>
);

export const SelectInput: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, children, ...props }) => (
  <div className="relative">
    <select {...props} className={cn(inputClass, 'cursor-pointer appearance-none pr-8', className)}>
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
  </div>
);

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'md' | 'lg';
}

export const Modal: React.FC<ModalProps> = ({ title, onClose, children, footer, width = 'md' }) => {
  // Esc để đóng, giống hộp xác nhận toàn cục
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4 animate-fade-in" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className={cn(
          'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-xl sm:rounded-card',
          width === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl'
        )}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-divider px-5 py-3.5">
          <h2 className="text-md font-semibold text-fg">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="flex h-8 w-8 items-center justify-center rounded-control text-fg-subtle hover:bg-raised hover:text-fg">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="custom-scrollbar flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-divider px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line bg-surface px-6 py-12 text-center">
    <p className="text-sm font-medium text-fg">{title}</p>
    {description && <p className="max-w-md text-xs text-fg-subtle">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

// ─── Định dạng số ────────────────────────────────────────────────────────────

/** 12.345 · 1,2 Tr · 3,4 Tỷ — đủ ngắn để nằm trong ô bảng hẹp. */
// eslint-disable-next-line react-refresh/only-export-components
export const formatCompactNumber = (value: number | null | undefined): string => {
  if (value === null || value === undefined) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} Tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} Tr`;
  if (abs >= 10_000) return `${(value / 1_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} N`;
  return value.toLocaleString('vi-VN');
};

// eslint-disable-next-line react-refresh/only-export-components
export const formatNumber = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : value.toLocaleString('vi-VN');

// eslint-disable-next-line react-refresh/only-export-components
export const engagementOf = (m: { likes?: number | null; comments?: number | null; shares?: number | null } | null | undefined) =>
  m ? (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) : null;

/** Mũi tên tăng/giảm so với kỳ trước. null = không có kỳ trước để so. */
export const ChangeBadge: React.FC<{ value: number | null; suffix?: string }> = ({ value, suffix = 'so với kỳ trước' }) => {
  if (value === null) return <span className="text-xs text-fg-faint">Chưa có kỳ trước để so sánh</span>;
  const tone = value > 0 ? 'text-ok' : value < 0 ? 'text-danger' : 'text-fg-faint';
  const arrow = value > 0 ? '↑' : value < 0 ? '↓' : '·';
  return (
    <span className="text-xs text-fg-subtle">
      <span className={cn('tnum font-semibold', tone)}>
        {arrow} {Math.abs(value).toLocaleString('vi-VN')}%
      </span>{' '}
      {suffix}
    </span>
  );
};

/** Ảnh đại diện tròn: ảnh nếu có, không thì chữ cái đầu của tên gọi. */
export const Avatar: React.FC<{ name?: string | null; src?: string | null; size?: number }> = ({ name, src, size = 24 }) => (
  <span
    className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft font-semibold text-brand-text ring-2 ring-surface"
    style={{ width: size, height: size, fontSize: Math.max(12, size * 0.42) }}
    title={name ?? undefined}
  >
    {src ? (
      <img src={src} alt={name ?? ''} className="h-full w-full object-cover" />
    ) : (
      ((name ?? '?').trim().split(/\s+/).pop() || '?').charAt(0).toUpperCase()
    )}
  </span>
);
