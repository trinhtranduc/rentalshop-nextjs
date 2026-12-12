# Spec — Bill chỉ in tên món, số lượng và thành tiền

Issue: #1738 · Status: in-progress · Intent: ./intent.md

## Behavior

Đơn mẫu: thuê 12/12 → 16/12 (5 ngày). Váy (khối 3 ngày 500.000 + 75.000/ngày thêm) x1 = 650.000, áo dài
(70.000/ngày) x1 = 350.000, vương miện (75.000/lần) x2 = 150.000.

1. **Bill giấy từ app (iOS, Android).** Mỗi món in 2 dòng: dòng 1 như hiện tại (`1. Ten mon (ghi chu)`), dòng 2 canh phải
   là `x{qty}` rồi thành tiền, thành tiền nằm trong cột 13 ký tự, cách ít nhất 2 dấu cách:
   `x1      650,000`, `x1      350,000`, `x2      150,000`, `x1  125,000,000`.
   Không in dòng khối ngày (`Khoi 3 ngay + 2 ngay them: …`) và không in `1 x 650,000 = 650,000`.
2. **Phiếu in web.** Mỗi món in tên (+ ghi chú) rồi một dòng canh phải gồm `x{qty}` và thành tiền (`x1` `650.000đ`).
   Không in `/ngày`, `× 5 ngày`, `/giờ`, tên khối, công thức khối. Áp dụng cho hộp Hoá đơn (tạo đơn, chi tiết đơn) và
   bản xem trước ở Cài đặt › Phiếu in, khổ 58 và 80 mm.
3. **Bill online (ảnh chia sẻ) iOS và Android.** Dòng dưới tên món là `x{qty}`; không còn dòng công thức khối ngày.
   Tên món, thành tiền bên phải và ghi chú món (nghiêng, nâu) giữ nguyên.
4. Quy tắc 1–3 đúng cho đơn thuê, đơn bán, ảnh đơn nháp, mọi ngôn ngữ.
5. Giữ nguyên: tạm tính, giảm giá, tổng cộng, cọc, thế chân, ngày thuê / trả / tạo, "Thu cọc theo giai đoạn",
   "Khi nhận trả" / "Đã huỷ", ghi chú đơn, QR chuyển khoản, chữ ký, chân bill.
6. Màn chi tiết đơn, giỏ hàng (iOS, Android, web) vẫn hiện cách tính như cũ.

## Out of scope

- Admin (`packages/ui` `ReceiptPreviewModal`): shop không in bill từ admin.
- Cài đặt bật / tắt cách tính: không thêm.
- Bố cục bill ngoài dòng món.

## API and data

Không đổi API, không đổi dữ liệu. Dùng `quantity`, `totalPrice`, `notes` của món đã có trong response.
Không cần dòng trong `.agent/api-changes/LOG.md`.

## Acceptance

- [ ] 1: iOS test in `OrderShareImageTests` (bytes of `toPrintData`) and Android `BillItemLineTest`
- [ ] 2: `tests/web-receipt-model.test.ts`, `tests/web-block-pricing.test.ts`
- [ ] 3, 4: iOS `OrderShareImageTests`, Android `OrderShareModelTest` / `DepositReceiptTest` (order and draft)
- [ ] 5: existing stage / return-block / bank QR tests stay green
- [ ] 6: no change to order detail / cart code (diff check)
- [ ] No new user-facing strings (`x` is not translated). The web slip stops reading `web.receipt.units.*`; the keys stay
      in the locale files (unused, harmless) so 12 language files are not rewritten for this change
