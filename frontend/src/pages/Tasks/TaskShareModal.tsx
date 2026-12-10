import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Modal } from '../../components/Media/MediaUi';
import { primaryButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';

/* ==========================================================================
   QR LỊCH CÔNG VIỆC TUẦN
   --------------------------------------------------------------------------
   Mỗi tài khoản có sẵn một mã QR (có logo LightHuman) ngay khi được tạo.
   File lịch tuần CHỈ lấy được bằng cách quét mã — giao diện không có nút tải
   DOCX hay sao chép link. Ở đây: xem / tải ảnh QR, tạo mã mới khi lỡ gửi nhầm.
   ========================================================================== */

interface ShareInfo {
  /** Ảnh PNG dạng data URL */
  qr: string;
}

const KEY = ['taskShare'];

export const TaskShareModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const qc = useQueryClient();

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

  const downloadQr = () => {
    if (!data) return;
    const a = document.createElement('a');
    a.href = data.qr;
    a.download = 'ma-qr-lich-cong-viec.png';
    a.click();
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
                Người cần xem chỉ việc quét mã này bằng điện thoại để nhận lịch công việc <strong className="font-semibold text-fg">tuần hiện tại</strong> của bạn,
                luôn là dữ liệu mới nhất. In mã ra hoặc gửi ảnh mã cho họ.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={downloadQr}>
                  <Download className="h-3.5 w-3.5" /> Tải ảnh QR
                </button>
              </div>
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
