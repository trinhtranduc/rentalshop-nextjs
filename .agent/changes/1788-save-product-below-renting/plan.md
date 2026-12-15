# Plan — #1788

Issue: #1788 · Status: in-progress · Spec: ./spec.md · Skills: bug-fix-tdd, api-compat-review, mobile-parity, i18n-keys

1. Failing tests first (`bug-fix-tdd`), committed alone:
   - `tests/api/product-update-keeps-renting.test.ts`: saved stock 1, renting 2: same stock (rename) → 200 with
     `available: 0`; lower stock → 400. Same two cases for `planOutletStockUpserts`.
   - iOS `POS ADBDTests/ProductsV2Tests.swift`, Android `ProductRulesTest.kt` / `BranchListingTest.kt`: unchanged quantity
     below rented is not an issue; lowered is.
2. API: `apps/api/app/api/products/[id]/route.ts` (PUT loop) and `apps/api/lib/outlet-stock-upsert.ts`: refuse only when
   lowered below renting; `available = max(0, stock - renting)`.
3. iOS: `ProductFormInput.savedQuantity` (optional, last), `BranchListing.belowRented(_:original:)`;
   `ProductFormViewController` passes `stockCounts?.total` and `tickOriginal`. Strings vi/en.
4. Android: `ProductFormInput.savedQuantity`, `BranchListing.belowRented(rows, original)`; `ProductFormV2Screen` passes
   `counts?.total` and `tickOriginal`. Strings vi/en.
5. `.agent/api-changes/LOG.md` row.
6. Verify: jest file + full suite both TZ, api type-check, iOS unit tests + build, Android unit tests + assembleDebug.
