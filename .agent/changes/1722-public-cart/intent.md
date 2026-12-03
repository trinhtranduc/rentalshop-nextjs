# Intent — Rental cart on the public shop page

Issue: #1722 · Author: Claude · Status: accepted · Created: 2026-12-03
Mockup: tab "★ Trang shop: giỏ thuê cho nhiều sản phẩm" (artifact 9b56KwErJWiGpiyFEfyEY4)

## Problem

Since #1124 a guest can put several products into one "Yêu cầu đặt thuê", but every product means: open it,
tap Đặt thuê, look at the branch and the calendar again. The bottom bar only counts items, no money. Inside the
request there is only "Bỏ": no quantity change, no date change. The page has two branch choices that do not talk
to each other: the header pills (#1643: address, phone) and the branch in the booking calendar.

## Proposed outcome

On a shop that takes online bookings:
- the guest picks branch and days once for the whole cart (bar under the search; desktop: next to it);
- every card shows the price of one unit for those days and a + to add it; an item in the cart shows − n +;
- the bottom bar shows "Giỏ thuê · n món" and the estimate; desktop (≥1024px) shows the cart as a right column;
- in the cart: − / + quantity, change branch and days in place, every line recomputed, send as today;
- one branch choice for the page (header = cart);
- with #1646 on, cards, the product sheet and cart lines show "Còn n" for the chosen days.

## Affected users and systems

Guests on the public shop page (`apps/client/app/[tenantKey]/products`), 12 locales. API: one new public route
(read only). Not affected: shop apps (iOS, Android), the shop's confirm flow, prices (#1710 / #1718).

## Constraints

- The booking request API stays as is: one outlet, one range, ≤ 20 products, ≤ 50 each, ≤ 60 days.
- Carts already saved in browsers (`anyrent.booking.<tenant>`) keep working.
- A shop with online booking off sees the page as today (Gọi / Zalo, 4-column grid).
- Stock counts only when the shop turned on #1646; the guest can still send when short.

## Open questions

- none (owner: "ok theo đề xuất, làm đi", 2026-12-03)

## Decision log

- 2026-12-03 — one rental range for the whole cart (owner, Q1)
- 2026-12-03 — + on product cards (owner, Q2)
- 2026-12-03 — rename "Yêu cầu đặt thuê" → "Giỏ thuê"; final button stays "Gửi yêu cầu" (owner, Q3)
- 2026-12-03 — desktop: cart is a fixed right column (owner, Q4)
- 2026-12-03 — one branch choice for the page (owner, Q5)
- 2026-12-03 — "Còn n" on cards too, via a new web-only API (owner, Q6)
- 2026-12-03 — the cart does not add deposits; the sheet keeps per-product deposit (mockup table, owner ok)
