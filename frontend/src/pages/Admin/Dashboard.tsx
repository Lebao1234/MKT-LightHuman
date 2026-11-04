import React, { useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { isManagerRole, roleLabel } from '../../constants/roles';
import { DataTable, Column } from '../../components/Table/DataTable';
import api from '../../services/api';
import {
  Search, CheckCircle, Shield, Trash2, ShieldAlert
} from 'lucide-react';
import { AdminUser } from '../../types';
import { useQueryClient } from '@tanstack/react-query';
import { useUsers } from '../../hooks/useUsers';
import { AppLayout } from '../../components/Layout/AppLayout';
import { notify, confirmDialog } from '../../lib/notify';

export const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');

  // Dùng chung query key ['users'] với các màn hình khác, thay vì tự gọi
  // `/users` trong useEffect và giữ một bản sao state riêng.
  const queryClient = useQueryClient();
  const { users, loading } = useUsers();

  // Mọi thao tác quản trị đều làm mới danh sách dùng chung. Trước đây mỗi
  // handler tự vá mảng trong state cục bộ, nên các màn hình khác vẫn đọc dữ
  // liệu cũ cho tới lần tải lại trang tiếp theo.
  const invalidateUsers = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['users'] });
  }, [queryClient]);

  const handleApprove = useCallback(async (id: number) => {
    try {
      await api.patch(`/users/${id}/approve`);
      invalidateUsers();
    } catch (err) {
      console.error('Lỗi duyệt user:', err);
      notify.error('Không thể duyệt người dùng này.');
    }
  }, [invalidateUsers]);


  const handleDelete = useCallback(async (id: number) => {
    if (!(await confirmDialog({ title: 'Xoá người dùng vĩnh viễn?', message: 'Thao tác này không thể hoàn tác.', danger: true }))) return;

    try {
      await api.delete(`/users/${id}`);
      invalidateUsers();
    } catch (err) {
      console.error('Lỗi xóa user:', err);
      notify.error('Không thể xoá người dùng.');
    }
  }, [invalidateUsers]);

  // useMemo: tránh filter lại mỗi lần component re-render vì lý do khác
  const filteredUsers = useMemo(() =>
    users.filter(u =>
      u.role !== 'admin' && (
        (u.name && u.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        u.email.toLowerCase().includes(searchQuery.toLowerCase())
      )
    ),
    [users, searchQuery]
  );

  // useMemo: columns chứa closures với handlers — memoize để DataTable không mất tối ưu
  const columns = useMemo<Column<AdminUser>[]>(() => [
    { key: 'id', title: 'ID', width: '50px' },
    {
      key: 'name',
      title: 'Người dùng',
      render: (u) => (
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-medium text-fg dark:text-fg">{u.name || 'Chưa cập nhật'}</span>
          <span className="text-xs text-fg-subtle dark:text-fg-subtle">{u.email}</span>
        </div>
      )
    },
    {
      key: 'role',
      title: 'Quyền',
      render: (u) => (
        <span className="inline-flex h-[22px] items-center rounded-chip border border-line px-2 text-[11px]
          text-fg-body dark:border-line-input dark:text-fg-body">
          {roleLabel(u.role)}
        </span>
      )
    },
    {
      key: 'approved',
      title: 'Trạng thái',
      render: (u) => (
        <span className="flex items-center gap-2">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: u.approved ? '#1a7f4b' : '#b5730f' }}
          />
          {u.approved ? 'Đã duyệt' : 'Chờ duyệt'}
        </span>
      )
    },
    {
      key: 'actions' as keyof AdminUser,
      title: 'Thao tác',
      render: (u) => (
        <div className="flex items-center gap-1">
          {!u.approved && (
            <button
              onClick={() => handleApprove(u.id)}
              className="flex h-7 w-7 items-center justify-center rounded-control text-fg-subtle transition
                hover:bg-raised hover:text-ok dark:text-fg-subtle dark:hover:bg-raised"
              title="Phê duyệt tài khoản"
            >
              <CheckCircle className="h-4 w-4" strokeWidth={1.7} />
            </button>
          )}
          {/* Có 3 vai trò nên không bật/tắt tại chỗ nữa — chọn vai trò ở trang Phân quyền */}
          <button
            onClick={() => navigate(`/admin/roles?q=${encodeURIComponent(u.email)}`)}
            className="flex h-7 w-7 items-center justify-center rounded-control text-fg-subtle transition
              hover:bg-raised hover:text-fg dark:text-fg-subtle dark:hover:bg-raised dark:hover:text-fg"
            title="Đổi vai trò"
          >
            {isManagerRole(u.role) ? <ShieldAlert className="h-4 w-4" strokeWidth={1.7} /> : <Shield className="h-4 w-4" strokeWidth={1.7} />}
          </button>
          <button
            onClick={() => handleDelete(u.id)}
            className="flex h-7 w-7 items-center justify-center rounded-control text-fg-subtle transition
              hover:bg-raised hover:text-danger dark:text-fg-subtle dark:hover:bg-raised"
            title="Xóa tài khoản"
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )
    }
  ], [handleApprove, handleDelete, navigate]);

  return (
    <AppLayout>
      {/* Main Workspace Content */}
      <div className="flex flex-col gap-[18px]">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-1">
            <h1 className="text-[19px] font-semibold tracking-[-0.01em] text-fg dark:text-fg">
              Người dùng hệ thống
            </h1>
            <p className="tnum text-xs text-fg-subtle dark:text-fg-subtle">
              {filteredUsers.length} tài khoản · {filteredUsers.filter((u) => !u.approved).length} chờ duyệt
            </p>
          </div>

          <div className="relative w-full sm:ml-auto sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-fg-faint" strokeWidth={1.9} />
            <input
              type="text"
              placeholder="Tìm theo tên hoặc email…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-[30px] w-full rounded-control border border-line bg-surface pl-8 pr-3 text-xs
                text-fg placeholder-fg-faint dark:border-line dark:bg-surface dark:text-fg"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredUsers}
          keyExtractor={(u) => u.id.toString()}
          isLoading={loading}
          emptyMessage="Không có người dùng nào."
        />
      </div>
    </AppLayout>
  );
};
