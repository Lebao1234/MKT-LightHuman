import React, { useEffect, useReducer, useState } from 'react';
import { BellRing, CheckCircle2, Info, Send } from 'lucide-react';
import { disablePush, enablePush, getPushStatus, sendTestPush, type PushStatus } from '../../lib/push';
import { notify } from '../../lib/notify';
import { primaryButton, toolbarButton } from '../../constants/ui';

/** Lời giải thích cho từng trạng thái không bật được. */
const HINT: Partial<Record<PushStatus, string>> = {
  'ios-needs-install': 'Trên iPhone / iPad, cài LightHuman ra màn hình chính trước (Cài đặt → Giao diện), rồi mở app từ biểu tượng đó để bật thông báo.',
  unsupported: 'Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome, Edge, Firefox hoặc Safari bản mới.',
  'no-service-worker': 'Thông báo đẩy chỉ có trên bản chính thức của LightHuman (không có ở bản chạy thử trên máy).',
  'server-disabled': 'Máy chủ chưa bật thông báo đẩy. Báo quản trị viên cấu hình khoá VAPID.',
  denied: 'Bạn đã chặn thông báo của LightHuman. Mở cài đặt trang (biểu tượng ổ khoá cạnh địa chỉ) → Thông báo → Cho phép, rồi tải lại trang.',
};

/**
 * "Thông báo trên thiết bị này" (Cài đặt → Thông báo). Bật thì các thông báo
 * trong app (giao việc, duyệt bài, nhắc việc, quá hạn…) hiện lên máy kể cả khi
 * đã đóng LightHuman. Cài đặt theo TỪNG thiết bị.
 */
export const PushNotificationCard: React.FC = () => {
  const [status, setStatus] = useState<PushStatus | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  // Tăng số này để đọc lại trạng thái (sau khi bật / tắt)
  const [version, refresh] = useReducer((v: number) => v + 1, 0);

  useEffect(() => {
    let alive = true;
    getPushStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus('unsupported'));
    return () => {
      alive = false;
    };
  }, [version]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      notify.success(success);
    } catch (err) {
      notify.error(err, 'Không thực hiện được.');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const n = await sendTestPush();
      if (n > 0) notify.success('Đã gửi thông báo thử — kiểm tra góc màn hình / thanh thông báo.');
      else notify.error(new Error('Chưa thiết bị nào nhận được. Thử tắt rồi bật lại thông báo.'), 'Không gửi được.');
    } catch (err) {
      notify.error(err, 'Không gửi được thông báo thử.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center gap-3 border-b border-divider px-4 py-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-brand-text">
          <BellRing className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-fg">Thông báo trên thiết bị này</div>
          <div className="text-[12px] text-fg-faint">
            Giao việc, duyệt bài, nhắc việc, quá hạn… hiện lên điện thoại / máy tính kể cả khi đã đóng LightHuman.
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4 text-[13px]">
        {status === 'loading' ? (
          <div className="skeleton h-9 w-40" />
        ) : status === 'on' ? (
          <>
            <p className="flex items-center gap-2 text-fg">
              <CheckCircle2 className="h-4 w-4 text-ok" /> Đang bật trên thiết bị này.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={toolbarButton} onClick={() => void test()} disabled={busy}>
                <Send className="h-3.5 w-3.5" /> Gửi thử
              </button>
              <button type="button" className={`${toolbarButton} hover:text-danger`} onClick={() => void run(disablePush, 'Đã tắt thông báo trên thiết bị này.')} disabled={busy}>
                Tắt
              </button>
            </div>
          </>
        ) : status === 'off' ? (
          <div>
            <button type="button" className={primaryButton} onClick={() => void run(enablePush, 'Đã bật thông báo trên thiết bị này.')} disabled={busy}>
              <BellRing className="h-3.5 w-3.5" /> {busy ? 'Đang bật…' : 'Bật thông báo'}
            </button>
            <p className="mt-2 text-xs text-fg-subtle">Trình duyệt sẽ hỏi quyền gửi thông báo — chọn “Cho phép”.</p>
          </div>
        ) : (
          <p className="flex items-start gap-2 text-fg-subtle">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" /> {HINT[status]}
          </p>
        )}
      </div>
    </div>
  );
};
