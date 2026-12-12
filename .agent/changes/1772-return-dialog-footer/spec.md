# Spec — #1772

1. `ActionDialog` takes `roomy`: 640px on ≥ sm, otherwise 480px (was 460px). Phone: full width bottom sheet, unchanged.
2. `roomy` on: Giao đồ, Nhận trả (receive and settle), create-order confirm, installment collect and edit. Not on: cancel order, cancel installment.
3. Return dialog with "Nhận đồ, hoàn tiền sau": ≥ sm one row, right-aligned, same height (44px), no wrapping: Đóng · Nhận đồ, hoàn tiền sau · confirm. < sm: three full-width buttons, top to bottom: confirm, Nhận đồ, hoàn tiền sau, Đóng.
4. Other footers keep Đóng + main button, right-aligned.

Out of scope: iOS / Android (native sheets), dialogs built on `Modal`.
