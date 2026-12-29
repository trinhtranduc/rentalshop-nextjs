# Spec: Đơn bán chỉ bán phần không bị đơn thuê sắp tới giữ

Issue: #1856 · Status: done · Intent: ./intent.md

## Terms

- **Holders of product P at outlet O:** orders with `orderType = RENT`, `status ∈ {RESERVED, PICKUPED}`,
  `deletedAt = null`, `outletId = O`, that have a line for P. Units held = the sum of their P lines.
- **Days a holder holds:** every Vietnam civil day from its pickup day to its return day, inclusive. This is the
  #518 day model (`calendarDayAvailability`). A **PICKUPED** order whose return day is before today, or that has no
  return day, holds **today** until it is returned. A **RESERVED** order whose return day is before today holds nothing.
- **booked(D):** units of P held on day D by the holders.
- **stock:** `OutletStock.stock` of P at O (missing row = 0).

## Behavior

1. **Create a sale** (`POST /api/orders`, `orderType = SALE`) at outlet O, `q` = the units of P over all lines.
   If some day D ≥ today (VN) has `booked(D) > 0` and `booked(D) + q > stock`, the API answers **409**
   `ORDER_SCHEDULE_CONFLICT` with `data.conflicts` (`productId`, `productName`, `requested`, `available`,
   `days`, `orderNumbers`, the #518 shape). No order is created, and stock and loyalty are untouched.
2. No holder on any day from today on: no new check. The sale goes through as before, even past stock.
3. Rules 1 and 6 apply to **every shop**, whatever `Merchant.allowOverlappingOrders` is.
4. Holders at other outlets, and orders that are SALE, RETURNED, CANCELLED or deleted, never count.
5. Worked cases (stock 3; `available` = the most that can be sold):

   | Case | Holders | Busiest day | Sell 1 | Sell 2 | Sell 3 |
   |---|---|---|---|---|---|
   | a | none | 0 | ok | ok | ok |
   | b | 1 PICKUPED, back 02/01; 1 RESERVED 05/01 | 1 | ok | ok | 409 (available 2) |
   | c | RESERVED 2 × 05–07/01 and 1 × 06–08/01 | 3 (06–07/01) | 409 (available 0) | 409 | 409 |
   | d | RESERVED 2 × 05/01 and 2 × 20/01 | 2 | ok | 409 (available 1) | 409 |
   | e | 1 PICKUPED, return day 20/12 (overdue), today 29/12 | 1 (today) | ok | ok | 409 (available 2) |
   | f | 1 RESERVED, 20–22/12 (no-show), today 29/12 | 0 | ok | ok | ok |

6. **Edit a COMPLETED sale** (`PUT /api/orders/[orderId]`) that raises a product's units or moves the order to
   another outlet: the same check, with `q` = the new units and stock = current stock + the units this order already
   took at that outlet. Lowering or keeping the units runs no check.
7. **`POST /api/products/batch-availability`** takes an optional `forSale: true`. Each result then also carries:
   - `saleAvailable`: `stock − max booked(D)` over the days from today on (floored at 0), or `null` when no holder
     exists. For an edit (`excludeOrderId` of a COMPLETED sale at that outlet), that order's units are added back to stock.
   - `saleConflict`: the rule 1 conflict for the asked quantity, or `null`.

   Without `forSale`, the response is byte-for-byte what it was before.
8. **Sale carts** (iOS, Android, web: create and edit) send `forSale: true` and then:
   - a. The stock pill uses `saleAvailable` when it is not `null` ("Còn N" / "Chỉ còn N" / "Hết hàng"). Otherwise
     it shows today's stock, as before.
   - b. When the asked units exceed `saleAvailable`, the line gets the red tag **"Đã có khách đặt thuê"**. "Tạo đơn" /
     "Lưu" is locked, with the notice **"Món đã có khách đặt thuê. Chỉ bán phần còn lại hoặc bớt số lượng."**,
     whatever the overlap setting is. The rental days are on the product calendar (tapping the pill on iOS and
     Android opens it), not on the tag.
   - c. A 409 `ORDER_SCHEDULE_CONFLICT` on a sale shows that notice instead of the rental sentence (the confirm sheet
     closes and the cart asks for the numbers again).
   - d. Editing a sale follows rule 6: only a COMPLETED sale, and only a product raised above the saved units, is
     locked (`saleAvailable` already counts the sale's own units as free).
9. Rentals (cart, create, edit, the #518 setting) behave exactly as before.

## Out of scope

- How a sale moves stock (unchanged, may still go below 0 when nothing holds the product).
- Blocking a sale only because stock is short, with no rental holding the product.
- Old `SALE` orders created as RESERVED, the admin app, reports.

## API and data

- No schema change. Ids stay numeric.
- Request: `forSale?: boolean` on batch-availability (additive).
- Response: `saleAvailable?: number | null`, `saleConflict?: ScheduleConflict | null` per result, only with
  `forSale` (additive).
- Errors: reuses 409 `ORDER_SCHEDULE_CONFLICT` and its `data.conflicts`. Installed apps already map the code.
- Scope: the outlet of the order (the caller's scope is checked as today).

## Acceptance

- [x] Rules 1–7: Jest tests (pure check and routes), cases a–f, TZ=UTC and TZ=Asia/Ho_Chi_Minh
- [x] Rule 8: iOS and Android unit tests for the cart logic, a visible run on Simulator and emulator, the web in headed Chrome
- [x] Rule 9: existing schedule-conflict and batch-availability tests stay green
- [x] New strings in all 12 languages (web, iOS, Android); `locales-complete` and `hardcoded-vietnamese` green
- [x] `.agent/api-changes/LOG.md` row; the PR `## API compatibility` table
