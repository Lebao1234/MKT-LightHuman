import React from 'react';
import { CheckCircle2, Download, Share, SquarePlus } from 'lucide-react';
import { isIos, promptInstall, useInstallState } from '../../lib/pwa';
import { primaryButton } from '../../constants/ui';

/**
 * "Cài LightHuman lên máy" (Cài đặt → Giao diện). Chrome / Edge / Android có
 * nút cài thật; iPhone chỉ cài được qua Chia sẻ → Thêm vào MH chính nên hiện
 * hướng dẫn; đã cài (đang mở dạng ứng dụng) thì báo đã cài.
 */
export const InstallAppCard: React.FC = () => {
  const { canPrompt, installed } = useInstallState();
  const ios = isIos();

  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center gap-3 border-b border-divider px-4 py-3.5">
        <img src="/pwa/icon-192.png" alt="" className="h-9 w-9 rounded-[10px]" />
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-fg">Cài LightHuman lên máy</div>
          <div className="text-[12px] text-fg-faint">Mở nhanh từ màn hình chính như một ứng dụng, toàn màn hình, không thanh trình duyệt.</div>
        </div>
      </div>
      <div className="p-4 text-[13px]">
        {installed ? (
          <p className="flex items-center gap-2 text-fg">
            <CheckCircle2 className="h-4 w-4 text-ok" /> Bạn đang dùng LightHuman dạng ứng dụng trên máy này.
          </p>
        ) : canPrompt ? (
          <button type="button" className={primaryButton} onClick={() => void promptInstall()}>
            <Download className="h-3.5 w-3.5" /> Cài ứng dụng
          </button>
        ) : ios ? (
          <ol className="flex flex-col gap-2 text-fg-body">
            <li className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand-text">1</span>
              Mở trang này bằng <b>Safari</b>, bấm nút <Share className="inline h-4 w-4" aria-label="Chia sẻ" /> <b>Chia sẻ</b>.
            </li>
            <li className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand-text">2</span>
              Chọn <SquarePlus className="inline h-4 w-4" aria-hidden /> <b>Thêm vào MH chính</b> → <b>Thêm</b>.
            </li>
          </ol>
        ) : (
          <p className="text-fg-subtle">
            Trình duyệt này chưa cho cài trực tiếp. Trên máy tính, dùng Chrome hoặc Edge rồi bấm biểu tượng cài ở thanh địa chỉ;
            trên Android, mở menu ⋮ → <b>Cài đặt ứng dụng</b>.
          </p>
        )}
      </div>
    </div>
  );
};
