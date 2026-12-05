# #1724 Trang shop: đổi chi nhánh thì tải lại sản phẩm của chi nhánh đó

Owner, 2026-12-04: "ở public product khi bấm chuyển chi nhánh cần reload lại sản phẩm theo chi nhánh".

## Why
Since #1643 the branch picker on the public shop page only switches the header (name, address, phone, links) and the
URL (`history.replaceState`). The list is every product of the shop, because `GET /api/public/[tenantKey]/products`
has no branch. A visitor at branch B sees products only branch A has, and can put them in B's cart (#1722).

## Outcome
The list always shows the products of the branch in the header: on first load (`?outlet=` or the main branch) and
after a switch (header or cart). One-branch shops: unchanged.

## Constraints
- Additive API only (`outletId` optional; absent or foreign = old answer). Installed apps do not call this route.
- Keep it simple: no new UI, no new strings.
