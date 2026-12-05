# #1726 Ảnh và chữ khi chia sẻ link trang shop

Owner, 2026-12-04: "với hình feature image khi share public page cần update lại cho phù hợp"; chốt mockup tab
"★ Ảnh khi chia sẻ link trang shop" (all 3 proposals: language as email #1648, one image per shop, old links keep the
cached image for a while).

## Why
A shared `anyrent.shop/<shop>/products` link shows `/anyrent-iphone-product.jpg` (a portrait screenshot of the
merchant app with demo "Stock" rows, cropped by Zalo / Facebook) and English text ("- Products", "Browse rental
products from … on AnyRent."). The avatar branch in `generateMetadata` never runs: nothing writes `Merchant.avatar`
and the public API does not return it.

## Outcome
Every shop link shows a 1200×630 picture of that shop (initials tile, name, city of the main branch, number of
products, "Đặt thuê online", 3 product photos) and a title / description in the shop's language.

## Constraints
No API change. Web only. Keep it simple: no logo upload (separate if wanted).
