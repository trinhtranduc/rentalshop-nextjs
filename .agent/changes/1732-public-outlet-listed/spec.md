# Spec — public outlet = listed at branch

Issue: #1732 · Status: accepted · Intent: ./intent.md

## Behavior

1. When `outletId=N` is an active outlet of this shop, the public products search uses `listedOutletId: N` (or equivalent: `outletStock.some({ outletId: N, isListed: true })`), not row-existence alone.
2. Missing / invalid / foreign `outletId`: unchanged (all active products of the shop).
3. Response shape unchanged. Client URL/`router.replace` unchanged.
4. Unit test: search filters include `listedOutletId` (or assert the Prisma-shaped filter), not only `outletId` without isListed.

## Out of scope

- Image search outlet filter.
- Changing POS/admin `outletId` meaning (inventory still sees unlisted rows via `outletId`).

## API and data

Public `outletId` meaning tightens to “listed at branch”. LOG row. No schema change.

## Acceptance

- [ ] Test fails before fix, passes after
- [ ] LOG updated
- [ ] No new i18n keys
