# Plan — Rental cart on the public shop page

Issue: #1722 · Status: accepted · Spec: ./spec.md

## Steps

1. API (`api-route-standard` public variant, `timezone-dates`, `api-compat-review`):
   `apps/api/lib/booking-requests.ts` `loadProductsDays` (batched) + `minAvailable`;
   `apps/api/app/api/public/[tenantKey]/stock/route.ts`; `packages/utils/src/api/public-booking.ts` `stock()`;
   `locales/*/errors.json` `BOOKING_STOCK` if success codes are listed; LOG row in `.agent/api-changes/LOG.md`.
   Tests: `tests/api/booking-request-public-routes.test.ts` (+ fake db `in` support).
2. Cart helpers in `apps/client/app/[tenantKey]/products/lib/booking.ts`: `MAX_CART_ITEMS`, `MAX_ITEM_QTY`,
   `MAX_RENTAL_DAYS`, `setItemQuantity`, `addToRequest` caps, `withRange`, `dropPastDates`, `maxReturnDay`,
   `lineEstimate`, `cartTotal`, `itemCount`; `RequestItem.image`. Tests in `tests/web-booking-cart.test.ts`.
3. Components: `RentalDatesPanel.tsx` (dates panel), `CartPanel.tsx` (cart body, from `BookingRequestSheet.tsx`),
   `StockNote` bits; `PublicProductGrid.tsx` (bar, cards, sidebar, panel wiring, stock fetch),
   `PublicProductSheet.tsx` (cart-days mode), `BookingPicker.tsx` (60-day cap, branch → page), `PublicShop.tsx`
   (one branch choice). Remove `BookingRequestSheet.tsx` once `CartPanel` replaces it.
4. i18n (`i18n-keys`): `locales/{12}/products.json` `public.booking.*` new keys and renamed texts.
5. Verify (`verify-change`): client tsc + lint vs dev counts, `yarn --cwd tests test web-booking-cart
   web-public-price booking-request-public-routes locales`, TZ=UTC and Asia/Ho_Chi_Minh, `yarn build`.
6. Headed Chrome e2e on the local API (this branch) + `next dev`: phone and desktop, stock on and off, send.

## Files

- `apps/api/app/api/public/[tenantKey]/stock/route.ts` — new route
- `apps/api/lib/booking-requests.ts` — batched day loader
- `packages/utils/src/api/public-booking.ts` — client
- `apps/client/app/[tenantKey]/products/**` — cart UI
- `locales/*/products.json` — texts
- `tests/**` — route + helper tests

## Risks

- Mobile apps: none (they do not call `/api/public`).
- Stale web tabs: keep the old payload; the request API is unchanged.
- Load: the stock route runs 3 queries per call (shop switch, stock rows, orders), called when days, branch or page change.

## Rollback

Revert the merge; no schema change.
