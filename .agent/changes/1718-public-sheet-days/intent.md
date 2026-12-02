# Intent — Public product sheet: days from the calendar, no Call/Zalo when the shop takes bookings

Issue: #1718 · Mockup: tab "Sheet sản phẩm trang shop: số ngày theo lịch, bỏ Gọi / Zalo" (artifact 9b56KwErJWiGpiyFEfyEY4)

## Why
On the public shop page the "Số ngày thuê − / +" stepper (#1710) and the pickup–return calendar are two separate
inputs. A customer can set 5 days and pick 9/12 → 17/12: the sheet shows 500.000đ on top and "9 ngày · Tạm tính
900.000đ" under the calendar. The Call / Zalo buttons sit right under "Thêm vào yêu cầu" and pull customers out of
the request.

## Owner decisions (2026-12-02, "ok" on the mockup)
- The number of days is what the customer picks on the calendar; no stepper.
- A shop that takes online bookings: no Call / Zalo in the sheet (they stay in the shop header).
- A shop that does not take online bookings keeps Call / Zalo and gets no stepper either.
- Keep two steps: open the product, then "Đặt thuê" shows the calendar.

## Constraints
Web public page only. No API, app, or pricing-rule change. Days count both ends, as orders do (`countRentalDays`).
