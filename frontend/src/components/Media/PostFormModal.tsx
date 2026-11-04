import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Field, inputClass, Modal, SelectInput, textareaClass } from './MediaUi';
import { primaryButton, toolbarButton } from '../common/ui';
import { notify } from '../../lib/notify';
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '../../utils/datetime';
import { useCampaigns, useChannels, useSavePost, useTags } from '../../hooks/useMedia';
import {
  PLATFORM_LABEL,
  POST_STATUSES,
  POST_STATUS_LABEL,
  POST_TYPES,
  POST_TYPE_LABEL,
  type Post,
  type PostStatus,
  type PostType,
} from '../../types/media';

interface Props {
  post?: Post | null;
  /** Giá trị mặc định khi tạo mới (ví dụ tạo từ trang Video thì type = VIDEO) */
  defaults?: Partial<Pick<Post, 'type' | 'status' | 'campaign_id' | 'channel_id'>>;
  onClose: () => void;
  onSaved?: (post: Post) => void;
}

export const PostFormModal: React.FC<Props> = ({ post, defaults, onClose, onSaved }) => {
  const { data: channels = [] } = useChannels();
  const { data: campaigns } = useCampaigns({ limit: 200 });
  const { data: allTags = [] } = useTags();
  const save = useSavePost();

  const [form, setForm] = useState({
    title:         post?.title ?? '',
    type:          (post?.type ?? defaults?.type ?? 'ARTICLE') as PostType,
    status:        (post?.status ?? defaults?.status ?? 'IDEA') as PostStatus,
    channel_id:    String(post?.channel_id ?? defaults?.channel_id ?? ''),
    campaign_id:   String(post?.campaign_id ?? defaults?.campaign_id ?? ''),
    url:           post?.url ?? '',
    thumbnail_url: post?.thumbnail_url ?? '',
    scheduled_at:  toDateTimeLocalValue(post?.scheduled_at),
    published_at:  toDateTimeLocalValue(post?.published_at),
    content:       post?.content ?? '',
  });
  const [tags, setTags] = useState<string[]>(post?.tags.map((t) => t.name) ?? []);
  const [tagInput, setTagInput] = useState('');

  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));

  const addTag = (raw: string) => {
    const name = raw.trim().replace(/^#/, '');
    if (!name) return;
    if (!tags.some((t) => t.toLowerCase() === name.toLowerCase())) setTags([...tags, name]);
    setTagInput('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return notify.error('Vui lòng nhập tiêu đề bài đăng.');

    try {
      const saved = await save.mutateAsync({
        id: post?.id,
        title:         form.title.trim(),
        type:          form.type,
        status:        form.status,
        channel_id:    form.channel_id ? Number(form.channel_id) : null,
        campaign_id:   form.campaign_id ? Number(form.campaign_id) : null,
        url:           form.url.trim() || null,
        thumbnail_url: form.thumbnail_url.trim() || null,
        scheduled_at:  fromDateTimeLocalValue(form.scheduled_at),
        // Để trống khi chuyển sang "Đã đăng" thì máy chủ tự lấy thời điểm hiện tại
        published_at:  fromDateTimeLocalValue(form.published_at),
        content:       form.content.trim() || null,
        tags,
      });
      notify.success(post ? 'Đã cập nhật bài đăng.' : 'Đã tạo bài đăng.');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      notify.error(err, 'Không lưu được bài đăng.');
    }
  };

  const tagSuggestions = allTags
    .filter((t) => t.name.toLowerCase().includes(tagInput.toLowerCase()) && !tags.includes(t.name))
    .slice(0, 6);

  return (
    <Modal
      title={post ? 'Sửa bài đăng' : 'Tạo bài đăng'}
      onClose={onClose}
      width="lg"
      footer={
        <>
          <button type="button" className={toolbarButton} onClick={onClose}>Huỷ</button>
          <button type="submit" form="post-form" className={primaryButton} disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : post ? 'Lưu thay đổi' : 'Tạo bài đăng'}
          </button>
        </>
      }
    >
      <form id="post-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Tiêu đề" required className="sm:col-span-2">
          <input className={inputClass} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="VD: Video giới thiệu văn hoá LightHuman" autoFocus />
        </Field>

        <Field label="Loại nội dung">
          <SelectInput value={form.type} onChange={(e) => set('type', e.target.value)}>
            {POST_TYPES.map((t) => <option key={t} value={t}>{POST_TYPE_LABEL[t]}</option>)}
          </SelectInput>
        </Field>

        <Field label="Trạng thái">
          <SelectInput value={form.status} onChange={(e) => set('status', e.target.value)}>
            {POST_STATUSES.map((s) => <option key={s} value={s}>{POST_STATUS_LABEL[s]}</option>)}
          </SelectInput>
        </Field>

        <Field label="Kênh đăng">
          <SelectInput value={form.channel_id} onChange={(e) => set('channel_id', e.target.value)}>
            <option value="">Chưa chọn kênh</option>
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name} · {PLATFORM_LABEL[c.platform]}</option>)}
          </SelectInput>
        </Field>

        <Field label="Chiến dịch">
          <SelectInput value={form.campaign_id} onChange={(e) => set('campaign_id', e.target.value)}>
            <option value="">Không thuộc chiến dịch nào</option>
            {(campaigns?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectInput>
        </Field>

        <Field label="Lịch đăng dự kiến">
          <input type="datetime-local" className={inputClass} value={form.scheduled_at} onChange={(e) => set('scheduled_at', e.target.value)} />
        </Field>

        <Field label="Thời điểm đã đăng" hint="Để trống khi chọn “Đã đăng” sẽ lấy thời điểm hiện tại.">
          <input type="datetime-local" className={inputClass} value={form.published_at} onChange={(e) => set('published_at', e.target.value)} />
        </Field>

        <Field label="Link bài đăng" hint="Dùng để khớp số liệu khi import CSV." className="sm:col-span-2">
          <input type="url" className={inputClass} value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://…" />
        </Field>

        <Field label="Ảnh thumbnail (link)" className="sm:col-span-2">
          <input type="url" className={inputClass} value={form.thumbnail_url} onChange={(e) => set('thumbnail_url', e.target.value)} placeholder="https://…" />
        </Field>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-xs font-medium text-fg-body">Tag / trụ cột nội dung</span>
          <div className="flex flex-wrap items-center gap-1.5 rounded-control border border-line bg-surface px-2 py-1.5">
            {tags.map((t) => (
              <span key={t} className="inline-flex h-6 items-center gap-1 rounded-chip bg-raised px-2 text-xs text-fg-body">
                #{t}
                <button type="button" aria-label={`Bỏ tag ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))} className="text-fg-faint hover:text-danger">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <input
              className="h-6 min-w-[140px] flex-1 bg-transparent text-sm text-fg placeholder:text-fg-faint focus:outline-none"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  addTag(tagInput);
                } else if (e.key === 'Backspace' && !tagInput && tags.length) {
                  setTags(tags.slice(0, -1));
                }
              }}
              placeholder={tags.length ? '' : 'Gõ tên tag rồi Enter'}
            />
          </div>
          {tagInput && tagSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tagSuggestions.map((t) => (
                <button key={t.id} type="button" onClick={() => addTag(t.name)} className="h-6 rounded-chip border border-line px-2 text-xs text-fg-subtle hover:border-line-strong hover:text-fg">
                  #{t.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <Field label="Nội dung / kịch bản" className="sm:col-span-2">
          <textarea rows={6} className={textareaClass} value={form.content} onChange={(e) => set('content', e.target.value)} placeholder="Caption, kịch bản, ghi chú sản xuất…" />
        </Field>
      </form>
    </Modal>
  );
};
