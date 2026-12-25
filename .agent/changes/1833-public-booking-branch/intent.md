# Intent — #1833

Status: accepted

## Problem
On the public shop page, a visitor on a branch that does not take online booking picks days in the dates panel (or the product sheet). With one other branch taking requests, the panel picks it unseen and the request goes there.

## Outcome
One branch for the whole public page: the product list, the product sheet and the cart follow the page's branch (the header). While the page's branch takes online requests, the dates panel and the product sheet show no branch choice of their own. When it does not, they show "Chọn chi nhánh nhận đặt online" and the accepting branches (even one), and picking one switches the page.

## Constraints
Web only, no API change, no new key (reuses `products.public.booking.outletOffline`).

## Spec
`showsBranchChoice(pageOutletId, acceptingCount)` (`lib/outlet-picker.ts`): true only when at least one branch takes requests and the page's branch is not one of them. `RentalDatesPanel` and `BookingPicker` use it; `BookingPicker` gets `pageOutletId` (from `PublicProductGrid` through `PublicProductSheet`).

## Verified
Own DB, headed Chrome: 5/5 (no second choice in panel or sheet, cart branch = page branch, header switch moves the cart, request saved with the page branch); branch 3 off: panel shows the note and the accepting branch.
