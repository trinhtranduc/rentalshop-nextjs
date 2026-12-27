# Branch admin and kho edit any product of the shop; a sold-out product saves on edit (web)

Issue: #1849 · Author: agent for the owner · Status: in-progress · Created: 2026-12-27

## Problem

On Sửa sản phẩm, an OUTLET_ADMIN or OUTLET_INVENTORY sees "Chi nhánh của bạn chưa có sản phẩm này…" and cannot change
name, prices, photos or category when the branch has 0 units of the product. Reported on production 27/12 by a shop with
one branch, for a sold-out sale item. Saving a product with 0 units also failed on the web for every role ("Số lượng phải
lớn hơn 0"), while the API (`totalStock` min 0), iOS and Android accept 0.

## Decision log

- 27/12, first fix: the web follows the API rule (`holdsOrListsAt`, #1341 rule 15).
- 27/12, owner on the rule "admin chi nhánh chỉ sửa được tên, giá, ảnh khi chi nhánh còn hàng": **"đâu cần"**. The rule
  goes: OUTLET_ADMIN and OUTLET_INVENTORY change the shared fields of any product of their shop, on the web and in the API.
  Delete keeps its own rule (#1779). OUTLET_STAFF still edits its own branch stock only.

## Outcome

- Web and API: no hold / list condition on shared-field edits by OUTLET_ADMIN / OUTLET_INVENTORY.
- Web: an edit with 0 units saves; create still asks for a quantity.

## Constraints

- API change is a relaxation (a 403 becomes 200); old apps send the whole product and only gain. LOG row required.
- No iOS / Android change: the apps do not gate the form by this rule.
