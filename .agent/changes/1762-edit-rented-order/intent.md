# Sửa đơn đang thuê như lúc mới cọc, bỏ Gia hạn (iOS, Android, web)

Issue: #1762 · Author: agent for the owner · Status: in-progress · Created: 2026-12-09

Depends on #1750 (PR #1758, not merged on 09/12): the rent change `totalAmount − pickupTotalAmount` at Nhận trả, on the
detail and on the bills. Code read on `origin/dev` 90fa34208, `origin/main-real` 2e28b57cc and
`origin/fix/1750-return-rent-change` d6c656cd2. Mockup: tab "★ Sửa đơn đang thuê: như lúc mới cọc"
(`editrentedmock.html` in the one mockup page).

## Problem

A rented-out order (RENT, `PICKUPED`) can only change its return day, through **Gia hạn** on the apps, with a typed
"Tiền thuê thêm". Items, prices, discount and customer cannot change, and the return day can only move later. The web
has no way at all. Shops ask to edit a rented order the way they edit a booked one.

Where it is shut out today (all three also on `main-real`):

- iOS: `ViewModels/OrderDetailLogic.swift:222` `editable = (rent && reserved) || (sale && completed)`, `:227`
  `canEdit: editable && canManageOrders`; ⋯ sheet `:264`. Gia hạn: `Model/RentalExtension.swift:14-17` (PICKUPED,
  `orders.update`), sheet `Viewcontrollers/OrderDetail/OrderExtendSheetViewController.swift`.
- Android: `domain/orders/OrderDetailLogic.kt:170` (same rule, `canManageOrders`); ⋯ sheet
  `domain/orders/OrderActionSheet.kt:35-36`. Gia hạn: `domain/orders/RentalExtension.kt:29-35`,
  `ui/orders/v2/OrderExtendSheet.kt`.
- Web: detail `apps/client/app/orders/[id]/page.tsx:256` (inline rule), edit page guard
  `apps/client/app/orders/[id]/edit/page.tsx:42` → `canEditOrder` (`create/create-model.ts:781-782`). No Gia hạn.

The API already accepts every edit on a PICKUPED order: `PUT /api/orders/[orderId]` has no status gate for items, dates,
prices, discount or customer (`apps/api/app/api/orders/[orderId]/route.ts:382-1229`; business e2e BF-EDIT-13 pins "all
edits 200"). Stock moves by the difference while out (#504, `packages/database/src/order.ts:716-750`).
`pickupTotalAmount` is written only when the order becomes PICKUPED (`order.ts:688-691`) and is not in the update
whitelist (`order.ts:519-529`), so an edit never overwrites it.

## Proposed outcome

On iOS, Android and web a user who may use Sửa đơn opens it on a PICKUPED rental, with the same screens as for a booked
order, and:

- can change the return day (earlier or later; a newly picked day is today or later in Vietnam and not before the pickup
  day), items (add, remove, swap, quantity), line price and price type, the order discount, the customer and the notes;
  rent is recalculated exactly as the cart does for a booked order;
- sees the pickup day, the "Cọc trả trước" / installment row, the loyalty points used and the order type grey and
  untappable, with no extra tag or banner;
- sees, in the save step, "Trả khách X khi nhận trả" / "Thu thêm X khi nhận trả" instead of "Thu khi giao", equal to
  the amount the detail and the Nhận trả sheet show after saving (before any surcharge);
- settles the difference against the rent at hand-over at Nhận trả (#1750 row "Tiền thuê thay đổi"); the Nhận trả sheet
  gains a "Sửa đơn ›" link (a discount at return goes through it);
- no longer has Gia hạn in the new app builds, shipped in the same builds as this, never before.

Checks: unit tests on the three platforms for the lock rules, the date floor and the save-step amount (examples in
`spec.md`), server amounts (`amountDue` / `refundDue`) equal to the app amounts after each example, and a visible e2e on
web, iOS and Android.

## Affected users and systems

- Roles: MERCHANT, OUTLET_ADMIN (Sửa đơn today on the apps). OUTLET_STAFF / OUTLET_INVENTORY: see Q1.
- Apps: iOS, Android, web client. API: one small additive server rule for old orders (below). No schema change, no
  migration, no new field, no new error code.
- Data: `Order.totalAmount`, `OrderItem` rows, `OutletStock.renting` (#504), `Order.pickupTotalAmount` (old orders only).

## Constraints

- Installed apps cannot be updated. They keep Gia hạn, never offer Sửa đơn on a rented order, and compute return money
  locally without the rent change (pre-#1750). An order edited in a new app and returned in an old app is settled
  without the difference. The owner chose not to block old apps (out of scope, 08–09/12).
- No server re-pricing on a `returnPlanAt` change: old Gia hạn sends an absolute `totalAmount` (`RentalExtension.swift:88`,
  `RentalExtension.kt:15-17`); the apps keep computing the total.
- Vietnam civil days (`timezone-dates`); a same-day pickup and return still occupies that day.
- `pickupTotalAmount` must never change on an edit.
- iOS is the reference; Android matches; web follows the same rules in its own UI.
- Ship after #1750 (PR #1758). Gia hạn leaves the apps in the same builds as this feature.

## Open questions

Each comes from code that forces a choice the owner has not made. A recommendation is given; nothing is decided here.

- **Q1 — Staff and the return day (permissions, blocks step 6 of the plan).** OUTLET_STAFF and OUTLET_INVENTORY have
  `orders.update` but not `orders.manage` (`packages/auth/src/permissions.ts:250`, `:272`). On the apps Sửa đơn needs
  `orders.manage` (iOS `OrderDetailLogic.swift:227` + `Utils/PermissionManager.swift:143-145`; Android
  `OrderDetailLogic.kt:170` + `data/PermissionManager.kt:48-49`), while Gia hạn needs only `orders.update`
  (`RentalExtension.swift:14`, `RentalExtension.kt:29`). So today staff can Gia hạn but cannot Sửa đơn on the apps.
  "Quyền như Sửa đơn hiện tại" + "bỏ Gia hạn" therefore removes staff's only way to move a return day on the phone.
  On the web Sửa đơn has no role check at all (`[id]/page.tsx:256`), and no platform locks the line price for staff
  (iOS cart, Android `CartV2Screen.kt:869`, web `create/parts.tsx:614-621`); the API does not reject it either.
  Options: (A) staff get Sửa đơn on a rented order on the apps, with line price / price type locked for them in the UI
  (API unchanged, as today for web); (B) keep the app rule: only owner and managers, staff ask a manager to change a
  return day. Recommended: (B) for this issue (it is what "như Sửa đơn hiện tại" means in the code), with (A) as a
  follow-up if staff need it; the owner should confirm, because (B) takes something away from staff.
- **Q2 — Total of an order extended by Gia hạn (money, blocks steps 3–5).** Gia hạn raises `totalAmount` and the return
  day but leaves the lines as they were (`RentalExtension.swift:86-91`, `RentalExtension.kt:13-19`). The cart in edit
  mode recomputes the total from the lines (iOS `CartItem.subTotal` with the stored `rentalDays`, Android
  `Models.kt:304-320`, web `computeTotals`), and loads each line's stored day count (iOS `Cart.swift:633-706`,
  Android `CartStore.kt:749-780`). Opening Sửa đơn on an extended order therefore shows the total before the extension,
  and saving drops the typed "Tiền thuê thêm" (example X1 in `spec.md`). Old apps keep Gia hạn, so this keeps happening
  after release. Options: (A) on load of a handed-over order, give day-priced and block lines the order's current days
  (pickup → return, as the cart already does on any date change); a typed amount that differs from the day price is
  replaced by the day price, and the save step shows the new total; (B) carry the difference "stored total − lines" as
  a kept amount the cart adds to its total (new row). Recommended: (A), no new UI.
- **Q3 — Customer change on an order that used points (money).** The owner locked "điểm thưởng đã dùng" but left the
  customer editable. A customer change makes the server reverse the old customer's loyalty: points refunded, and
  `loyaltyDiscount` / `loyaltyPointsRedeemed` set to 0 (`route.ts:988-992` → `packages/loyalty/src/order-hooks.ts:288-357`),
  although that discount was already given at hand-over. Options: (A) on a rented order that used points, the customer
  row is grey too; (B) allow it with today's server rule. Recommended: (A). Rare: the new iOS and Android carts have no
  points UI; points come from the old iOS flow or web create.
- **Q4 — Availability window for an item added while out (stock).** The carts check the whole range pickup → return,
  excluding this order (iOS `CartV2ViewController.swift:935-990`, Android `CartOrderSubmit.kt:85-103`, web
  `OrderEditor.tsx:535`). For a rented order that range includes past days, so a product used by another, already
  returned order on those days can show as unavailable although it is in the shop. Options: (A) keep the cart's check;
  (B) for a handed-over order check from today (Vietnam) to the return day. Recommended: (B) on the three clients; the
  server check (only for shops with "Cho tạo đơn khi trùng lịch" off, `apps/api/lib/schedule-conflict-check.ts:159-226`)
  stays as is.

## Decision log

- 2026-12-08 — Same flow as Sửa đơn of a booked order: ⋯ › Sửa đơn › cart "Sửa đơn #n" (Huỷ sửa / Lưu thay đổi) ›
  "Lưu thay đổi đơn #n?" › detail "Đã lưu đơn #n" (owner).
- 2026-12-08 — Editable: return day (earlier or later, today or later, ≥ pickup day), items, line price and type, order
  discount, customer, notes. Locked, grey or disabled, no tag or banner: pickup day (calendar and cart date row),
  "Cọc trả trước" / installments, points used, order type. Papers / thế chân stay in their own sheet (#1279) (owner).
- 2026-12-08 — Save step: last row "Trả khách … / Thu thêm … khi nhận trả" (return money with the new total, thế chân
  included, no surcharge) (owner).
- 2026-12-09 — Gia hạn removed from the new apps, shipped together with this feature, never before; old apps keep it;
  the API route stays (owner, "chốt bỏ gia hạn").
- 2026-12-09 — A discount at return goes through a "Sửa đơn ›" link in the Nhận trả sheet; no discount field there;
  #1750 first as its own issue (owner, "có").
- 2026-12-09 — Web too (owner).
- 2026-12-09 — Out of scope: blocking old apps from returning an edited order, automatic % re-discount, automatic
  early-return, notifying the owner on a date change (owner).
- 2026-12-09 — Orders handed over before #505 (10/10/2026) have no `pickupTotalAmount`, so their rent change would stay
  0 and an edit would silently drop the difference (and move the pickup day's revenue). The API records the total
  before the first total change of such an order as its hand-over total. The mockup's to-do list already says "lưu tổng
  lúc giao cho đơn giao trước 10/10/2026 … Không thêm cột, không migration" (agent, from the owner-reviewed mockup).
  See `api-compat.md`.
- 2026-12-09 — Removing an item while out frees that unit at once (`OutletStock.renting` −1 on save, #504): the mockup
  says "bớt món = khách trả sớm món đó". An added item is priced over the order's days like any cart line; the shop can
  change its line price (agent, from the mockup and "tính lại đúng như giỏ").
- 2026-12-09 — The web edit flow has no save confirmation today (`OrderEditor.tsx:758`); "same flow" on web means no new
  dialog: the cart's "Còn thu khi giao" row (`create-model.ts:625`) becomes the return-money row for a rented order
  (agent; the owner may ask for a dialog instead).
- 2026-12-09 — The save-step amount uses the stored late fee and damage fee (normally 0 while the items are out; set
  after a #1744 "Nhận đồ, hoàn tiền sau"), so it always equals the detail's "Khi nhận trả" after saving; the surcharge
  typed later in Nhận trả is not in it (agent).
- 2026-12-09 — A return day that is already past (late order) stays as it is when only items or prices change; only a
  newly picked day must be today or later (agent).
- 2026-12-09 — Owner answered Q1–Q4: (Q1) Sửa đơn on a rented order is for the owner and managers only (`orders.manage`), staff keep no way to move the return day once Gia hạn goes; (Q2) when a rented order opens in Sửa đơn, day-priced and block lines take the order's current days; (Q3) the customer row is grey when the order used loyalty points; (Q4) availability for an item added while out is checked from today to the return day (Vietnam day). (owner)
