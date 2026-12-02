# #1710 Public shop price: per rental, per day or by day block

## What the owner wants (2026-12-02)
When "Hiện giá trên trang shop" is on, the shop owner also picks **Cách tính giá: Theo lần / Theo ngày / Theo block ngày**
(the third kind added by the owner the same day: "có 3 loại theo lần, theo ngày và theo block ngày").
On the public product page the customer picks the number of rental days and sees the price for that choice.
The product detail screens of the apps and the web (shop side) show every price kind the product has, with the full
block table, and say what the public page shows for that product.

Mockup: tab "★ Giá trên trang shop" in https://claude.ai/artifact/9b56KwErJWiGpiyFEfyEY4

## Why
Today the public page knows only per-rental and per-day prices. A product priced by a day-block table shows its 1-day
price as "Thuê theo lần", and the online booking estimate is always the 1-day price, whatever the dates.

## Decisions (owner, 2026-12-02)
1. A product without the chosen price kind shows "Liên hệ". Exception: in block mode a product with only a per-day
   price shows per-day × days.
2. The days stepper shows in per-day and block modes. Per-rental mode: "500.000đ / lần".
   Per-day mode: per-day price × days; a product without a per-day price shows "Liên hệ" (a block table does not count).
3. Editable on the web and in the iOS/Android apps (Basic plan is phone-only). Shop owner only.
4. A shop that has not chosen keeps today's public page.
5. Product detail (apps + web): full block table and a "Trang shop đang hiện: …" line; web folds the table into the
   Giá card.

## Constraints
- Installed apps cannot be updated: additive API only, no migration (`Merchant.settings` JSON).
- Money rule = `calculateBlockRentDetail` (same as order creation). Days = pickup..return, both ends counted.
