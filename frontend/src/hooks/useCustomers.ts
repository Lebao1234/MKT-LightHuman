import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { withErrorMessage } from '../lib/errors';
import type { Paginated } from '../types/media';
import type {
  Customer,
  CustomerContact,
  CustomerDocument,
  CustomerStage,
  CustomerStatus,
  CustomerType,
} from '../types/customer';

/* ==========================================================================
   DỮ LIỆU KHÁCH HÀNG
   --------------------------------------------------------------------------
   Mọi lời gọi API khách hàng, người liên hệ, file đính kèm. Lỗi ném ra đã là
   câu tiếng Việt (withErrorMessage) để component đưa thẳng vào notify.error.
   ========================================================================== */

const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') search.append(k, String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
};

const useInvalidate = () => {
  const qc = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] })));
};

export interface CustomerFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: CustomerStatus | '';
  stage?: CustomerStage | '';
  customer_type?: CustomerType | '';
}

export const useCustomers = (filters: CustomerFilters = {}) =>
  useQuery({
    queryKey: ['customers', filters],
    placeholderData: keepPreviousData,
    queryFn: () =>
      withErrorMessage(
        async () => (await api.get<Paginated<Customer>>(`/customers${qs({ limit: 50, ...filters })}`)).data,
        'Không tải được danh sách khách hàng.'
      ),
  });

export const useCustomer = (id: number | null) =>
  useQuery({
    queryKey: ['customer', id],
    enabled: Boolean(id),
    queryFn: () =>
      withErrorMessage(async () => (await api.get<Customer>(`/customers/${id}`)).data, 'Không tải được khách hàng.'),
  });

export type ContactInput = {
  name?: string;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
  is_primary?: boolean;
  note?: string | null;
};

export type CustomerInput = {
  name?: string;
  customer_type?: CustomerType;
  industry?: string | null;
  business_field?: string | null;
  address?: string | null;
  tax_code?: string | null;
  status?: CustomerStatus;
  stage?: CustomerStage;
  website?: string | null;
  note?: string | null;
  owner_id?: number | null;
  /** Chỉ dùng khi tạo mới */
  contacts?: ContactInput[];
};

export const useSaveCustomer = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...data }: CustomerInput & { id?: number }) =>
      withErrorMessage(
        async () =>
          (id ? await api.put<Customer>(`/customers/${id}`, data) : await api.post<Customer>('/customers', data)).data,
        'Không lưu được khách hàng.'
      ),
    onSuccess: () => invalidate('customers', 'customer'),
  });
};

export const useDeleteCustomer = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: number) => withErrorMessage(() => api.delete(`/customers/${id}`), 'Không xoá được khách hàng.'),
    onSuccess: () => invalidate('customers'),
  });
};

// ─── Người liên hệ ───────────────────────────────────────────────────────────

export const useSaveContact = (customerId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...data }: ContactInput & { id?: number }) =>
      withErrorMessage(
        async () =>
          (id
            ? await api.put<CustomerContact>(`/customers/${customerId}/contacts/${id}`, data)
            : await api.post<CustomerContact>(`/customers/${customerId}/contacts`, data)
          ).data,
        'Không lưu được người liên hệ.'
      ),
    onSuccess: () => invalidate('customer', 'customers'),
  });
};

export const useDeleteContact = (customerId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (contactId: number) =>
      withErrorMessage(() => api.delete(`/customers/${customerId}/contacts/${contactId}`), 'Không xoá được người liên hệ.'),
    onSuccess: () => invalidate('customer', 'customers'),
  });
};

// ─── File đính kèm ───────────────────────────────────────────────────────────

export const useUploadCustomerDocument = (customerId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (file: File) =>
      withErrorMessage(async () => {
        const form = new FormData();
        form.append('file', file);
        return (
          await api.post<CustomerDocument>(`/customers/${customerId}/documents`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
        ).data;
      }, 'Không tải được tệp lên.'),
    onSuccess: () => invalidate('customer', 'customers'),
  });
};

export const useDeleteCustomerDocument = (customerId: number) => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (documentId: number) =>
      withErrorMessage(() => api.delete(`/customers/${customerId}/documents/${documentId}`), 'Không xoá được tệp.'),
    onSuccess: () => invalidate('customer', 'customers'),
  });
};
