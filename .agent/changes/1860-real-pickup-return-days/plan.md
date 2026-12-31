# Plan — Hàng còn trống theo ngày giao / nhận đồ thật

Issue: #1860 · Status: done · Spec: ./spec.md

## Steps

1. Failing test `tests/api/availability-real-pickup-return.test.ts` (`bug-fix-tdd`); teach the order fakes in
   `schedule-conflict.test.ts`, `schedule-conflict-routes.test.ts`, `other-outlets-availability.test.ts`,
   `batch-availability-multi-row.test.ts` the new `where` shape. Commit alone, then `FIX_MODE=1`.
2. `apps/api/lib/availability-calendar-days.ts`: `holdStartAt(order)`, received orders skipped in
   `calendarDayAvailability`, `orderOverlapsAvailabilityBounds`, `peakHeldInWindow`; `heldInWindowWhere(start, end)`
   (`itemsReceivedAt: null`, `OR` planned pickup before `end` / real hand-over before `end`, return on or after `start`).
3. Callers select `status`, `pickedUpAt`, `itemsReceivedAt` where they `select`, use `heldInWindowWhere`, and pass
   the fields to the model:
   - `apps/api/app/api/products/[id]/availability-calendar/route.ts`
   - `apps/api/app/api/products/[id]/availability/route.ts`
   - `apps/api/app/api/products/availability/route.ts`
   - `apps/api/app/api/products/batch-availability/route.ts`
   - `apps/api/lib/other-outlets-availability.ts`, `apps/api/app/api/products/other-outlets-availability/route.ts`
   - `apps/api/lib/product-list-effective-availability.ts`
   - `apps/api/lib/booking-requests.ts`
   - `apps/api/lib/schedule-conflict.ts`, `apps/api/lib/schedule-conflict-check.ts`
   - `apps/client/app/availability/availability-model.ts` (`toHolders`): the web page counts from `GET /api/orders`
   - after merging dev (#1857): `saleHolders` in `schedule-conflict.ts` and the `loadSaleReservation` select
4. Skills: `timezone-dates`, `api-compat-review` (LOG row), `mobile-parity` (no app change: same fields).
5. Verify: the new test and the availability / booking / schedule suites under both TZ; full `tests` run;
   `npx tsc --noEmit -p apps/api/tsconfig.json`; `yarn lint` on the API; local API curl of the 31/12 case.

## Files

- `apps/api/lib/availability-calendar-days.ts` — the rule
- the 9 caller files above — query and mapping
- `.agent/api-changes/LOG.md` — row

## Risks

- A query that `select`s fields without `pickedUpAt` / `status` keeps the old count silently: the test fake honours
  `select`, so a missing field fails the test.
- `OR` on `pickedUpAt` adds a branch to hot product queries; outlet, status and product filters stay, so the row set
  is small.

## Rollback

Revert the PR. No data or schema change.
