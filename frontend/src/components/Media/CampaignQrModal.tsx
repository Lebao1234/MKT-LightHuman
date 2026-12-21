import React, { useState } from 'react';
import { Ban, Download, QrCode } from 'lucide-react';
import { Modal } from './MediaUi';
import { QrCodeModal } from '../common/QrCodeModal';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { confirmDialog, notify } from '../../lib/notify';
import { useAuth } from '../../context/AuthContext';
import { isManagerRole } from '../../constants/roles';
import {
  useCampaignPlanShares,
  useCreateCampaignPlanShare,
  useRevokeCampaignPlanShare,
  type CampaignPlanShare,
} from '../../hooks/useMedia';
import { CAMPAIGN_STATUS_LABEL, type CampaignStatus } from '../../types/media';

/* ==========================================================================
   MÃ QR CỦA MỘT CHIẾN DỊCH
   --------------------------------------------------------------------------
   - Admin / leader: tạo mã QR kế hoạch công khai. Ai quét cũng xem được trang
     kế hoạch (không ngân sách) và tải file Word, không cần đăng nhập. Mã nào
     phát nhầm thì thu hồi.
   - Người khác: mã QR trỏ vào trang chiến dịch trong ứng dụng (phải đăng nhập).
   ========================================================================== */

interface CampaignRef {
  id: number;
  name: string;
  status: CampaignStatus;
}

const TZ = 'Asia/Ho_Chi_Minh';
const when = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

const downloadQr = (s: CampaignPlanShare) => {
  if (!s.qr) return;
  const a = document.createElement('a');
  a.href = s.qr;
  a.download = `qr-ke-hoach-chien-dich-${s.campaign_id}-${s.id}.png`;
  a.click();
};

const PlanShareManager: React.FC<{ campaign: CampaignRef; onClose: () => void }> = ({ campaign, onClose }) => {
  const { data: shares = [], isLoading, error } = useCampaignPlanShares(campaign.id);
  const createMut = useCreateCampaignPlanShare(campaign.id);
  const revokeMut = useRevokeCampaignPlanShare(campaign.id);

  const active = shares.filter((s) => !s.revoked);
  const [shownId, setShownId] = useState<number | null>(null);
  const shown = active.find((s) => s.id === shownId) ?? active[0] ?? null;

  const handleCreate = async () => {
    try {
      const s = await createMut.mutateAsync();
      setShownId(s.id);
    } catch (err) {
      notify.error(err, 'Không tạo được mã QR.');
    }
  };

  const askRevoke = async (s: CampaignPlanShare) => {
    if (!(await confirmDialog({
      title: 'Thu hồi mã QR này?',
      message: 'Ai quét mã này sẽ không mở được kế hoạch chiến dịch nữa.',
      confirmLabel: 'Thu hồi',
      danger: true,
    }))) return;
    try {
      await revokeMut.mutateAsync(s.id);
      notify.success('Đã thu hồi mã QR.');
    } catch (err) {
      notify.error(err, 'Không thu hồi được mã QR.');
    }
  };

  return (
    <Modal title={`Mã QR kế hoạch: ${campaign.name}`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-fg-subtle">
          Ai quét mã sẽ xem được kế hoạch chiến dịch trên điện thoại mà không cần đăng nhập: mục tiêu, lịch đăng bài, việc còn lại.
          Trang không có ngân sách. Số liệu luôn là mới nhất tại lúc quét, và có nút tải file Word.
        </p>

        {isLoading ? (
          <div className="skeleton mx-auto h-64 w-64" />
        ) : error ? (
          <p className="text-sm text-danger">{(error as Error).message}</p>
        ) : shown?.qr ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <img src={shown.qr} alt={`Mã QR kế hoạch chiến dịch ${campaign.name}`} className="h-64 w-64 rounded-control border border-line bg-white p-2" />
            <p className="text-xs text-fg-subtle">
              {CAMPAIGN_STATUS_LABEL[campaign.status]}. Tạo lúc {when(shown.created_at)}{shown.created_by ? ` bởi ${shown.created_by}` : ''}.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={primaryButton} onClick={() => downloadQr(shown)}>
                <Download className="h-3.5 w-3.5" /> Tải ảnh QR
              </button>
              <button
                type="button"
                className={`${toolbarButton} hover:text-danger`}
                onClick={() => askRevoke(shown)}
                disabled={revokeMut.isPending}
              >
                <Ban className="h-3.5 w-3.5" /> Thu hồi mã này
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line px-4 py-8 text-center">
            <QrCode className="h-6 w-6 text-fg-faint" />
            <p className="text-sm text-fg-subtle">Chiến dịch chưa có mã QR đang dùng.</p>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-divider pt-4">
          <span className="text-xs text-fg-subtle">
            {active.length > 1 ? `${active.length} mã đang dùng` : 'Mỗi lần bấm tạo ra một mã riêng, thu hồi được độc lập.'}
          </span>
          <button type="button" className={toolbarButton} onClick={handleCreate} disabled={createMut.isPending}>
            <QrCode className="h-3.5 w-3.5" /> {createMut.isPending ? 'Đang tạo…' : active.length ? 'Tạo mã mới' : 'Tạo mã QR'}
          </button>
        </div>

        {active.length > 1 && (
          <ul className="flex flex-wrap gap-2" aria-label="Các mã đang dùng">
            {active.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setShownId(s.id)}
                  aria-pressed={shown?.id === s.id}
                  aria-label={`Mã tạo lúc ${when(s.created_at)}`}
                  className={`block cursor-pointer rounded-control border bg-white p-1 transition ${shown?.id === s.id ? 'border-brand' : 'border-line hover:border-line-strong'}`}
                >
                  {s.qr && <img src={s.qr} alt="" className="h-12 w-12" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};

export const CampaignQrModal: React.FC<{ campaign: CampaignRef; onClose: () => void }> = ({ campaign, onClose }) => {
  const { user } = useAuth();
  if (isManagerRole(user?.role)) return <PlanShareManager campaign={campaign} onClose={onClose} />;
  return (
    <QrCodeModal
      title={`Mã QR chiến dịch: ${campaign.name}`}
      heading={campaign.name}
      subtitle={CAMPAIGN_STATUS_LABEL[campaign.status]}
      url={`${window.location.origin}/media/campaigns/${campaign.id}/doc`}
      filename={`qr-campaign-${campaign.id}.svg`}
      description="Quét mã để mở nhanh trang chiến dịch trong ứng dụng (cần đăng nhập)."
      onClose={onClose}
    />
  );
};
