# Plan #1698

## API compatibility (trước khi code; xem `api-compat-review`)
Đối chiếu `origin/main-real`:
- `POST /api/orders` (`apps/api/app/api/orders/route.ts`): trên `main-real` chưa có nhánh `PICKUP_DATE_IN_PAST` (thêm ở #1686, chưa lên production lúc này đã lên qua #1697). App cài sẵn: iOS `DepositPlan.swift:21` và Android `DepositPlan.kt:27` không gửi `no-past-orders`, nên `rejectsPastPickup` luôn `false` với họ, cả trước và sau. Công tắc chỉ làm nhánh từ chối hẹp hơn: không thể tạo thêm lỗi mới.
- `GET/PUT /api/settings/orders`: route mới, app cũ không gọi.
- Không đổi field, kiểu, mã lỗi. Không migration, không env. Rủi ro: thấp.

## Bước
1. API (TDD): `apps/api/lib/order-settings.ts` (`readOrderSettings`, `mergeOrderSettings`), route `settings/orders`, nhánh trong `POST /api/orders` (đọc `settings` của merchant chỉ khi client có capability và là đơn thuê ngày quá khứ, để không thêm truy vấn cho đường thường), `response-builder.ts` + `errors.json`, `LOG.md`.
2. `packages/utils`: `ordersSettingsApi` (`get`, `update`) + cấu hình đường dẫn.
3. Web: `useOrderSettings`, tab Đơn hàng, chuyển "Nhận đặt online" và "Cho đặt trùng lịch", `minDay`, i18n 12 ngôn ngữ, test model.
4. iOS rồi Android: song song, worktree riêng, không push, không tăng version.
5. Chạy Jest `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`, type-check, `locales-valid-json`, `mobile-error-catalog`.
