# Spec #1726

1. `app/[tenantKey]/products/opengraph-image.tsx` (edge, 1200×630 PNG), data from `GET /api/public/<t>/products?limit=24`
   (fetch cached 1 hour):
   - left: initials tile (`shopInitials`, as the page header), shop name (2 lines max, smaller when long), city of the
     main branch (`pickOutlet(orderOutlets(outlets), null)`: city + state, else merchant city), chip "n mẫu cho thuê"
     (none when 0), blue chip "Đặt thuê online" when `merchant.onlineBooking`, footer "AnyRent · anyrent.shop/<t>";
   - right: photos of the first 3 products with a photo (1 → one, 2 → two columns, 3 → 1 big + 2 small), product name
     at the bottom; a photo is used only if it downloads in 3 s, is ≤ 5 MB and is JPEG or PNG (bytes checked);
     none → blue panel with the initials tile and the call to action;
   - API error / unknown shop → the same card for "AnyRent" with no photos (never a 500).
2. Language (`emailLanguageFor(merchant)`, #1648): Vietnam → vi, Japan → ja, other → en.
3. `generateMetadata`: title "Tên shop – Xem mẫu và đặt thuê"; description = shop description (cut at 300) or
   "n mẫu cho thuê tại <city>. Xem mẫu, chọn ngày thuê và gửi yêu cầu cho shop." (booking off: "… Xem mẫu và liên
   hệ shop."); no `openGraph.images` / `twitter.images` (the file image is used; X falls back to og:image).
4. Unchanged: API, page content, other pages' share images.
