# Plan — Public product sheet: days from the calendar

Issue: #1718 · Status: in-progress · Spec: ./spec.md

## Steps
1. Tests first in `tests/web-public-price.test.ts`: `blockSummary`, `bookingPrice`, the mockup example
   (09/12 → 17/12 = 9 days = 900.000đ, × 2 = 1.800.000đ); drop the stepper tests (`clampDays`).
2. `lib/public-price.ts`: add `blockSummary`, `bookingPrice`; rename `showsDayPicker` → `dependsOnDays`;
   remove `PUBLIC_MIN_DAYS`, `PUBLIC_MAX_DAYS`, `clampDays`.
3. `BookingPicker.tsx`: `onRangeChange`, estimate via `bookingPrice`, total in the button, no estimate line.
4. `PublicProductSheet.tsx`: summary card / range card, no stepper, Call / Zalo only when not bookable.
5. Locales: new keys in 12 languages, remove the three stepper keys.
6. Verify: jest (both TZ) for public price, locales, hardcoded strings; client type-check and lint on the changed
   files; headed Chrome on a local API + web: bookable shop (block, daily, fixed), and a shop without bookings.

## Rollback
Revert the PR; nothing is stored.
