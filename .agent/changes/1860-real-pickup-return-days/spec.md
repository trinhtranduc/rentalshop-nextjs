# Spec: Hàng còn trống theo ngày giao / nhận đồ thật

Issue: #1860 · Status: done · Intent: ./intent.md

## Terms

- **Holders of product P at outlet O:** RENT orders, `status ∈ {RESERVED, PICKUPED}`, `deletedAt = null`, at O, with
  a line for P (unchanged).
- **Hold start:** `pickedUpAt` when the order is PICKUPED and `pickedUpAt` is set, else `pickupPlanAt`.
- **Hold end:** `returnPlanAt` (unchanged).
- A holder holds every Vietnam civil day from its hold-start day to its hold-end day, inclusive (#518 model).

## Behavior

1. A PICKUPED order with `pickedUpAt` holds from the VN day of `pickedUpAt`, earlier or later than `pickupPlanAt`.
2. A PICKUPED order without `pickedUpAt` (old rows) holds from `pickupPlanAt`.
3. A RESERVED order holds from `pickupPlanAt`, even if `pickedUpAt` is set.
4. An order with `itemsReceivedAt` set holds nothing.
5. Rules 1–4 apply to every count:
   - `GET /api/products/[id]/availability-calendar` (`days`)
   - `GET /api/products/[id]/availability` (`totalAvailableStock`, `effectivelyAvailable`)
   - `GET /api/products/availability`
   - `POST /api/products/batch-availability` (RENT)
   - `POST /api/products/other-outlets-availability` (RENT)
   - product list today count (`batchTodayEffectiveAvailability`)
   - public shop days (`loadProductDays`, `loadProductsDays`)
   - #518 overlap check on create / edit (`loadScheduleConflicts`)
   - web "Kiểm tra hàng trống" (`apps/client/app/availability`), which counts the days itself from the order list
   - #1856 sale check (`saleHolders`, `loadSaleReservation`), merged into dev while this PR was open
6. Each query that loads holders for VN days `[start, end)` also loads an order handed over before `end` whose
   planned pickup is on or after `end`, and skips received orders.
7. Worked cases (outlet 1; times are Vietnam time):

   | Product, stock | Holders | Window | Before | After |
   |---|---|---|---|---|
   | P11, 3 | #292827 PICKUPED 23/12→06/01; #199535 PICKUPED 27/12→02/01; #664972 plan 01/01→07/01, handed over 31/12 15:04 | 31/12–05/01 | 1,0,0,1,1,1 | 0,0,0,1,1,1 |
   | P11, 3 | same | 31/12 only | 1 | 0 |
   | P12, 1 | PICKUPED 28/12→03/01, items received 31/12 09:00 | 31/12–05/01 | 0,0,0,0,1,1 | 1,1,1,1,1,1 |
   | P13, 1 | plan 29/12→02/01, handed over 31/12 08:00 | 29/12–02/01 | 0,0,0,0,0 | 1,1,0,0,0 |
   | P14, 1 | RESERVED 02/01→03/01, `pickedUpAt` 30/12 left over | 31/12–03/01 | 1,1,0,0 | 1,1,0,0 |

## Out of scope

- Overdue PICKUPED orders not received yet (planned return day passed): unchanged.
- Orders without a planned return: unchanged.
- Response fields that show an order's dates (`pickupDate`, `pickupPlanAt` in conflict lists): still the planned ones.
- Lịch Thuê and order lists.
- The list of orders under a tapped day in the app's product calendar (iOS `ProductCalendarLogic.orders(covering:)`,
  Android `ProductCalendarScreen`): still by planned day; the number above it comes from the API. Needs store builds.
- `useProductAvailability` (`packages/hooks`): imported by the legacy `CreateOrderForm` but never called.

## API and data

- No schema change, no field added or removed.
- Numbers change only on the days between a real hand-over and its planned pickup day, and after a receive.
- Create / edit with overlap off may answer 409 `ORDER_SCHEDULE_CONFLICT` on such a day (existing code).

## Acceptance

- [x] Rules 1–7: `tests/api/availability-real-pickup-return.test.ts` (pure model, the 4 routes, the 4 lib helpers,
      the web availability model, the #1856 sale check), 18 tests green under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`
- [x] Existing availability, booking, other-outlets and schedule-conflict tests stay green (full Jest: same 27 failing
      suites and 4 failing tests as `origin/dev` in both TZ, all also failing there)
- [x] `.agent/api-changes/LOG.md` row; PR `## API compatibility`
- [x] Local API run of the 31/12 case (curl), numbers as in rule 7; web "Kiểm tra hàng trống" in headed Chrome shows 0 on 31/12
