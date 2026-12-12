# Intent — #1772 web: return dialog buttons and dialog widths

Status: accepted

## Problem
The owner (12/12, screenshot) found the web Nhận trả dialog "looks broken": "Nhận đồ, hoàn tiền sau" spanned the whole dialog while Đóng and the confirm button sat right-aligned on the next row, so the edges did not line up. Then: "dialog nhận tiền nên rộng hơn, có thể check các dialog khác để đồng bộ".

## Outcome
- Order dialogs with money are as wide as the roomy `Modal` (640px); other action dialogs use the default `Modal` width (480px). The web then has one width scale: 480 / 640 / 720.
- In the return dialog the three buttons share one row on a wide screen (Đóng · Nhận đồ, hoàn tiền sau · confirm, right-aligned, like every other footer) and stack full width on a phone (main action on top).

## Constraints
Web only. No text, API or behaviour change.

## Decision log
- 2026-12-12 — First try (one row at 460px) wrapped "Nhận đồ, hoàn tiền sau" onto two lines; widening the dialog (owner's ask) gives the row room. (agent, checked in headed Chrome)
