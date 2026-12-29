# Đơn bán chỉ bán phần không bị đơn thuê sắp tới giữ

Issue: #1856 · Author: Claude (with the owner) · Status: accepted · Created: 2026-12-29

## Problem

Creating a SALE order only looks at today's stock. Neither the apps nor the API look at rentals booked for later
days. Example: a product has 1 unit, and a customer has paid a deposit to rent it next week. Selling it today
still shows "Còn 1", the sale goes through, and next week's rental has nothing to hand over.

- iOS sale cart: batch-availability with `startDate = endDate = now` (`CartV2ViewController.swift`, `fetchAvailability`).
- `ScheduleConflictLogic.ctaState` is `.normal` for a sale, so the create button is never blocked.
- `POST /api/orders` runs the #518 check only for RENT, and only when the shop turned overlap off. A COMPLETED
  sale lowers `OutletStock.stock` for good, and stock may go below 0.

## Proposed outcome

The owner decided on 2026-12-29: **if there are future rentals, a sale is allowed only when the units left are enough.**

- After the sale, every Vietnam civil day from today on still has enough units for the rentals already on the
  books at that outlet. Rentals are counted on the busiest day (#1764), not summed.
- Units that can be sold = stock − units held on the busiest day from today on. With no rentals holding the
  product, nothing changes (the sale goes through as today, even past stock).
- The API refuses a sale over that number. Installed apps and the web get it at once, with the message they
  already show for `ORDER_SCHEDULE_CONFLICT`.
- The sale carts (iOS, Android, web) show the number that can be sold and which rental day holds the product,
  and lock "Tạo đơn" past it.

## Affected users and systems

- Roles that create or edit orders: `MERCHANT`, `OUTLET_ADMIN`, `OUTLET_STAFF`, `OUTLET_INVENTORY`, `ADMIN`.
- `api` (`POST /api/orders`, `PUT /api/orders/[orderId]`, `POST /api/products/batch-availability`), `client`
  web order editor, iOS, Android.
- Data read: `Order` (RENT, RESERVED / PICKUPED), `OrderItem`, `OutletStock`. No schema change.

## Constraints

- Installed apps cannot be updated: reuse `ORDER_SCHEDULE_CONFLICT` (409, `data.conflicts`), which iOS, Android
  and the web already handle. Request and response changes are additive only.
- Vietnam civil days (`timezone-dates`), the same day model as the #518 check and the calendar.
- Rentals keep their current rules and setting.

## Open questions

None left (both answered by the owner on 2026-12-29).

## Decision log

- 2026-12-29: rule "có đơn cọc trong tương lai thì chỉ bán khi số còn lại đủ số lượng" (owner)
- 2026-12-29: applies to every shop, even when "Cho tạo đơn khi trùng lịch" is ON; that setting is about rentals (owner: "đúng")
- 2026-12-29: units out on rent count too, overdue ones included: until "Nhận trả", an overdue rental holds today (owner: "đúng")
- 2026-12-29: reuse the `ORDER_SCHEDULE_CONFLICT` code so installed apps show a known message (Claude, for compatibility)

- 29/12 (implementation): the sale carts send `forSale: true` to batch-availability instead of reusing `orderType`
  (the web already sends `orderType: SALE` and iOS sends none; a new flag keeps old answers identical). The web holds the
  app-wide rental toast for a sale 409 (a capture listener in the editor) and shows the sale notice.
