# Plan — public shop chrome

Issue: #1734 · Status: accepted · Spec: ./spec.md

## Steps

1. Test asserting grid has no `rental-dates-bar`; panel idle has no promo banner markup.
2. Strip dates bar from `PublicProductGrid`; simplify panel to non-anchored only.
3. `ImageSearchPanel`: hide promo; keep input + results.
4. Verify tests; PR into `dev`.

## Files

- `apps/client/app/[tenantKey]/products/components/PublicProductGrid.tsx`
- `apps/client/app/[tenantKey]/products/components/ImageSearchPanel.tsx`
- `tests/web-public-shop-chrome.test.ts` (new)

## Skills

`implement-issue`, `i18n-keys` (no new keys)

## Risks

None (UI only). Visitors pick dates from cart or when tapping +.

## Rollback

Revert the PR.

## Verify

```
cd tests && yarn test web-public-shop-chrome web-public-booking
```
