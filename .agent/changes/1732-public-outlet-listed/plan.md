# Plan — public outlet listed

Issue: #1732 · Status: accepted · Spec: ./spec.md

## Steps

1. Failing test: public `?outletId=N` must pass `listedOutletId: N` into `db.products.search`.
2. Public route: set `listedOutletId` (keep or drop bare `outletId` so we do not double-filter without isListed).
3. LOG row + comment on #1732.
4. Verify tests; PR into `main-real`.

## Files

- `apps/api/app/api/public/[tenantKey]/products/route.ts`
- `tests/api/public-products-outlet-filter.test.ts`
- `.agent/api-changes/LOG.md`

## Skills

`bug-fix-tdd`, `api-compat-review`, `api-route-standard`

## Risks

Public list may shrink for shops that left every branch row listed by mistake; that is the intended “Hiện ở chi nhánh” rule.

## Rollback

Revert the PR.

## Verify

```
cd tests && yarn test public-products-outlet-filter
```
