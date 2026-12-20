import React from 'react';
import { Mail } from 'lucide-react';
import { Toggle } from '../common/Toggle';
import { notify } from '../../lib/notify';
import { useReadOnly } from '../../hooks/useReadOnly';
import {
  EMAIL_KIND_OPTIONS,
  useEmailPreferences,
  useSaveEmailPreferences,
  type EmailKind,
} from '../../hooks/useEmailPreferences';

/** Thẻ bật/tắt từng loại email — lưu ngay vào tài khoản. */
export const EmailPreferencesCard: React.FC = () => {
  const readOnly = useReadOnly();
  const { data, isLoading, isError } = useEmailPreferences();
  const save = useSaveEmailPreferences();

  // Ban lãnh đạo không nhận email nào nên không cần thẻ này
  if (readOnly) return null;

  const toggle = (key: EmailKind, on: boolean) => {
    if (!data) return;
    const next = on ? data.opt_out.filter((k) => k !== key) : [...new Set([...data.opt_out, key])];
    save.mutate(next, { onError: (err) => notify.error(err, 'Không lưu được tuỳ chọn email.') });
  };

  return (
    <div className="flex flex-col bg-surface dark:bg-panel border border-line dark:border-line rounded-lg overflow-hidden shadow-2xs">
      <div className="flex flex-col gap-0.5 px-4 py-3.5 border-b border-divider dark:border-divider">
        <div className="text-[13px] font-semibold text-fg dark:text-white flex items-center gap-2">
          <Mail className="w-4 h-4 text-brand" />
          <span>Thông báo qua email</span>
        </div>
        <div className="text-xs text-fg-faint">
          {data ? <>Gửi tới <b className="font-medium text-fg-muted">{data.email}</b>. Thông báo trên chuông vẫn hiện như bình thường.</> : 'Chọn loại email bạn muốn nhận'}
        </div>
      </div>

      <div className="p-4 space-y-3">
        {isLoading && <p className="text-xs text-fg-faint">Đang tải…</p>}
        {isError && <p className="text-xs text-danger">Không tải được tuỳ chọn email.</p>}
        {data && !data.mail_enabled && (
          <p className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-body">
            Hệ thống chưa cấu hình dịch vụ gửi mail nên hiện chưa gửi email nào. Tuỳ chọn của bạn vẫn được lưu và áp dụng khi bật.
          </p>
        )}
        {data &&
          EMAIL_KIND_OPTIONS.map((opt) => (
            <Toggle
              key={opt.key}
              checked={!data.opt_out.includes(opt.key)}
              onChange={(v) => toggle(opt.key, v)}
              label={opt.label}
              description={opt.description}
              variant="row"
            />
          ))}
      </div>
    </div>
  );
};
