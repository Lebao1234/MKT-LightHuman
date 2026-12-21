import { useAuth } from '../context/AuthContext';
import { isViewerRole } from '../constants/roles';

/**
 * Tài khoản Ban lãnh đạo (`viewer`) chỉ được xem: dùng để ẩn nút tạo / sửa /
 * xoá, khoá kéo thả và trình soạn thảo. Backend vẫn chặn mọi thao tác ghi ở
 * cổng API (middleware readOnlyViewer) — ẩn nút chỉ để giao diện gọn và rõ ràng.
 */
export const useReadOnly = (): boolean => {
  const { user } = useAuth();
  return isViewerRole(user?.role);
};
