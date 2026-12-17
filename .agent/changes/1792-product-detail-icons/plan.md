# Plan — icon Sửa / Xóa

Issue: #1792 · Status: in-progress · Spec: ./spec.md

1. iOS `apps/mobile/POS ADBD/Viewcontrollers/Products/v2/ProductDetailViewController.swift` (`roundButton`, nút `edit` và `delete`):
   truyền `symbol` cùng `title`: `pencil`, `trash`; icon trái chữ; màu theo `tintColor` (Xóa đỏ).
2. Android `apps/mobile-android/app/src/main/java/com/anyrent/pos/ui/home/v2/ProductDetailScreen.kt` (`RoundButton` Xóa và Sửa):
   `Row { Icon(Icons.Outlined.DeleteOutline / Edit); Text }`.
3. Không thêm chuỗi, không đổi API: không có dòng LOG.

## Verify

- iOS: build Development scheme; chạy trên simulator riêng, mở chi tiết sản phẩm, chụp ảnh.
- Android: `./gradlew :app:testDebugUnitTest :app:assembleDebug`; chạy emulator, chụp ảnh.

## Risks

Nút Xóa rộng thêm ~20pt: kiểm tra vừa màn nhỏ.

## Rollback

Revert PR.
