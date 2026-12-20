import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { JSONContent } from '@tiptap/react';
import api from '../services/api';
import { withErrorMessage } from '../lib/errors';
import type { PostType } from '../types/media';

/* Sổ bài đăng — văn bản theo kênh × tháng và lệnh đồng bộ sang Bài đăng. */

export interface ChannelDocumentMeta {
  channel_id: number;
  year: number;
  month: number;
  post_count: number;
  /** 0 = chưa từng lưu. */
  version: number;
  updated_at: string | null;
  updated_by: { id: number; name: string } | null;
}

export interface ChannelDocument extends ChannelDocumentMeta {
  content: JSONContent | null;
}

export type NotebookSyncStatus = 'create' | 'update' | 'same' | 'forbidden' | 'duplicate';

export interface NotebookSyncItem {
  key: string;
  url: string;
  published_at: string | null;
  content: string;
  type?: PostType;
}

export interface NotebookSyncResult {
  dry_run: boolean;
  created: number;
  updated: number;
  results: { key: string; status: NotebookSyncStatus; post_id: number | null }[];
}

export const channelDocumentKey = (channelId: number, year: number, month: number) =>
  ['channelDocument', channelId, year, month] as const;

const docPath = (channelId: number, year: number, month: number) => `/channels/${channelId}/documents/${year}/${month}`;

export const useChannelDocuments = (year: number, month: number) =>
  useQuery({
    queryKey: ['channelDocuments', year, month],
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<ChannelDocumentMeta[]>('/channel-documents', { params: { year, month } })).data,
        'Không tải được danh sách sổ bài đăng.',
      ),
  });

export const useChannelDocument = (channelId: number | null, year: number, month: number) =>
  useQuery({
    queryKey: channelDocumentKey(channelId ?? 0, year, month),
    enabled: channelId !== null,
    // Trình soạn thảo chỉ đọc nội dung một lần lúc mở; tải lại ngầm không có
    // tác dụng mà còn dễ gây hiểu lầm về phiên bản.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<ChannelDocument>(docPath(channelId!, year, month))).data,
        'Không tải được văn bản của kênh.',
      ),
  });

/** Lưu văn bản; ném AxiosError 409 khi người khác đã lưu bản mới hơn. */
export const saveChannelDocument = async (
  channelId: number,
  year: number,
  month: number,
  body: { content: JSONContent; post_count: number; base_version: number },
) => (await api.put<ChannelDocumentMeta>(docPath(channelId, year, month), body)).data;

export const syncChannelDocument = (
  channelId: number,
  year: number,
  month: number,
  items: NotebookSyncItem[],
  dryRun: boolean,
) =>
  withErrorMessage(
    async () => (await api.post<NotebookSyncResult>(`${docPath(channelId, year, month)}/sync`, { items, dry_run: dryRun })).data,
    dryRun ? 'Không kiểm tra được trạng thái đồng bộ.' : 'Không đồng bộ được sang Bài đăng.',
  );

/** Xem trước bài nào sẽ được tạo / cập nhật — không ghi gì. */
export const useNotebookSyncPreview = (
  channelId: number,
  year: number,
  month: number,
  items: NotebookSyncItem[],
  itemsKey: string,
) =>
  useQuery({
    queryKey: ['notebookSyncPreview', channelId, year, month, itemsKey],
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    queryFn: () => syncChannelDocument(channelId, year, month, items, true),
  });
