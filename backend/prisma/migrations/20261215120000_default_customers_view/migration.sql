-- Cấp quyền xem & thêm khách hàng cho mọi tài khoản vai trò `user` hiện có
-- (khớp DEFAULT_USER_PERMISSIONS mới). Admin/leader có sẵn mọi quyền nên bỏ qua.
UPDATE "users"
SET "permissions" = array_append("permissions", 'customers.view')
WHERE "role" = 'user'
  AND NOT ('customers.view' = ANY("permissions"));
