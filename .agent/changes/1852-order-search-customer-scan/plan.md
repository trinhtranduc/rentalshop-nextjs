# Plan — Order search without Customer joins

Issue: #1852 · Status: in-progress · Spec: ./spec.md

## Steps

1. Failing tests in `tests/packages/database/order-search-products.test.ts` (behaviors 1–5); the old
   "keeps … phone" case asserted the relation filter itself and is rewritten to assert the phone match through
   the customer query. Commit alone, then `FIX_MODE=1` (`bug-fix-tdd`).
2. `packages/database/src/order.ts` `buildOrderSearchConditions`: one raw customer query (name via `unaccent`
   for live customers OR plain phone / name), `LIMIT 5001`; ≤ 5000 → `customerId IN`; else / on error → one
   merged `customer: { OR }` filter (+ the ids when the query ran).
3. Compare old vs new on a local database: same order ids for a list of terms (with accents, without, phone,
   order number, deleted customer).
4. `api-compat-review`: LOG row in `.agent/api-changes/LOG.md`; PR table.

## Files

- `packages/database/src/order.ts` — the search conditions
- `tests/packages/database/order-search-products.test.ts` — behaviors 1–5
- `.agent/api-changes/LOG.md` — row for #1852

## Risks

- A result set difference for edge terms (`%`, `_`, `\`): the raw query uses the same unescaped pattern style as
  the old `unaccent` query; a pattern error falls back to behavior 3.

## Rollback

Revert the hotfix merge on `main-real` (code only, no schema).

## Verify

- `cd tests && yarn test order-search` (and `TZ=Asia/Ho_Chi_Minh`)
- `npx tsc --noEmit -p packages/database/tsconfig.json`
- `cd tests && yarn test` compared with `main-real` (same failing suites)
