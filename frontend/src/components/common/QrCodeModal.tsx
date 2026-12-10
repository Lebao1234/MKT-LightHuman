import React, { useRef } from 'react';
import { Copy, Download } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Modal } from '../Media/MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';

interface QrCodeModalProps {
  title: string;
  heading: string;
  subtitle?: string;
  url: string;
  filename?: string;
  description?: string;
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({
  title,
  heading,
  subtitle,
  url,
  filename = 'qr-code.svg',
  description,
  onClose,
}) => {
  const svgWrapRef = useRef<HTMLDivElement>(null);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      notify.success('Đã sao chép đường dẫn QR.');
    } catch {
      notify.error('Không sao chép được đường dẫn.');
    }
  };

  const downloadSvg = () => {
    const svg = svgWrapRef.current?.querySelector('svg');
    if (!svg) return;
    const data = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(objectUrl);
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={copyLink}>
            <Copy className="h-4 w-4" />
            Sao chép link
          </button>
          <button type="button" className={primaryButton} onClick={downloadSvg}>
            <Download className="h-4 w-4" />
            Tải ảnh QR
          </button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <div ref={svgWrapRef} className="rounded-card border border-line bg-white p-4">
          <QRCodeSVG value={url} size={196} level="M" />
        </div>
        <div>
          <p className="text-sm font-semibold text-fg">{heading}</p>
          {subtitle && <p className="text-xs text-fg-subtle">{subtitle}</p>}
        </div>
        <p className="max-w-full break-all rounded-control bg-surface-alt px-2.5 py-1.5 text-[11px] text-fg-subtle">
          {url}
        </p>
        {description && <p className="text-xs text-fg-faint">{description}</p>}
      </div>
    </Modal>
  );
};

