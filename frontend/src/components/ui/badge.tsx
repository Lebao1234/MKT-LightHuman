import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const badgeVariants = cva(
  'inline-flex h-[22px] max-w-full items-center gap-1.5 whitespace-nowrap rounded-chip px-2 text-[12px] font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border border-line bg-surface text-fg-body',
        secondary: 'bg-surface-alt text-fg-muted',
        brand: 'bg-brand-soft text-brand-text',
        ok: 'bg-ok/10 text-ok',
        warn: 'bg-warn/10 text-warn',
        danger: 'bg-danger/10 text-danger',
        info: 'bg-info/10 text-info',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export const Badge: React.FC<BadgeProps> = ({ className, variant, ...props }) => (
  <span className={cn(badgeVariants({ variant }), className)} {...props} />
);

// eslint-disable-next-line react-refresh/only-export-components
export { badgeVariants };
