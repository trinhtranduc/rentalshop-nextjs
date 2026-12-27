# Web product form: unlock a sold-out product a branch still lists

Issue: #1849 · Author: agent for the owner · Status: in-progress · Created: 2026-12-27

## Problem

On Sửa sản phẩm, an OUTLET_ADMIN or OUTLET_INVENTORY sees "Chi nhánh của bạn chưa có sản phẩm này…" and cannot change
name, prices, photos or category when the branch has 0 units of the product (none on the shelf, none on rent). Reported
on production 27/12 by a shop with one branch, for a sold-out sale item.

The web form uses the #825 rule (`branchHoldsProduct`: stock > 0 or renting > 0). The API changed in #1341 (rule 15):
`holdsOrListsAt` also allows the edit when the branch lists the product ("Hiện ở chi nhánh"). A one-branch shop always
lists its products there, so the API accepts the save and only the web blocks it.

## Outcome

The web form locks the shared fields for a branch role only when the API would refuse them. OUTLET_STAFF is unchanged.
A sold-out product (0 units) can be saved on edit by anyone who may edit it, as the API and both apps allow.

## Constraints

- Web only. No API, iOS, Android or locale change.
- Delete keeps its own rule (#1779).

## Open questions

None. The owner said "ok" on 27/12 to the fix "web follows the API rule".
