import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

/* Tuỳ chọn nhận email (lưu theo tài khoản ở backend: users.email_opt_out). */

export type EmailKind = 'task_assigned' | 'task_overdue' | 'overdue_digest' | 'campaign_new';

export interface EmailPreferences {
  email: string;
  /** Các loại email đã TẮT */
  opt_out: EmailKind[];
  /** Server đã cấu hình dịch vụ gửi mail chưa */
  mail_enabled: boolean;
}

export const EMAIL_KIND_OPTIONS: { key: EmailKind; label: string; description: string }[] = [
  {
    key: 'task_assigned',
    label: 'Được giao việc / thêm phối hợp',
    description: 'Khi ai đó giao công việc cho bạn hoặc thêm bạn làm người phối hợp',
  },
  {
    key: 'task_overdue',
    label: 'Công việc quá hạn',
    description: 'Ngay khi việc bạn làm (hoặc bạn giao) bị trễ hạn mà chưa hoàn thành',
  },
  {
    key: 'overdue_digest',
    label: 'Tóm tắt việc quá hạn lúc 8h sáng',
    description: 'Mỗi sáng một mail liệt kê việc còn quá hạn (quản lý nhận bản tổng hợp cả team)',
  },
  {
    key: 'campaign_new',
    label: 'Chiến dịch mới',
    description: 'Khi có người trong team tạo chiến dịch truyền thông mới',
  },
];

const KEY = ['emailPreferences'] as const;

export const useEmailPreferences = () =>
  useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<EmailPreferences>('/notifications/email-preferences')).data,
    staleTime: 5 * 60_000,
  });

export const useSaveEmailPreferences = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (opt_out: EmailKind[]) =>
      (await api.put<{ opt_out: EmailKind[] }>('/notifications/email-preferences', { opt_out })).data,
    // Bật/tắt phản hồi ngay, lỗi thì trả về trạng thái cũ
    onMutate: async (opt_out) => {
      await qc.cancelQueries({ queryKey: KEY });
      const prev = qc.getQueryData<EmailPreferences>(KEY);
      if (prev) qc.setQueryData<EmailPreferences>(KEY, { ...prev, opt_out });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(KEY, ctx.prev);
    },
  });
};
