# Spec — Rental cart on the public shop page

Issue: #1722 · Status: accepted · Intent: ./intent.md

## Behavior

Only when the shop takes online bookings (`onlineBooking` and an outlet with `acceptsOnlineBooking`). Otherwise the
page is unchanged.

1. A **Ngày thuê** bar sits under the search (lg: right of it). Without days it reads "Ngày thuê · Chọn ngày lấy –
   trả để xem giá" and a "Chọn" button; with days "12/12 → 14/12 · 3 ngày", the branch name and "Đổi".
2. The bar opens the dates panel: branch chips (accepting outlets, when more than one), a calendar (phone: one month;
   lg: two months), the picked range and its day count, "Xong". Xong is disabled until pickup and return are picked.
   Same day twice = 1 day. Return at most 60 days after pickup counted inclusive; later days are disabled. Past days are
   disabled. Closing without Xong changes nothing.
3. Xong sets the cart's branch and days. Branch = the page's branch: the header pill switches too (URL `?outlet=`).
4. Cards: with days set, a bookable product shows the price of one unit for those days (`priceForDays`): block / daily
   "550.000đ" + "3 ngày"; once "300.000đ / lần"; no price → "Liên hệ". Without days the card is as today.
5. A bookable product card has a + on the photo (aria "Thêm <name> vào giỏ"). In the cart → "− n +".
   − at 1 removes the item. + stops at 50. A 21st different product is refused with "Giỏ tối đa 20 món".
   + without days opens the dates panel; Xong adds that product (quantity 1); closing does not add it.
   A product that is not bookable (no price in the shop's mode with prices shown) has no +.
6. Product sheet with cart days: no "Đặt thuê" step and no calendar; the price card shows the cart range, its days, the
   price and the breakdown, with "Đổi" (opens the dates panel). Quantity, then "Thêm vào giỏ · <total>".
   Without cart days: as #1718 (Đặt thuê → calendar); the branch picked there becomes the page's branch.
7. Bottom bar (below lg): "Giỏ thuê · n món" (n = sum of quantities), the estimate when every line has one, "Xem giỏ".
   Hidden while a panel or sheet is open. A short "Đã thêm vào giỏ" shows after an add.
8. Cart (phone: sheet from the bar; lg: sticky right column, scrolls on its own):
   branch row and days row with "Đổi" (dates panel); one line per item: photo (if known), name, unit price for the days,
   − / + quantity, line total; "Tạm tính · n món"; name, phone, note, honeypot; "Gửi yêu cầu · <total>".
   Without days the send button is disabled and the days row says "Chọn ngày". lg with an empty cart: a short hint and
   "Chọn ngày thuê".
9. If the page's branch does not take online bookings, the cart, the bar and the dates panel say "Chi nhánh này chưa nhận
   đặt online" and offer the accepting branches; picking one switches the page.
10. Loading a saved cart: items kept; days before today are dropped; if the URL has no `?outlet=` and the cart's branch
    takes bookings, the page switches to that branch.
11. Stock (#1646 on, days set): one call to the new stock route for the page's products and the cart's products.
    Card: "Còn n" (n ≥ 2), "Còn 1" (amber), "Hết ngày dd/mm" (red). Sheet: "Còn n cái cho dd/mm → dd/mm" by the
    quantity. Cart line: "Còn n", and the amber note `stockShortWarn` when quantity > n. Sending stays allowed.
12. Send errors: `PRODUCT_NOT_FOUND` → "Có món shop không còn cho thuê. Bỏ món đó rồi gửi lại."; others as today.
13. Wording: "Giỏ thuê", "Xem giỏ", "Thêm vào giỏ", "Đã thêm vào giỏ" replace the request wording in 12 locales.
14. No "Nhắn Zalo" made from the phone number (owner, 03/12: some shops have no Zalo). Header, product sheet (shop
    without online booking), image search with no result and the tracking page show "Gọi" plus the links the branch
    added (#1643: Zalo, Facebook, Instagram, web…). A branch without links shows only "Gọi".

## Out of scope

Deposit total in the cart; different days per item; + on image-search results; shop apps; price refresh of items
already in a saved cart.

## API and data

New `GET /api/public/[tenantKey]/stock?outletId=&from=YYYY-MM-DD&to=YYYY-MM-DD&productIds=1,2,…`
- Public like `/availability`: same shop resolution (`BOOKING_DISABLED` 403 when booking is off), outlet must take
  requests (`BOOKING_OUTLET_UNAVAILABLE` 400), window valid and ≤ 62 days (`INVALID_DATE_RANGE` 400),
  1–100 numeric ids (`VALIDATION_ERROR` 400 otherwise).
- 200 `BOOKING_STOCK` `{ outletId, from, to, showStock, products: [{ productId, available, date }] }` where
  `available` = the fewest units left over the days (past days count 0), `date` = the first day with that count.
  Ids of other shops, inactive or deleted products are left out. Shop switch #1646 off → `showStock: false`,
  `products: []` (no counts leave the server).
- Two queries for the whole list (stock rows, overlapping RESERVED / PICKUPED rentals), same rules as `/availability`.
`GET /api/public/[tenantKey]/booking-requests/[code]`: `outlet.links` added (the branch's links through
`parseStoredOutletLinks`, same as the products route). Additive; every other field unchanged.
No schema change. No change to other routes. Mobile apps do not call `/api/public`.

## Acceptance

- Jest: new route (counts, switch off, scope, limits), cart helpers (add / set / caps / past days / line and cart
  totals / max return day), locales valid and keys present in 12 languages.
- Client `tsc` and lint add no errors; `yarn build` passes.
- Headed Chrome on a local API + web: phone 390px and desktop 1280px walk the mockup ①–⑥ and Ⓐ–Ⓓ, send a request,
  the tracking page shows every item.
