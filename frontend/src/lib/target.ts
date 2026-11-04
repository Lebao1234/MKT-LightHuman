import { useMediaOptions } from '../hooks/useMedia';

/* Giá trị ô chọn "Gắn với": `post:12` / `campaign:3` / '' — xem components/common/TargetOptions. */

export type TargetValue = '' | `post:${number}` | `campaign:${number}`;

export interface TargetIds {
  post_id: number | null;
  campaign_id: number | null;
}

export const encodeTarget = (t: { post_id?: number | null; campaign_id?: number | null } | null | undefined): TargetValue =>
  t?.post_id ? `post:${t.post_id}` : t?.campaign_id ? `campaign:${t.campaign_id}` : '';

export const decodeTarget = (v: string): TargetIds => {
  const [kind, raw] = v.split(':');
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return { post_id: null, campaign_id: null };
  return { post_id: kind === 'post' ? id : null, campaign_id: kind === 'campaign' ? id : null };
};

/** Tên hiển thị của lựa chọn đang chọn, để lưu kèm (ghi chú cá nhân lưu cục bộ). */
export const useTargetName = () => {
  const { data } = useMediaOptions();
  return (v: string): string | null => {
    const { post_id, campaign_id } = decodeTarget(v);
    if (post_id) return data?.posts.find((p) => p.id === post_id)?.title ?? null;
    if (campaign_id) return data?.campaigns.find((c) => c.id === campaign_id)?.name ?? null;
    return null;
  };
};
