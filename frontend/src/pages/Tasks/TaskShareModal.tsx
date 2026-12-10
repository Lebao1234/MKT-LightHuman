import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, FileText, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Modal } from '../../components/Media/MediaUi';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';

/* ==========================================================================
   QR LỊCH CÔNG VIỆC TUẦN
   --------------------------------------------------------------------------
   Mỗi tài khoản có sẵn một mã QR ngay khi được tạo. Người ngoài quét → tải
   file DOCX việc trong tuần của người đó (không cần đăng nhập). Ở đây: xem /
   tải QR, tải DOCX, tạo mã mới khi lỡ gửi nhầm (QR cũ hết hiệu lực).
   ========================================================================== */

interface ShareInfo {
  url: string;
  /** Ảnh PNG dạng data URL */
  qr: string;
}

const KEY = ['taskShare'];

const saveBlob = (blob: Blob, filename: string) => {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};

export const TaskShareModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const qc = useQueryClient();
  const [downloading, setDownloading] = useState<'current' | 'next' | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get('/tasks/share')).data as ShareInfo,
  });

  const rotate = useMutation({
    mutationFn: async () => (await api.post('/tasks/share')).data as ShareInfo,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
  const regenerate = async () => {
    if (!(await confirmDialog({
      title: 'Tạo mã QR mới?',
      message: 'Mã QR cũ (đã in hoặc đã gửi đi) sẽ không mở được nữa.',
      confirmLabel: 'Tạo mã mới',
    }))) return;
    rotate.mutate(undefined, {
      onSuccess: () => notify.success('Đã tạo mã QR mới.'),
      onError: (err) => notify.error(err, 'Không tạo được mã mới.'),
    });
  };

  const downloadDocx = async (week: 'current' | 'next') => {
    setDownloading(week);
    try {
      const res = await api.get(`/tasks/share/docx?week=${week}`, { responseType: 'blob' });
      saveBlob(res.data as Blob, week === 'next' ? 'lich-cong-viec-tuan-sau.docx' : 'lich-cong-viec-tuan-nay.docx');
    } catch (err) {
      notify.error(err, 'Không tải được file DOCX.');
    } finally {
      setDownloading(null);
    }
  };

  const downloadQr = () => {
    if (!data) return;
    const a = document.createElement('a');
    a.href = data.qr;
    a.download = 'ma-qr-lich-cong-viec.png';
    a.click();
  };

  const copyLink = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.url);
      notify.success('Đã sao chép đường dẫn.');
    } catch {
      notify.error('Trình duyệt không cho sao chép. Hãy chọn và sao chép thủ công.');
    }
  };

  const busy = rotate.isPending;

  return (
    <Modal title="QR lịch công việc tuần" onClose={onClose}>
      {isLoading ? (
        <div className="skeleton mx-auto h-56 w-56" />
      ) : !data ? (
        <p className="py-6 text-center text-sm text-fg-subtle">Không tải được mã QR. Đóng cửa sổ rồi thử lại.</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-5">
            <img
              src={data.qr}
              alt="Mã QR lịch công việc tuần"
              className="h-48 w-48 shrink-0 rounded-control border border-line bg-white p-2"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <p className="text-sm text-fg-body">
                Quét mã này sẽ tải về file Word lịch công việc <strong className="font-semibold text-fg">tuần hiện tại</strong> của bạn,
                luôn là dữ liệu mới nhất. Bạn có thể in mã ra hoặc gửi ảnh cho người cần xem.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={downloadQr}>
                  <Download className="h-3.5 w-3.5" /> Tải ảnh QR
                </button>
                <button type="button" className={toolbarButton} onClick={copyLink}>
                  <Copy className="h-3.5 w-3.5" /> Sao chép link
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-divider pt-4">
            <p className="text-xs font-medium text-fg-subtle">Tự tải file DOCX</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={toolbarButton} onClick={() => downloadDocx('current')} disabled={downloading !== null}>
                <FileText className="h-3.5 w-3.5" /> {downloading === 'current' ? 'Đang tạo file…' : 'Tuần này'}
              </button>
              <button type="button" className={toolbarButton} onClick={() => downloadDocx('next')} disabled={downloading !== null}>
                <FileText className="h-3.5 w-3.5" /> {downloading === 'next' ? 'Đang tạo file…' : 'Tuần sau'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-4 text-xs text-fg-subtle">
            <span>Lỡ gửi nhầm người? Tạo mã mới để mã cũ hết hiệu lực.</span>
            <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-fg" onClick={regenerate} disabled={busy}>
              <RefreshCw className="h-3 w-3" /> {busy ? 'Đang tạo…' : 'Tạo mã mới'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};
