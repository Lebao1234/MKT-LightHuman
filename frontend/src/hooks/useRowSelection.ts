import { useCallback, useMemo, useState } from 'react';

/**
 * Giữ tập ID dòng đang được chọn trong một bảng (xoá hàng loạt…).
 * `rowIds` là các dòng đang hiển thị VÀ được phép chọn; ID nằm ngoài danh sách
 * này (đổi trang, đổi bộ lọc, vừa xoá xong) không được tính vào `selectedIds`.
 */
export const useRowSelection = (rowIds: number[]) => {
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const idsKey = rowIds.join(',');
  const visible = useMemo(() => new Set(rowIds), [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chỉ tính những ID còn trên màn hình (đổi trang, đổi bộ lọc, vừa xoá xong),
  // để số "đã chọn" luôn khớp với thứ người dùng thấy.
  const selectedIds = useMemo(() => [...selected].filter((id) => visible.has(id)), [selected, visible]);
  const allSelected = rowIds.length > 0 && selectedIds.length === rowIds.length;
  const someSelected = selectedIds.length > 0 && !allSelected;

  const toggle = useCallback((id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected(allSelected ? new Set() : new Set(visible));
  }, [allSelected, visible]);

  const clear = useCallback(() => setSelected(new Set()), []);

  return {
    selectedIds,
    isSelected: (id: number) => selected.has(id),
    allSelected,
    someSelected,
    toggle,
    toggleAll,
    clear,
  };
};

export type RowSelection = ReturnType<typeof useRowSelection>;
