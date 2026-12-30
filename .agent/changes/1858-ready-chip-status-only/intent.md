# Danh sách đơn chỉ hiện trạng thái soạn đồ

Issue: #1858 · Author: Claude (owner request) · Status: in-progress · Created: 2026-12-30

## Problem

Since #1740 (PR #1743) the "Chưa soạn đồ" / "Sẵn sàng giao" chip on the app's order rows (Việc cần làm, Lịch thuê;
iOS and Android) changes the ready flag with one tap. A stray tap while scrolling marks an order ready or not ready.

## Proposed outcome

Owner, 30/12: "ở order chỗ sẵn sàng nên ở trong đừng cho bấm ngoài, ngoài chỉ hiện status thôi".

- On the rows the chip is a label only. A tap on it is a tap on the row: the order detail opens.
- An open hand-over shows "Sẵn sàng giao" when ready and "Chưa soạn đồ" when not, for every role.
- The ready switch stays in the order detail (iOS `OrderDetailViewController.readyToDeliverRow`, Android
  `ReadyToDeliverRow`). The row's Giao đồ / Nhận trả button stays.

## Affected users and systems

All shop roles; iOS and Android v2 order screens. No API change. Web lists already only show the state.

## Constraints

- Same look as today (orange "Chưa soạn đồ" warning, green "Sẵn sàng giao" chip).
- Old list screens (feature flag off) are out of scope.

## Open questions

- none

## Decision log

- 2026-12-30 — toggle only in the order detail; rows show the state (owner)
- 2026-12-30 — Việc cần làm also shows the green "Sẵn sàng giao" to roles without orders.update, like Lịch thuê
  already does (it is a state now, not a control) (Claude, from "ngoài chỉ hiện status")
