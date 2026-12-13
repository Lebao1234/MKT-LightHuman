/**
 * Xử lý số của KPI, chia theo việc:
 *   period.ts     — chuỗi kỳ (tháng / tuần) → mốc thời gian, kiểm tra ngày hợp lệ
 *   autoValues.ts — tính giá trị KPI tự động (bài đăng, số liệu kênh, việc xong)
 *   progress.ts   — mục tiêu / thực tế / % hoàn thành, giới hạn Decimal(15,2)
 */
export * from './period';
export * from './autoValues';
export * from './progress';
