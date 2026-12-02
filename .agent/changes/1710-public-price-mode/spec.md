# Spec #1710

## Data and API (additive)
- `Merchant.settings.publicPriceMode`: `'FIXED' | 'DAILY' | 'BLOCK'`; missing/other = not chosen (`null`).
- `PUT /api/settings/merchant` `{ "publicPriceMode": "FIXED" | "DAILY" | "BLOCK" }`: MERCHANT or ADMIN (else `403 INSUFFICIENT_PERMISSIONS`);
  any other value `400 INVALID_INPUT`; a setting-only body (no business name needed); keeps the other `settings` keys.
  The answer adds `publicPriceMode` (`'FIXED' | 'DAILY' | 'BLOCK' | null`). `showPublicPrice` is unchanged (boolean, own column).
- `GET /api/users/profile`: `merchant.publicPriceMode` (`'FIXED' | 'DAILY' | 'BLOCK' | null`), next to `merchant.showPublicPrice`.
- `GET /api/public/[tenantKey]/products`: `data.merchant.publicPriceMode` (`null` when not chosen; also `null` when prices are hidden).

## Price kinds of a product
- **Per rental (FIXED)**: an active FIXED option with price > 0; a product with no options: `rentPrice` > 0 unless `pricingType` is DAILY.
- **Block**: an active BLOCK option whose table is valid (`isValidBlockTable`).
- **Per day (DAILY)**: an active DAILY option with price > 0; a product with no options: `rentPrice` > 0 when `pricingType` is DAILY.

## Public page (web), prices on
| Mode | Product | Card | Detail sheet | Booking estimate (N days × qty) |
|---|---|---|---|---|
| not chosen | any | today | today | today |
| FIXED | per rental | `500.000đ` | `500.000đ / lần`, no stepper | price × qty |
| FIXED | none | `Liên hệ` | `Liên hệ` | none |
| DAILY | per day | `100.000đ /ngày` | stepper, per day × N | per day × N × qty |
| DAILY | no per day (block table does not count) | `Liên hệ` | `Liên hệ` | none |
| BLOCK | block | `từ 300.000đ` | stepper (1..90, starts at 1), `calculateBlockRentDetail(days)` | block(N) × qty |
| BLOCK | per day only | `100.000đ /ngày` | stepper, per day × N | per day × N × qty |
| BLOCK | neither | `Liên hệ` | `Liên hệ` | none |
Prices off: as today ("Liên hệ"). Example: tiers 300/450/550k, +100k/day → 1d 300k, 3d 550k, 5d 750k; hold-last → 5d 550k.
Under the block price: "giá 3 ngày 550.000 + 2 ngày thêm × 100.000" when extra days apply.

## Shop-side product detail (web, iOS, Android)
- Block table: one row per tier "`startDay + i` ngày — price", then "Quá `last` ngày: +X / ngày" or "giữ giá khối cuối".
  iOS/Android: replaces the "Khối ngày 300.000" tile. Web: rows under the "Giá theo khối ngày" row of the Giá card;
  the separate "Bảng giá theo ngày" card goes (its edit link moves into the Giá card for users who edit prices).
- Line "Trang shop đang hiện: …" (only for users who see prices):
  | showPublicPrice | mode | product | line |
  |---|---|---|---|
  | off | any | any | warn: "Liên hệ" · "Đang tắt Hiện giá." |
  | on | null | any | no line |
  | on | FIXED | per rental | ok: "Theo lần · 500.000đ / lần" |
  | on | FIXED | none | warn: "Liên hệ" · "Shop tính giá theo lần, sản phẩm này chưa có giá theo lần." |
  | on | DAILY | per day | ok: "Theo ngày · 100.000đ / ngày" |
  | on | DAILY | none | warn: "Liên hệ" · "Shop tính giá theo ngày, sản phẩm này chưa có giá theo ngày." |
  | on | BLOCK | block | ok: "Theo block ngày · từ 300.000đ" |
  | on | BLOCK | per day only | ok: "Theo ngày · 100.000đ / ngày" |
  | on | BLOCK | neither | warn: "Liên hệ" · "Shop tính giá theo block ngày, sản phẩm này chưa có bảng block." |

## Settings
- Web, Cài đặt › Trang công khai & đặt online: under "Hiện giá trên trang shop", while it is on, radio "Cách tính giá":
  Theo lần ("Một giá cho mỗi lần thuê, không đổi theo số ngày.") / Theo ngày ("Khách chọn số ngày, giá = giá theo
  ngày × số ngày.") / Theo block ngày ("Khách chọn số ngày, giá lấy từ bảng
  block ngày của sản phẩm. Sản phẩm chỉ có giá theo ngày: giá ngày × số ngày."), hint "Sản phẩm không có kiểu giá này
  hiện “Liên hệ”.", and when none is chosen "Chưa chọn: trang hiện giá như hiện nay." Shop owner only.
- iOS / Android: Cài đặt gets a row "Trang công khai" → screen with the "Hiện giá trên trang shop" switch and the
  "Cách tính giá" choice (hidden while prices are off). MERCHANT edits; other roles see it dimmed. Optimistic save, roll back on error.

## Strings
Web: `locales/<12 languages>/{settings,products}.json`. iOS: 12 `*.lproj`. Android: 12 `values*`.
