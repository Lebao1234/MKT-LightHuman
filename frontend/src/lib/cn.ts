import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Ghép className chuẩn shadcn/ui (clsx + tailwind-merge).
 * Khai báo thêm các token chữ, bo góc và đổ bóng riêng của dự án để
 * tailwind-merge không nhầm `text-md`/`text-title` với màu chữ.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': ['text-2xs', 'text-md', 'text-title', 'text-kpi'],
      rounded: ['rounded-card', 'rounded-control', 'rounded-chip'],
      shadow: ['shadow-card'],
    },
  },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
