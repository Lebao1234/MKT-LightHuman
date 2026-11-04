// ─── ERROR MESSAGES ───────────────────────────────────────────────────────────

export const MSG = {
  // Auth
  UNAUTHORIZED:        'Chưa xác thực.',
  TOKEN_MISSING:       'Từ chối truy cập: Chưa cung cấp token.',
  TOKEN_INVALID:       'Token không hợp lệ hoặc đã hết hạn.',
  FORBIDDEN:           'Bạn không có quyền truy cập tài nguyên này.',
  MISSING_FIELDS:      'Vui lòng nhập đầy đủ các trường thông tin bắt buộc.',
  EMAIL_TAKEN:         'Email đã được sử dụng.',
  REGISTER_SUCCESS:    'Đăng ký tài khoản thành công.',
  // Cùng một câu cho email mới và email đã có tài khoản (chống dò email)
  REGISTER_RECEIVED:   'Đã nhận yêu cầu đăng ký. Tài khoản cần quản trị viên phê duyệt trước khi đăng nhập.',
  SESSION_EXPIRED:     'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  LOGIN_SUCCESS:       'Đăng nhập thành công.',
  LOGIN_MISSING:       'Vui lòng nhập đầy đủ Email/Tên và Mật khẩu.',
  LOGIN_WRONG:         'Tài khoản hoặc mật khẩu không chính xác.',
  LOGIN_PENDING:       'Tài khoản của bạn đang chờ quản trị viên duyệt.',
  JWT_NOT_CONFIGURED:  'JWT_SECRET chưa được cấu hình.',

  // Note
  NOTE_NOT_FOUND:      'Không tìm thấy ghi chú.',
  NOTE_MISSING_FIELDS: 'Ghi chú phải gắn với một bài đăng hoặc chiến dịch, và có nội dung.',
  NOTE_EMPTY_CONTENT:  'Content không được trống.',
  NOTE_FORBIDDEN:      'Bạn không có quyền thao tác ghi chú này.',
  NOTE_DELETED:        'Xóa ghi chú thành công.',

  // Notification
  NOTIFICATION_NOT_FOUND: 'Không tìm thấy thông báo.',
  NOTIFICATION_ALL_READ:  'Đã đánh dấu tất cả thông báo là đã đọc.',

  // System
  SYSTEM_ERROR: 'Lỗi hệ thống.',
} as const;

// ─── NOTIFICATION TEMPLATES ───────────────────────────────────────────────────

export const NOTIFY = {
  mention: (authorName: string, targetLabel: string, targetTitle: string) => ({
    title: `Bạn được tag bởi ${authorName}`,
    content: `${authorName} đã nhắc đến bạn trong ghi chú ${targetLabel} "${targetTitle}".`,
  }),
} as const;