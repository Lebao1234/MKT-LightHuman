---
trigger: always_on
description: Quy tắc Spec-Driven Development bắt buộc trước khi code bất kỳ tính năng, API, schema hay thay đổi không nhỏ nào trong LightHuman.
---

# Spec-Driven Development — quy tắc bắt buộc

Nguồn chuẩn đầy đủ (quy trình, bản đồ kiến trúc, rào chắn, lệnh kiểm chứng, bảng skill): **`.claude/agents/lighthuman-coder.md`**. Mọi việc code trong repo này — dù làm trực tiếp hay giao cho agent `lighthuman-coder` — đều theo file đó. Tóm tắt:

1. **Khảo sát, không đoán**: đọc code ở mọi tầng bị ảnh hưởng (prisma → schemas → routes → controllers → permissions → frontend types/hooks/pages); hỏi khi ý định chưa rõ mà ảnh hưởng kết quả.
2. **Spec trước khi code**: mục tiêu & phạm vi · hợp đồng & luồng dữ liệu · rào chắn bị ảnh hưởng · UI tiếng Việt · checklist nhiệm vụ + tiêu chí nghiệm thu.
3. **Làm đúng spec**: lệch thì sửa spec trước; sửa file nào thì sửa luôn file phụ thuộc.
4. **Kiểm chứng sau lần sửa cuối**: `cd backend && npx tsc --noEmit` (+ `npx prisma validate` nếu đổi schema, + `npm run test:api` nếu đổi hành vi API) và `cd frontend && npm run lint && npm run build`. Không chạy `prisma migrate deploy` / `backend npm run build` với `.env` thật khi chưa được đồng ý.

Rào chắn không được nới (chi tiết ở agent): `authenticateToken` + `approvedUser`, `requireSameOriginRequest`, `invalidateUserStatus`, đồng bộ `Role`/`ALL_PERMISSIONS` ở 3 nơi, kiểm quyền theo đối tượng trong controller, `HybridRateLimitStore` + `UPLOAD_PATHS`, access token chỉ trong bộ nhớ qua `services/api.ts`, không thêm lại chat/MongoDB/@mention, UI và thông báo bằng tiếng Việt.
