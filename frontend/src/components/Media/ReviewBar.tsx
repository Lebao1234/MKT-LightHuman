import React, { useState } from 'react';
import { Check, ClipboardCheck, Undo2 } from 'lucide-react';
import { Modal, textareaClass } from './MediaUi';
import { useAuth } from '../../context/AuthContext';
import { hasPermission, isViewerRole } from '../../constants/roles';
import { primaryButton, toolbarButton } from '../../constants/ui';
import { notify } from '../../lib/notify';
import { useReviewPost } from '../../hooks/useMedia';
import type { Post } from '../../types/media';

/* ==========================================================================
   THANH DUYỆT BÀI (trang chi tiết bài)
   --------------------------------------------------------------------------
   Chỉ hiện khi bài đang Chờ duyệt. Người duyệt (admin, leader, quyền
   media.manage — khớp isMediaManager ở backend) thấy nút Duyệt / Trả lại;
   người khác chỉ thấy dòng báo bài đang chờ. Trả lại bắt buộc có góp ý,
   backend cũng kiểm tra lại điều này.
   ========================================================================== */

export const ReviewBar: React.FC<{ post: Post }> = ({ post }) => {
  const { user } = useAuth();
  const review = useReviewPost();
  const [mode, setMode] = useState<'approve' | 'return' | null>(null);
  const [comment, setComment] = useState('');

  if (post.status !== 'REVIEW') return null;

  const canApprove = hasPermission(user, 'media.manage') && !isViewerRole(user?.role);

  const close = () => {
    setMode(null);
    setComment('');
  };

  const submit = async () => {
    if (!mode) return;
    const text = comment.trim();
    if (mode === 'return' && !text) {
      notify.error(new Error('Cần ghi góp ý để người viết biết phải sửa gì.'), 'Thiếu góp ý.');
      return;
    }
    try {
      await review.mutateAsync({ id: post.id, decision: mode, comment: text || undefined });
      notify.success(mode === 'approve' ? 'Đã duyệt bài.' : 'Đã trả lại bài kèm góp ý.');
      close();
    } catch (err) {
      notify.error(err, 'Không gửi được kết quả duyệt.');
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-[#c98a1a]/40 bg-[#c98a1a]/8 px-4 py-3">
        <ClipboardCheck className="h-4 w-4 shrink-0 text-[#a16207] dark:text-[#e8b04a]" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-fg">Bài đang chờ duyệt</p>
          <p className="text-xs text-fg-subtle">
            {canApprove
              ? 'Đọc nội dung bên dưới rồi duyệt, hoặc trả lại kèm góp ý cần sửa.'
              : 'Quản lý sẽ xem và duyệt hoặc gửi góp ý. Bạn sẽ nhận thông báo khi có kết quả.'}
          </p>
        </div>
        {canApprove && (
          <div className="flex gap-2">
            <button type="button" className={toolbarButton} onClick={() => setMode('return')} disabled={review.isPending}>
              <Undo2 className="h-3.5 w-3.5" /> Trả lại
            </button>
            <button type="button" className={primaryButton} onClick={() => setMode('approve')} disabled={review.isPending}>
              <Check className="h-3.5 w-3.5" /> Duyệt
            </button>
          </div>
        )}
      </div>

      {mode && (
        <Modal
          title={mode === 'approve' ? 'Duyệt bài' : 'Trả lại bài cần sửa'}
          onClose={close}
          footer={
            <>
              <button type="button" className={toolbarButton} onClick={close}>Huỷ</button>
              <button type="button" className={primaryButton} onClick={submit} disabled={review.isPending}>
                {review.isPending ? 'Đang gửi…' : mode === 'approve' ? 'Duyệt bài' : 'Trả lại'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-2">
            <p className="text-sm text-fg-subtle">
              {mode === 'approve'
                ? <>Bài “{post.title}” sẽ chuyển sang <b>Đã duyệt</b>. Người phụ trách và người thực hiện nhận thông báo.</>
                : <>Bài “{post.title}” sẽ quay về <b>Đang sản xuất</b>. Góp ý được lưu vào ghi chú của bài và gửi cho người thực hiện.</>}
            </p>
            <label className="text-xs font-medium text-fg" htmlFor="review-comment">
              {mode === 'approve' ? 'Góp ý (không bắt buộc)' : 'Góp ý cần sửa *'}
            </label>
            <textarea
              id="review-comment"
              rows={4}
              maxLength={2000}
              autoFocus
              className={textareaClass}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={mode === 'approve' ? 'VD: Ổn, nhớ gắn link tuyển dụng khi đăng.' : 'VD: Đổi ảnh bìa sang tông sáng hơn, rút gọn caption còn 3 dòng.'}
            />
          </div>
        </Modal>
      )}
    </>
  );
};
