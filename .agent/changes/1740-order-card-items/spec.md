# Spec — Order rows show their items, quick hand-over / return, a compact calendar

Issue: #1740 · Status: accepted · Intent: ./intent.md

## Behavior

Items on a row

1. Every order row with at least one item shows a chip "N món ⌄", N = number of item lines. Rows with no item show no chip.
   Where: Việc cần làm (hand-over and take-back rows; not the "Thu cọc" stage rows), Tất cả đơn, Đơn bán, search results,
   Chưa lấy đồ, orders of a product (the Overview list; the 3-row preview on the product page is one button
   and keeps no chip), Overview order lists, Lịch thuê day rows. Not on a customer's order rows: their
   title already lists the item names, and that endpoint sends no item note (it would need an API change).
2. Position: on list rows after "#code · tạo …"; on Việc cần làm and Lịch thuê rows after the date chip and the
   warnings, wrapping to a new line when it does not fit.
3. A tap on the chip opens a box under the row's lines: one line per item, the name on the left (one line, cut at the end)
   and "× qty" on the right; when the item has a note, a grey line under the name with the note (one line, cut at the end).
   The chip turns blue and its arrow points up. Another tap closes the box. A tap elsewhere on the row still opens the order.
4. Open rows stay open while the screen stays (scrolling, reloading the list); they are keyed by order id.
5. No price appears in the box. Money hidden for staff stays hidden.

Real times

6. A rental row whose order was handed over shows "↗ dd/mm/yy HH:mm" of the real pickup (`pickedUpAt`) instead of the
   planned day; a returned order also shows "↩ dd/mm/yy HH:mm" of the real return (`returnedAt`). Orders not handed over /
   not returned keep the planned day. Times are Vietnam / shop time zone. Việc cần làm is unchanged (open tasks have no real time).

Quick actions (Việc cần làm and Lịch thuê only)

7. A hand-over row shows the button "↗ Giao đồ" (blue) and a take-back row "↩ Nhận trả" (purple) where the task tag was,
   for every role (the detail shows these actions for every role). "Thu cọc" rows keep their tag.
8. On Lịch thuê: a hand-over row of a RESERVED rental → "↗ Giao đồ"; a return row of a PICKUPED rental → "↩ Nhận trả";
   a hand-over row already handed over → "✓ Đã giao" (green, not a button) and its date chip shows the real time;
   a return row already returned → "✓ Đã trả"; a cancelled order keeps the old tag.
9. The button opens the order detail and at once the existing "Giao đồ cho khách" / "Nhận trả đồ" sheet (with the unpaid
   deposit stages first when there are any). After a confirm or a cancel the app goes back to the list, which reloads.
10. "Chưa soạn đồ" on a hand-over row is tappable for users with `orders.update`: it saves "Sẵn sàng giao" (same request as
    the detail switch) and the row shows "Sẵn sàng giao"; a tap on "Sẵn sàng giao" undoes it. Without the permission the
    label is not tappable. A failure shows the error and keeps the old state. Both keep their old look ("Chưa soạn đồ":
    icon + orange text, no box; "Sẵn sàng giao": the green chip); only the tap is new.

Lịch thuê

11. Under the day header: chips "Tất cả N · Giao N · Trả N · Chưa soạn đồ N" (counts of the day's rows; "Chưa soạn đồ" =
    hand-over rows not ready and not handed over). A tap filters the day's rows; "Tất cả" is selected when the day changes.
    An empty filter shows the empty text.
12. The calendar opens collapsed: one week row (Monday first) holding the selected day, with the day marks. The header shows
    the week ("T2 07 – CN 13/12/2026"); ‹ › move one week and select the same weekday; the month counts reload when the week
    enters another month. "Xem cả tháng ⌄" under the week opens the month grid (as today, legend included) and "Thu gọn ⌃"
    closes it again. Today, the Vietnam civil day, stays highlighted.

## Out of scope

- Planned pickup / return hours; the web; a new filter on Đơn hàng; item images; item prices.

## API and data

No API change. Fields read (already sent on `main-real`):
- Orders list `GET /api/orders`: `orderItems[].productName|product.name, quantity, notes`, `pickedUpAt`, `returnedAt`.
- Việc cần làm / late returns `GET /api/analytics/outlet-operations`: `items[].name, quantity, notes`.
- Calendar day `GET /api/calendar/orders/by-date`: `orderItems[].productName, quantity, notes`, `status`, `pickedUpAt`.
- Ready flag: the existing `PUT /api/orders/{id}` with `isReadyToDeliver` (as the detail switch).

## Acceptance

- [ ] Unit tests: item lines and notes from the three payloads; chip count; real-time date chips; calendar filter counts;
      week of a day, week moves across months; quick-action kind per row and role.
- [ ] iOS and Android builds green; UI checked on a simulator / emulator against a local API (visible run).
- [ ] New strings in every app language (iOS `*.lproj`, Android `values*/strings.xml`).
- [ ] Cancelled orders keep their tag; Vietnam civil day for "today" and the week; staff money hiding unchanged.
