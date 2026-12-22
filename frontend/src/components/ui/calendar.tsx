import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import { vi } from 'date-fns/locale';
import { cn } from '../../lib/cn';

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

export const Calendar: React.FC<CalendarProps> = ({
  className,
  classNames,
  showOutsideDays = true,
  weekStartsOn = 1,
  locale = vi,
  ...props
}) => (
  <DayPicker
    showOutsideDays={showOutsideDays}
    weekStartsOn={weekStartsOn}
    locale={locale}
    className={cn('select-none p-1', className)}
    classNames={{
      months: 'flex flex-col gap-3 sm:flex-row',
      month: 'flex flex-col gap-3',
      month_caption: 'relative flex h-8 items-center justify-center',
      caption_label: 'text-sm font-semibold capitalize text-fg',
      nav: 'flex items-center justify-between',
      button_previous:
        'absolute left-0 top-0 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control border border-line bg-surface text-fg-muted transition hover:border-line-strong hover:text-fg',
      button_next:
        'absolute right-0 top-0 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control border border-line bg-surface text-fg-muted transition hover:border-line-strong hover:text-fg',
      month_grid: 'w-full border-collapse',
      weekdays: 'flex',
      weekday: 'w-8 text-center text-2xs font-medium text-fg-faint',
      week: 'mt-1 flex w-full',
      day: 'relative h-8 w-8 p-0 text-center text-xs',
      day_button:
        'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control font-normal text-fg-body transition hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
      selected:
        '[&>button]:bg-brand [&>button]:font-medium [&>button]:text-white [&>button]:hover:bg-brand-hover [&>button]:hover:text-white',
      today: '[&>button]:border [&>button]:border-brand/50 [&>button]:font-semibold [&>button]:text-brand-text',
      outside: '[&>button]:text-fg-faint [&>button]:opacity-50',
      disabled: '[&>button]:pointer-events-none [&>button]:opacity-35',
      range_middle: '[&>button]:rounded-none [&>button]:bg-brand-soft [&>button]:text-fg',
      hidden: 'invisible',
      ...classNames,
    }}
    components={{
      Chevron: ({ orientation }) =>
        orientation === 'left' ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />,
    }}
    {...props}
  />
);
