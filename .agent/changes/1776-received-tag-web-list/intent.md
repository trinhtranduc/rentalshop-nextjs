# Intent — #1776 "Đã nhận đồ" label next to Đang thuê in the web order list

Status: done

## Problem
After "Nhận đồ, hoàn tiền sau" (#1744) a rental stays PICKUPED ("Đang thuê"). The web order list only shows a small grey "Đủ đồ" in the note column, so the owner cannot see which orders wait for the refund. Owner 12–13/12: "nên có badge nhận đủ đồ", "ý là badge lúc bấm nhận đồ chưa thu tiền".

## Outcome
A received rental's row shows two labels on one line in the status column: "Đang thuê" and an orange "Đã nhận đồ" (same size). Gone once settled (RETURNED). Note, money and revenue unchanged.

## Constraints
Web only, no API change (the list already carries `itemsReceivedAt`). Reuse `orders.web.status.ITEMS_RECEIVED` (12 languages).

## Decision log
- 2026-12-13 — Owner picked B2f ("Ghi “Đã nhận đồ”", two labels on one row) out of B1–B6 and B2a–B2h in the mockup tab "notifyready". The owner saw that the schedule column already reads "Đã nhận đồ <day>".
- 2026-12-13 — Notifications for Sẵn sàng giao / Nhận đồ and the mobile rows are not part of this change (3 questions still open).
