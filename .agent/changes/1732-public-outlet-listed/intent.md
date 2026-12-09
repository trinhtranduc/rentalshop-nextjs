# Public shop: branch list uses "Hiện ở chi nhánh"

Issue: #1732 · Author: owner · Status: accepted · Created: 2026-12-05

## Problem

After #1724, picking a branch on the public shop still shows nearly the same products. The API filters by “has an OutletStock row”, but create/import already writes a row at every active outlet with `isListed: false` when unticked. Owner: “khi chọn chi nhánh nó chưa load các sản phẩm theo chi nhánh”.

## Proposed outcome

`GET /api/public/[tenantKey]/products?outletId=N` returns only products listed at N (`OutletStock.isListed = true`), same meaning as the merchant list’s `listedOutletId`. Stock 0 still included. Unticked → hidden on that public branch.

## Affected users and systems

Public visitors, public products API, `db.products.search` (`listedOutletId` already exists). POS does not call this route.

## Constraints

Admin English. Dual IDs. `main-real`. Additive response. Client already sends `outletId`.

## Open questions

None.

## Decision log

- 2026-12-05 — Owner reports branch picker still wrong after #1724/#1731.
