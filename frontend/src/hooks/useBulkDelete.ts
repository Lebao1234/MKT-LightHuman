import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { withErrorMessage } from '../lib/errors';
import { confirmDialog, notify } from '../lib/notify';

/** Phản hồi của các endpoint `POST /…/bulk-delete` (posts, campaigns, kpis, tasks). */
export interface BulkDeleteResult {
  deleted: number[];
  failed: Array<{ id: number; error: string }>;
}

interface BulkDeleteConfig {
  /** Đường dẫn API, vd '/posts/bulk-delete'. */
  path: string;
  /** Tên đối tượng hiện trong hộp xác nhận / thông báo, vd 'bài đăng'. */
  noun: string;
  /** Các query key cần làm mới sau khi xoá. */
  invalidate: string[];
  /** Dòng phụ trong hộp xác nhận (hậu quả của việc xoá). */
  confirmMessage?: string;
  /**
   * Đổi phản hồi riêng của endpoint về dạng chung. Mặc định dùng nguyên văn;
   * /assets/bulk-delete chỉ trả `count` nên cần hàm này.
   */
  parse?: (data: unknown, ids: number[]) => BulkDeleteResult;
}

/**
 * Xoá hàng loạt có xác nhận + thông báo kết quả. Trả về `run(ids)`: true nếu đã
 * gửi lệnh xoá (người dùng xác nhận), để nơi gọi bỏ chọn các dòng.
 */
export const useBulkDelete = ({ path, noun, invalidate, confirmMessage, parse }: BulkDeleteConfig) => {
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: (ids: number[]) =>
      withErrorMessage(async () => {
        const { data } = await api.post(path, { ids });
        return parse ? parse(data, ids) : (data as BulkDeleteResult);
      }, `Không xoá được các ${noun} đã chọn.`),
    onSettled: () =>
      Promise.all(
        [...invalidate, 'mediaOverview', 'mediaOptions'].map((k) => qc.invalidateQueries({ queryKey: [k] }))
      ),
  });

  const run = async (ids: number[]): Promise<boolean> => {
    if (ids.length === 0) return false;
    const ok = await confirmDialog({
      title: `Xoá ${ids.length.toLocaleString('vi-VN')} ${noun} đã chọn?`,
      message: confirmMessage ?? 'Thao tác này không thể hoàn tác.',
      danger: true,
      confirmLabel: 'Xoá',
    });
    if (!ok) return false;

    try {
      const { deleted, failed } = await mutation.mutateAsync(ids);
      if (deleted.length > 0) notify.success(`Đã xoá ${deleted.length.toLocaleString('vi-VN')} ${noun}.`);
      if (failed.length > 0) {
        // Gom lý do giống nhau để thông báo không dài cả trang.
        const reasons = [...new Set(failed.map((f) => f.error))].join(' · ');
        notify.error(`${failed.length.toLocaleString('vi-VN')} ${noun} không xoá được: ${reasons}`);
      }
    } catch (err) {
      notify.error(err, `Không xoá được các ${noun} đã chọn.`);
    }
    return true;
  };

  return { run, isPending: mutation.isPending };
};
