# Spec — icon Sửa / Xóa

Issue: #1792 · Status: in-progress · Intent: ./intent.md

## Behavior

1. Nút Sửa trên chi tiết sản phẩm có icon bút chì bên trái chữ "Sửa" / "Edit".
2. Nút Xóa có icon thùng rác bên trái chữ "Xóa" / "Delete"; icon và chữ cùng màu đỏ (màu Xóa hiện có).
3. Hai nút vẫn cao 44, bo tròn, nền trắng mờ, đặt trên ảnh như hôm nay; nút Xóa vẫn bên trái nút Sửa.
4. Ai thấy nút nào không đổi (`ProductAccess.canEdit`, `canDelete`); bấm làm đúng việc cũ (mở form Sửa; hỏi lại rồi xóa).
5. VoiceOver / TalkBack đọc nhãn cũ ("Edit product" / "Delete product"); icon không đọc riêng.
6. Chữ dài (tiếng Việt, ngôn ngữ khác) không bị cắt; hai nút vẫn vừa màn nhỏ.

## Out of scope

Form Sửa có bảng loại (#1305), web, API.

## Acceptance

- [ ] iOS: build Development xanh; ảnh chụp chi tiết sản phẩm có 2 nút có icon (simulator).
- [ ] Android: `:app:assembleDebug` và `:app:testDebugUnitTest` xanh; ảnh chụp emulator.
