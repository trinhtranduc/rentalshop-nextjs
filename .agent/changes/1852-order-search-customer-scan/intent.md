# Order search reads the whole Customer table ten times per search

Issue: #1852 · Author: Claude (owner: Trinh) · Status: in-progress · Created: 2026-12-28

## Problem

`buildOrderSearchConditions` (`packages/database/src/order.ts`) adds five separate `customer` relation filters
(phone, firstName × 2, lastName × 2). Prisma renders each as its own `LEFT JOIN "Customer"`, and the `count` query
repeats them: ten full scans of `Customer` (102k rows, every shop) per order search. Production EXPLAIN shows
5 × `Parallel Seq Scan on "Customer"`; `pg_stat_user_tables` shows 28 billion Customer rows read; the parallel hashes
fail with `could not resize shared memory segment` (176 × since 27/12). With a 5-connection Prisma pool, a few
searches hold every connection and the whole API queues: production collapsed on 28/12 16:15–16:33 (502 at 16:32).

## Proposed outcome

An order search returns the same orders as before without joining `Customer` when the matching customers are known:
one merchant-scoped `Customer` query (index on `merchantId`) returns their ids, the order query uses
`customerId IN (…)`. When that list cannot be built (no `unaccent`, more than 5000 matches) the old conditions stay,
merged into one `customer: { OR }` filter (one join instead of five).

## Affected users and systems

Every role with an order search box: web, iOS, Android (`GET /api/orders?search=` / `q=` and the list variants).
API only; no response, parameter or schema change.

## Constraints

- Same result set as before (order number, phone, first / last / full name, accent-insensitive names).
- Installed apps keep working unchanged (no shape change).
- Hotfix into `main-real` (owner, 28/12), then sync `main-real` → `dev` with a merge commit.

## Open questions

- None that block: ops changes (parallel query off, `PRISMA_CONNECTION_LIMIT=20`) are the owner's, outside this PR.

## Decision log

- 2026-12-28 — hotfix straight to `main-real` (owner: "hotfix lên main-real luôn").
