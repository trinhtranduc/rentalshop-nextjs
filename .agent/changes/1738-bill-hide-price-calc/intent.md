# Bill chỉ in tên món, số lượng và thành tiền (ẩn cách tính giá)

Issue: #1738 · Author: Claude (cho chủ shop) · Status: in-progress · Created: 2026-12-08

## Problem

Mọi bill đưa cho khách đều in cách tính giá của từng món:

- Bill giấy từ app (iOS `Order.toPrintData`, Android `ThermalPrinter`) in `1 x 70,000 = 350,000` cho món giá theo
  ngày thuê 5 ngày: đơn giá 1 ngày nhưng thành tiền 5 ngày, nên khách đọc tưởng shop tính sai. Món giá khối ngày in
  thêm `Khoi 3 ngay + 2 ngay them: 500,000 (3 ngay) + 2 × 75,000 = 650,000`.
- Phiếu in web (`receipt-model.ts` `itemCalcText`) in `1 × 70.000đ/ngày × 5 ngày = 350.000đ`, món khối ngày in tên
  khối và công thức.
- Bill online (ảnh chia sẻ, iOS `OrderShareImage`, Android `OrderShareModel`) in `1 × 350.000` dưới tên món, món khối
  ngày có tên khối và công thức.

Chủ shop muốn khách chỉ thấy món nào, bao nhiêu cái và thành tiền bao nhiêu.

## Proposed outcome

Trên bill giấy (app, web) và bill online, mỗi món chỉ còn tên, ghi chú món, `x{số lượng}` và thành tiền.
Không còn đơn giá, `× N ngày`, `/ngày`, `/giờ`, tên khối ngày, công thức khối ngày. Mọi dòng tiền khác giữ nguyên.

Mockup: tab "★ Bill: ẩn cách tính giá từng món" (data-k `billcalc`) trong
https://claude.ai/artifact/9b56KwErJWiGpiyFEfyEY4

## Affected users and systems

- Chủ shop và nhân viên in / gửi bill (`MERCHANT`, `OUTLET_ADMIN`, `OUTLET_STAFF`, `OUTLET_INVENTORY`); khách thuê đọc bill.
- `client` (phiếu in web, xem trước trong Cài đặt › Phiếu in), iOS, Android.
- Không đổi API, không đổi dữ liệu.

## Constraints

- Không đổi số tiền nào; chỉ đổi dòng in ra.
- Bill giấy từ app vẫn in không dấu.
- iOS là bản chuẩn, Android giống iOS. Màn chi tiết đơn và giỏ hàng vẫn hiện cách tính cho nhân viên.
- App đã cài vẫn in kiểu cũ cho tới khi có bản build mới; web đổi khi lên production.

## Open questions

- Không còn.

## Decision log

- 2026-12-08 — Chủ shop chốt theo đề xuất: bỏ cách tính trên bill giấy (app và web) và cả bill online; bỏ luôn đơn giá
  (món nhiều cái chỉ còn `x2 150.000`). (chủ shop)
- 2026-12-08 — Ảnh đơn nháp dùng chung mẫu bill online nên theo cùng quy tắc; đơn bán cũng vậy (một quy tắc cho mọi bill). (Claude, theo "đơn giản")
