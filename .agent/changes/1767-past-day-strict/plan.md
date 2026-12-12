# Plan #1767

Issue: #1767 · Status: accepted · Spec: ./spec.md · Nhánh: `feat/1767-past-day-strict` (từ `origin/dev`)

## API compatibility (trước khi code)

Xem `api-compat.md` (đối chiếu `origin/main-real`). Dòng `planned` trong `.agent/api-changes/LOG.md`.

## Bước

1. **Tài liệu** (commit 1): `intent.md`, `spec.md`, `plan.md`, `api-compat.md`, dòng LOG.
2. **Test đỏ** (commit 2, Jest, `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`):
   - `tests/order-no-past-pickup.test.ts`: `rejectsPastPickup(orderType, pickup, now, allow)` không còn xét capability
     (spec 1–11), `rejectsPastPickupChange(orderType, stored, sent, now, allow)` (spec 14–26).
   - `tests/order-settings.test.ts`: chữ ký mới.
   - `tests/api-compat/order-no-past-pickup.test.ts` (route thật trên bảng giả): POST không capability bị 400, settings
     không đọc khi không chặn (spec 1–13).
   - `tests/api/order-put-past-pickup.test.ts` (mới, route PUT trên db giả như `order-put-block-pricing`): spec 14–26.
   - Web: `tests/web-create-order-model.test.ts` (`minPickupDay(todayKey, allow)`, `checkDays`/`firstMissing` với
     `keepDay`), `tests/web-date-range-model.test.ts` (`dayAllowed` với `keep`) — spec 27–30.
3. **API** (commit 3, `api-route-standard`, `timezone-dates`): `apps/api/lib/order-pickup-day.ts` (bỏ điều kiện capability,
   thêm `rejectsPastPickupChange`), `apps/api/app/api/orders/route.ts` (gọi chữ ký mới), `apps/api/app/api/orders/[orderId]/route.ts`
   (kiểm tra sau `merchantId`, trước mọi ghi; đọc settings bằng `select: { settings: true }` + `readOrderSettings` chỉ khi sẽ chặn).
   Capability `no-past-orders` giữ nguyên trong danh sách (client vẫn gửi, vô hại).
4. **Web** (commit 4): `apps/client/app/components/date-range/range-model.ts` (`dayAllowed` + `keep`),
   `RangeCalendar.tsx` (prop `keep`), `apps/client/app/orders/create/create-model.ts` (`minPickupDay`, `checkDays`,
   `firstMissing`), `parts.tsx` (`DaysDialog` nhận `keepDay`), `OrderEditor.tsx` (đọc settings cả khi sửa; `keepDay` = ngày giao
   cũ khi sửa). Không chữ mới.
5. **iOS** (commit 5, `mobile-parity`): `Model/ProductsV2.swift` `PickupDayRule` (`calendarMinimum(... keptPickup:)`,
   `canPickup`), `Viewcontrollers/DatePicker/DatePickerViewController.swift` (`dayAllowed`: `shouldSelect`, màu mờ, không tô
   tồn kho), `CartV2ViewController.swift` và `InfoMainViewController.swift` (truyền ngày giao cũ `editOriginal.pickupPlanAt`).
   Test `POS ADBDTests/ShopTimeZoneTests.swift`.
6. **Android** (commit 6): `domain/orders/PickupDayRule.kt` (`minPickupDay(allowPast, today)`, `keptPickupDay`, `isPickable`),
   `data/CartStore.kt`, `ui/common/AppDateRangePickerSheet.kt` (`keepDate`), `CartV2Screen.kt`, `CartCheckoutScreen.kt`.
   Test `PickupDayRuleTest.kt`, `PastDatesSettingTest.kt`.
7. **Kiểm tra** (`verify-change`): Jest các file đụng + cổng `locales-valid-json locales-complete android-strings
   mobile-error-catalog hardcoded-vietnamese no-raw-server-errors` ở hai TZ; `tsc` api + client so với `origin/dev`;
   `next lint --file`; Android `:app:testDebugUnitTest :app:assembleDebug`; iOS build + test đơn vị trên simulator riêng.
8. **E2E có cửa sổ**: DB riêng `anyrent_1767_e2e`, API cổng 3212, web 3216; curl (tắt / bật, POST có / không capability,
   PUT đổi / không đổi ngày đã qua); web Chrome có giao diện (lịch tạo + sửa, tắt và bật); iOS Simulator và Android emulator
   (lịch giỏ + lịch sửa đơn khi tắt). Xem mọi ảnh chụp.

## Rủi ro

- App cũ trước #1685: tạo / sửa đơn ngày quá khứ bị từ chối, câu lỗi có thể chung chung (chủ shop chấp nhận).
- App rất cũ gửi ngày theo múi giờ điện thoại ngoài VN (trước #596) có thể gửi ngày giao lệch một ngày khi sửa đơn
  quá khứ mà không đổi ngày → bị chặn. Hiếm (shop ở VN); ghi trong `api-compat.md`.
- Không migration, không env.

## Rollback

Revert PR. Không dữ liệu nào bị ghi khác đi (chỉ thêm từ chối).
