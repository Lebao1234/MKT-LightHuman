import mongoose, { Document, Schema } from 'mongoose';

/**
 * Một phiên đăng nhập (refresh token).
 *
 * Chỉ lưu BĂM SHA-256 của token, không lưu token gốc: lộ bảng này cũng không
 * dùng được để đăng nhập. Mỗi lần làm mới, phiên cũ bị đánh dấu `revoked_at`
 * và một phiên mới cùng `family_id` được tạo (xoay vòng token). Nếu một token
 * đã bị xoay mà vẫn được gửi lên lần nữa, nghĩa là có người giữ bản sao —
 * toàn bộ họ phiên đó bị thu hồi.
 *
 * Lưu ở MongoDB (đã dùng cho thông báo) để không phải đổi schema Postgres.
 */
export interface IRefreshSession extends Document {
  user_id:     number;
  token_hash:  string;
  family_id:   string;
  expires_at:  Date;
  revoked_at:  Date | null;
  /** rotated: đã đổi sang token mới · reuse: phát hiện dùng lại · logout · revoked_all */
  revoked_reason: 'rotated' | 'reuse' | 'logout' | 'revoked_all' | null;
  user_agent:  string | null;
  ip:          string | null;
  created_at:  Date;
}

const RefreshSessionSchema = new Schema<IRefreshSession>(
  {
    user_id:    { type: Number, required: true, index: true },
    token_hash: { type: String, required: true, unique: true },
    family_id:  { type: String, required: true, index: true },
    // MongoDB tự xoá bản ghi khi quá hạn (TTL index)
    expires_at: { type: Date, required: true, index: { expires: 0 } },
    revoked_at: { type: Date, default: null },
    revoked_reason: { type: String, default: null },
    user_agent: { type: String, default: null },
    ip:         { type: String, default: null },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } }
);

export const RefreshSession = mongoose.model<IRefreshSession>('RefreshSession', RefreshSessionSchema);
