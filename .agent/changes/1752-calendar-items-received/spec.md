# Spec — Calendar: an order whose items came back is not late

Issue: #1752 · Status: in-progress · Intent: ./intent.md

## Behavior

1. `GET /api/calendar/orders/by-date`: every row has `itemsReceivedAt`: the ISO time the items came back (#1744), or
   `null`. Other fields unchanged.
2. Received = `status` PICKUPED and `itemsReceivedAt` set (web `isItemsReceived`, iOS / Android same rule). A row without
   `status` or without the field (older API, outlet-operations late rows) is not received: as before.
3. Web Lịch thuê, Trả section, received row:
   - line 2: `#<number> · Đã nhận đồ <day>` (`orders.web.row.receivedOn`, day = Vietnam day of `itemsReceivedAt`), grey,
     never "hạn trả … · trễ N ngày" and never red, whatever the day;
   - money note unchanged ("thu thêm X" / "hoàn cọc X" from `amountDue` / `refundDue`);
   - button: settle link `/orders/<number>?act=settle`, "Thu tiền" when the note is "thu thêm" (`settleCollects`), else
     "Hoàn tiền". No "↩ Nhận trả".
4. iOS and Android calendars, Trả row, received:
   - `lateDays` 0: no "Trễ N ngày" note;
   - chips: the return date chip, then "Đã nhận đồ";
   - button: settle ("Thu tiền" when `amountDue` > 0, else "Hoàn tiền"); it opens the detail with the return sheet (the
     #1744 settle view), as Việc cần làm.
5. Hand-over rows, a not-received Trả row, and today's late rows behave as before.

## Out of scope

- `GET /api/calendar/orders/count` (today's "trễ N" count and the apps' red mark on a past day still count received orders;
  owner decision, see intent).
- Who received and what is missing on the calendar row.

## API and data

One additive nullable field on by-date rows; type `CalendarOrderSummary.itemsReceivedAt?: string | null` in
`packages/utils`. No migration. Compatibility: `./api-compat.md`.

## Acceptance

- [ ] Jest: by-date route returns `itemsReceivedAt` (ISO / null); web `buildDayRow` received row (past and future day),
      not received, no status. `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`.
- [ ] iOS XCTest: decode, `rows` late 0, `note` none, `rowState` settle, chips.
- [ ] Android unit test: parse, `rows` late 0, `note` None, `rowState` SETTLE, chips.
- [ ] Local stack: by-date returns the field for a received order; web calendar, iOS and Android calendar screenshots.
