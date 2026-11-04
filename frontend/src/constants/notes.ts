import type { Note } from '../types/note';

export const LABELS = ['Ý tưởng', 'Kịch bản', 'Lịch đăng', 'Số liệu', 'Kế hoạch', 'Nội bộ'];

/** Nhãn mặc định cho ghi chú mới. */
export const DEFAULT_LABEL = LABELS[0];

export const INITIAL_NOTES: Note[] = [
  {
    id: '1',
    title: 'Ý tưởng series video ngắn tháng này',
    content:
      'Chuỗi 4 video dưới 60 giây: hậu trường, hỏi nhanh đáp gọn, câu chuyện khách mời, tổng kết tuần. Đăng xen kẽ Reels và TikTok.',
    labels: ['Ý tưởng', 'Kế hoạch'],
    createdAt: new Date().toISOString(),
  },
  {
    id: '2',
    title: 'Checklist trước khi đăng bài',
    checklist: [
      { id: 'c1', text: 'Kiểm tra chính tả, tên riêng và hashtag', done: true },
      { id: 'c2', text: 'Ảnh bìa đúng tỉ lệ từng nền tảng', done: true },
      { id: 'c3', text: 'Gắn bài vào đúng chiến dịch trên hệ thống', done: false },
      { id: 'c4', text: 'Hẹn giờ đăng và giao người theo dõi bình luận', done: false },
    ],
    labels: ['Lịch đăng', 'Nội bộ'],
    createdAt: new Date().toISOString(),
  },
  {
    id: '3',
    title: 'Ghi nhận số liệu tuần đầu',
    content:
      'Video hậu trường giữ chân người xem tốt hơn hẳn bài ảnh. Cân nhắc dồn ngân sách quảng cáo sang dạng video ở tuần sau.',
    labels: ['Số liệu'],
    createdAt: new Date().toISOString(),
  },
];
