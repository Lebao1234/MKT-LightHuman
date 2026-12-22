import { useInfiniteQuery } from '@tanstack/react-query';
import api from '../services/api';
import type { AuditLogFilters, AuditLogPage } from '../types/audit';

const PAGE_SIZE = 50;

/** Nhật ký hoạt động, tải từng trang 50 dòng (phân trang keyset theo id). */
export const useAuditLogs = (filters: AuditLogFilters) =>
  useInfiniteQuery({
    queryKey: ['audit-logs', filters],
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) => {
      const params: Record<string, string | number> = { limit: PAGE_SIZE };
      if (filters.actor_id) params.actor_id = filters.actor_id;
      if (filters.entity) params.entity = filters.entity;
      if (filters.action) params.action = filters.action;
      if (filters.from) params.from = filters.from;
      if (filters.to) params.to = filters.to;
      if (pageParam) params.cursor = pageParam;
      return (await api.get<AuditLogPage>('/audit-logs', { params })).data;
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: 30_000,
  });
