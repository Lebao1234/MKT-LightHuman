import React from 'react';
import { useMediaOptions } from '../../hooks/useMedia';
import { POST_TYPE_LABEL } from '../../types/media';

/* ==========================================================================
   Ô CHỌN "GẮN VỚI" — bài đăng hoặc chiến dịch
   --------------------------------------------------------------------------
   Thay cho ô "Gắn với khách hàng" của CRM cũ. Một <select> duy nhất, giá trị
   mã hoá thành `post:12` / `campaign:3` / '' để khỏi phải giữ hai state.
   Dùng ở form công việc, lịch và ghi chú cá nhân.
   ========================================================================== */

/** Các <option> cho ô chọn, đặt bên trong một <select>. */
export const TargetOptions: React.FC<{ emptyLabel?: string }> = ({ emptyLabel = 'Không gắn' }) => {
  const { data, isLoading } = useMediaOptions();
  return (
    <>
      <option value="">{isLoading ? 'Đang tải…' : emptyLabel}</option>
      {data && data.posts.length > 0 && (
        <optgroup label="Bài đăng">
          {data.posts.map((p) => (
            <option key={`p${p.id}`} value={`post:${p.id}`}>
              {POST_TYPE_LABEL[p.type]} · {p.title}
            </option>
          ))}
        </optgroup>
      )}
      {data && data.campaigns.length > 0 && (
        <optgroup label="Chiến dịch">
          {data.campaigns.map((c) => (
            <option key={`c${c.id}`} value={`campaign:${c.id}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
};
