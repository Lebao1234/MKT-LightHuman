import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Nút chuẩn của hệ thống — dùng cùng token với `components/common/ui.ts`
 * (primaryButton, toolbarButton, iconButton), nên một nút <Button> và một nút
 * viết bằng class dùng chung nhìn giống hệt nhau.
 *
 * Quy ước kích thước (chiều cao cố định, vùng bấm ≥ 32px trên máy tính):
 *   sm = 32px · md = 36px · lg = 44px (màn hình điện thoại, form đăng nhập)
 * Bo góc: --radius-control (8px). Không tự đặt rounded-xl / rounded-md cho nút.
 */
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const baseStyles =
  'inline-flex shrink-0 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-control font-medium ' +
  'transition-colors duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100';

const variants = {
  primary: 'bg-brand text-white hover:bg-brand-hover',
  secondary: 'border border-line bg-surface text-fg-body hover:border-line-strong hover:bg-surface-alt hover:text-fg',
  danger: 'border border-danger/30 bg-danger/10 text-danger hover:bg-danger/20',
  ghost: 'text-fg-muted hover:bg-raised hover:text-fg',
} as const;

const sizes = {
  sm: 'h-8 gap-1.5 px-3 text-[13px]',
  md: 'h-9 gap-2 px-4 text-sm',
  lg: 'h-11 gap-2.5 px-6 text-base',
} as const;

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
    disabled={disabled || isLoading}
    aria-busy={isLoading || undefined}
    {...props}
  >
    {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
    {!isLoading && leftIcon}
    {children}
    {!isLoading && rightIcon}
  </button>
);
