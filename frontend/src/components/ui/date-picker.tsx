import * as React from 'react';
import { Calendar as CalendarIcon, Clock, X } from 'lucide-react';
import { format, isValid, parse } from 'date-fns';
import { cn } from '../../lib/cn';
import { Calendar } from './calendar';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

interface BasePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

const parseYmd = (value: string): Date | undefined => {
  if (!value) return undefined;
  const parsed = parse(value, 'yyyy-MM-dd', new Date());
  return isValid(parsed) ? parsed : undefined;
};

const parseYmdHm = (value: string): Date | undefined => {
  if (!value) return undefined;
  const parsed = parse(value.slice(0, 16), "yyyy-MM-dd'T'HH:mm", new Date());
  return isValid(parsed) ? parsed : undefined;
};

export const DatePicker: React.FC<BasePickerProps> = ({
  value,
  onChange,
  placeholder = 'Chọn ngày',
  clearable = true,
  size = 'default',
  className,
  disabled = false,
  'aria-label': ariaLabel,
}) => {
  const [open, setOpen] = React.useState(false);
  const selected = React.useMemo(() => parseYmd(value), [value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={cn('relative inline-flex w-full items-center', className)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            className={cn(
              'tnum flex w-full cursor-pointer items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 text-left transition ' +
                'hover:border-line-strong focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/15 ' +
                'disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm' ? 'h-8 text-[13px]' : 'h-9 text-sm',
              selected ? 'text-fg' : 'text-fg-faint',
              clearable && selected ? 'pr-8' : ''
            )}
          >
            <span className="truncate">{selected ? format(selected, 'dd/MM/yyyy') : placeholder}</span>
            <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-fg-faint" />
          </button>
        </PopoverTrigger>
        {clearable && selected && !disabled && (
          <button
            type="button"
            aria-label="Xoá ngày"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="absolute right-8 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-fg-faint transition hover:bg-raised hover:text-fg"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <PopoverContent align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(date) => {
            onChange(date ? format(date, 'yyyy-MM-dd') : '');
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

interface DateTimePickerProps extends BasePickerProps {
  /** Giờ mặc định (HH:mm) khi mới chọn ngày lần đầu. */
  defaultTime?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onChange,
  placeholder = 'Chọn ngày giờ',
  clearable = true,
  defaultTime = '09:00',
  size = 'default',
  className,
  disabled = false,
  'aria-label': ariaLabel,
}) => {
  const [open, setOpen] = React.useState(false);
  const selected = React.useMemo(() => parseYmdHm(value), [value]);

  const [fallbackH, fallbackM] = defaultTime.split(':');
  const currentHour = selected ? format(selected, 'HH') : (fallbackH || '09');
  const currentMinute = selected ? format(selected, 'mm') : (fallbackM || '00');

  const commit = (date: Date, hh: string, mm: string) => {
    onChange(`${format(date, 'yyyy-MM-dd')}T${hh}:${mm}`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={cn('relative inline-flex w-full items-center', className)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            className={cn(
              'tnum flex w-full cursor-pointer items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 text-left transition ' +
                'hover:border-line-strong focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/15 ' +
                'disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm' ? 'h-8 text-[13px]' : 'h-9 text-sm',
              selected ? 'text-fg' : 'text-fg-faint',
              clearable && selected ? 'pr-8' : ''
            )}
          >
            <span className="truncate">{selected ? format(selected, 'dd/MM/yyyy HH:mm') : placeholder}</span>
            <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-fg-faint" />
          </button>
        </PopoverTrigger>
        {clearable && selected && !disabled && (
          <button
            type="button"
            aria-label="Xoá ngày giờ"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="absolute right-8 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-fg-faint transition hover:bg-raised hover:text-fg"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <PopoverContent align="start" className="p-3">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(date) => {
            if (!date) return;
            commit(date, currentHour, currentMinute);
          }}
        />
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-divider pt-2.5">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-fg-faint" />
            <select
              aria-label="Giờ"
              value={currentHour}
              onChange={(e) => commit(selected ?? new Date(), e.target.value, currentMinute)}
              className="tnum h-7 cursor-pointer rounded-chip border border-line bg-surface px-1.5 text-xs text-fg focus:border-brand focus:outline-none"
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>{h}</option>
              ))}
            </select>
            <span className="text-xs font-medium text-fg-faint">:</span>
            <select
              aria-label="Phút"
              value={currentMinute}
              onChange={(e) => commit(selected ?? new Date(), currentHour, e.target.value)}
              className="tnum h-7 cursor-pointer rounded-chip border border-line bg-surface px-1.5 text-xs text-fg focus:border-brand focus:outline-none"
            >
              {MINUTES.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                commit(now, format(now, 'HH'), format(now, 'mm'));
              }}
              className="h-7 cursor-pointer rounded-chip px-2 text-xs font-medium text-brand-text transition hover:bg-brand-soft"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-7 cursor-pointer rounded-chip bg-brand px-2.5 text-xs font-medium text-white transition hover:bg-brand-hover"
            >
              Xong
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
