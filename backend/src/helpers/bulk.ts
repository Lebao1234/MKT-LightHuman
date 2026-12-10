import { HttpError } from './http';

/** Kết quả trả về của mọi endpoint xoá hàng loạt. */
export interface BulkDeleteResult {
  /** ID đã xoá xong. */
  deleted: number[];
  /** ID bị bỏ qua kèm lý do (không có quyền, không tồn tại…). */
  failed: Array<{ id: number; error: string }>;
}

/**
 * Xoá hàng loạt bằng chính hàm xoá-một-mục của từng module.
 *
 * Cố ý KHÔNG dùng một lệnh `deleteMany`: mỗi module có quy tắc quyền riêng
 * (người thực hiện được sửa nhưng không được xoá bài, việc là dữ liệu cá nhân…)
 * và việc dọn dẹp riêng (tệp trên Storage, thông báo). Gọi lại hàm xoá đơn bảo
 * đảm xoá hàng loạt không bao giờ lỏng quyền hơn xoá từng dòng.
 *
 * Mục nào ném HttpError (403/404) thì ghi vào `failed` và đi tiếp; lỗi khác (DB
 * sập…) thì dừng hẳn và để handler lỗi chung xử lý.
 */
export const runBulkDelete = async (
  ids: number[],
  deleteOne: (id: number) => Promise<void>
): Promise<BulkDeleteResult> => {
  const result: BulkDeleteResult = { deleted: [], failed: [] };
  for (const id of [...new Set(ids)]) {
    try {
      await deleteOne(id);
      result.deleted.push(id);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      result.failed.push({ id, error: err.message });
    }
  }
  return result;
};
