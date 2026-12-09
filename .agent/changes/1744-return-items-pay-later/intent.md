# Nhận đồ trước, trả tiền sau

Issue: #1744 · Author: agent with owner · Status: in-progress · Created: 2026-12-09

## Problem

A customer brings the items back but the money cannot be settled at once (items not checked or washed yet, the person
who holds the cash is away). Today "Nhận trả" settles the money in the same step. If staff do not settle, the order stays
"Đang thuê" and shows red "Trễ hạn" although the items are already in the shop.

## Proposed outcome

- The "Nhận trả đồ" sheet has a tick "Đã nhận đủ đồ" (on), a note (required when the tick is off) and a second button
  "Nhận đồ, trả sau".
- The order stays PICKUPED with `itemsReceivedAt` set. Detail: step 3 "Đã nhận đồ", a row "Đã nhận đồ · chờ trả tiền"
  (who, when, "Đủ đồ"/"Thiếu đồ", note), bottom button "Trả tiền".
- Việc cần làm: its own group "Đã nhận đồ · chờ trả tiền"; such orders leave Trễ hạn / Hôm nay / Ngày mai.
  Tất cả đơn: chip "Đã nhận đồ".
- "Trả tiền" is today's return: PICKUPED → RETURNED, `returnedAt` = now (the revenue day is the settle day).
- The quick buttons Đặt lại / Chia sẻ / Ghi chú lose their border (owner, 09/12).

## Affected users and systems

All roles that can do Nhận trả (orders.update). api, iOS first (screenshots for the owner), then Android and web.
Model `Order` (+3 nullable columns).

## Constraints

- Installed apps cannot be updated: every change is additive. An old app sees a normal PICKUPED order and can still
  take it back in one step. Việc cần làm only splits the received orders for a client that sends
  `X-Client-Capabilities: items-received`.
- `returnedAt` is never written at receive time (revenue-mapping.ts books return money on `returnedAt`).
- v1 does not free stock at receive time (the day-range rule is copied in 9 places).

## Open questions

None. The 5 questions of the mockup were taken as recommended (owner, 09/12: "code đi").

## Decision log

- 2026-12-09 — Owner said "code đi" after the mockup with 5 recommended answers: both steps for anyone who can do
  Nhận trả; stock held as today; `returnedAt` = settle time; missing items allowed with a required note; hide Huỷ đơn
  once received. (owner)
- 2026-12-09 — Store the receiver's display name (`itemsReceivedByName`), like the item name snapshots, instead of a
  user id: no join on lists, the change history keeps the user. (agent)
- 2026-12-09 — iOS first so the owner checks real screenshots; Android and web follow in the same PR. (agent)
- 2026-12-09 — Owner: the right wording is "Đã nhận đồ · chưa hoàn tiền" (staff take the items back, the owner or a
  manager checks and refunds). Mockup tab "refundword": group / orange box "chưa hoàn tiền", settle button
  "Hoàn tiền 850.000" or "Thu tiền 150.000", money row "Khi hoàn tiền" / "Khi thu tiền", sheet button
  "Nhận đồ, hoàn tiền sau". Who may do each step is unchanged (anyone who can do Nhận trả). (owner)
