# Product export has every price type

Issue: #1784 · Author: agent · Status: in-progress · Created: 2026-12-14

## Problem

The products file (`GET /api/products/export`; Xuất Excel on web, admin and the apps) has only "Rent Price" (a copy of the
default option's price, without saying per rental or per day) and "Deposit". Per-rental, per-day and day-block prices,
the default pricing, sale price, cost price and category are missing.

## Proposed outcome

The file keeps every old column (same names, same relative order) and adds `Category`, `Per-rental Price`,
`Per-day Price`, `Day-block Price` (one text cell), `Default Pricing`, `Sale Price`, and `Cost Price` for callers with
`products.manage`. Excel and CSV have the same columns.

## Affected users and systems

Every role with `products.export` (ADMIN, OPS, MERCHANT, OUTLET_ADMIN, OUTLET_INVENTORY); `api` only. Web, admin, iOS and
Android download the file and do not parse it.

## Constraints

No change to import. Cost price stays hidden from callers without `products.manage` (OPS), as in the product list.

## Open questions

None.

## Decision log

- 2026-12-14 — Export only; re-importing the file still skips existing barcodes (owner asked "đã thêm cột chưa?" after the proposal, agent).
- 2026-12-14 — English headers like the existing columns; no locale plumbing in the API file (agent, keep it simple).
