# Plan #1706

## API compatibility (trước khi code; xem `api-compat-review`)
Đối chiếu `origin/main-real`:
- `PUT /api/settings/orders`: `putSchema` strict, bắt buộc `allowPastDates` (`apps/api/app/api/settings/orders/route.ts:17`). Đổi thành hai khoá tuỳ chọn, ít nhất một. Người gọi cũ: iOS `ScheduleConflict.swift:241` gửi `{ allowPastDates }`; Android `PastDatesSetting.kt:11` gửi `{ allowPastDates }`; web `apps/client/app/settings/sections.tsx:1417`. Vẫn `200`, chỉ ghi `allowPastDates`, giữ `showFullPhone`.
- `GET /api/settings/orders`: thêm `showFullPhone`. iOS `OrderSettings` chỉ decode `allowPastDates` (`ScheduleConflict.swift:219-227`), Android chỉ đọc `allowPastDates`, web kiểu `ShopOrderSettings` (`packages/utils/src/api/settings.ts:32`): khoá lạ bỏ qua.
- Không đổi response đơn (`customerPhone` đã có ở `GET /api/orders` và hàng Việc cần làm). Không migration, không env, không mã lỗi mới. Rủi ro: thấp.

## Bước
1. API (test trước): `lib/order-settings.ts` (`readOrderSettings` thêm `showFullPhone`, `mergeOrderSettings` chỉ ghi khoá có), `putSchema`, `tests/order-settings.test.ts`, `tests/api/order-settings-route.test.ts`, dòng `LOG.md`.
2. iOS: `OrderSettings.showFullPhone`, `RowPhoneSetting` (đọc cùng GET), `OrdersHomeLogic.rowPhone`, nhãn số trong `OrderRowCell`, công tắc trong `SettingsDetailV2`, chuỗi 12 ngôn ngữ, test logic.
3. Android: giống iOS (iOS là chuẩn).
4. Chạy Jest (`TZ=UTC`, `TZ=Asia/Ho_Chi_Minh`), type-check API, build iOS + test logic, build Android + unit test. Chụp màn hình simulator/emulator cho chủ shop.
