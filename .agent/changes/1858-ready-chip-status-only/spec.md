# Spec: order rows show the ready state, the detail changes it

Issue: #1858 · Status: in-progress · Intent: ./intent.md

## Behavior

1. Việc cần làm, hand-over row (iOS `OrdersHomeLogic.workChips`, Android `OrdersBoardLogic.workChips`): not ready →
   "Chưa soạn đồ" (warning look); ready → "Sẵn sàng giao" (green chip). Same for every role. Return, collect and
   settle rows show neither.
2. Lịch thuê, open hand-over row (`calendarChips` / `CalendarLogic.rowChips`): unchanged chips, never tappable.
3. Tapping either chip does what tapping the row does: it opens the order detail. No ready request is sent from a row.
4. The order detail's "Sẵn sàng giao" switch is unchanged on both apps; the list shows the new state after it.
5. The Giao đồ / Nhận trả button and "N món" chip on the rows are unchanged.

## Out of scope

- Old list screens (flag off), the web, the API.

## Acceptance

- [ ] iOS unit tests (OrdersHomeTests) and Android unit tests (RowItemsTest) for rules 1–2
- [ ] iOS UI test test4e: the chip does not change the state; the detail switch does
- [ ] Visible run on Simulator and emulator: tap the chip → detail opens; switch in detail → row shows the new state
