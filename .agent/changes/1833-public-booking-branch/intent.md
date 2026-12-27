# Intent — #1833

Status: accepted

## Problem
On the public shop page, a visitor on a branch that does not take online booking picks days in the dates panel (or the product sheet). With one other branch taking requests, the panel picks it unseen and the request goes there.

## Outcome
Whenever the page's own branch does not take requests, the panel and the product sheet show "Chọn chi nhánh nhận đặt online" and the accepting branch(es), even when there is only one. Behavior is unchanged when the page's branch takes requests.

## Constraints
Web only, no API change, no new key (reuses `products.public.booking.outletOffline`).

## Spec
`showsBranchChoice(pageOutletId, acceptingCount)` (`lib/outlet-picker.ts`): false with no accepting branch; true with 2+; with exactly 1, true only when the page's branch is not that accepting one. `RentalDatesPanel` and `BookingPicker` use it.

## Verified
Own DB, headed Chrome: branch 3 off, `?outlet=3`, + → panel shows the note and one chip; before the fix the request body had `outletId: 1` with no notice.
