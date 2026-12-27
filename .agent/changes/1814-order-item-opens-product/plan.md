# Plan — bấm vào món trong chi tiết đơn

Issue: #1814 · Status: accepted · Spec: ./spec.md

## Steps
1. iOS: `OrderDetailViewController.itemRow` thêm tap; hàm thuần quyết định (có `productId` hay không) trong file logic; mở `ProductDetailViewController` sau `ProductService.shared.loadProduct`; lỗi theo catalog.
2. Android: `ItemRow` clickable (`Role.Button`, `onClickLabel`); `OrderDetailV2Screen` nhận `onOpenProduct`; `AnyRentNavHost` truyền `navigate(Routes.productDetailV2(id))`; hàm thuần trong `OrderDetailLogic.kt`.
3. Test đơn vị mỗi nền tảng; e2e có cửa sổ theo `mobile-e2e-local`.
4. Không có dòng LOG (không đổi API).

## Verify
`xcodebuild … build` + `xcodebuild test -only-testing:"POS ADBDTests/…"`; `./gradlew :app:testDebugUnitTest :app:assembleDebug`.

## Rollback
Revert PR. Không có dữ liệu.
