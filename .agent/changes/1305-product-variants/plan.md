# Plan — Sản phẩm con: nhiều loại trong một sản phẩm

Issue: #1305 · Status: accepted · Spec: ./spec.md

Bắt đầu sau #1762. Một nhánh `feat/1305-product-variants`, nhiều commit. API và web trước, rồi iOS, rồi Android.
Một PR vào `dev`. Nếu PR quá lớn, tách thành phần A (API + web + trang shop) và phần B (iOS + Android) trên cùng issue.

## Steps

1. **Migration** (`db-migration`):
   - viết SQL nháp trong scratchpad: `CREATE TABLE "ProductGroup"`; `ALTER TABLE "Product" ADD COLUMN "groupId"`,
     `"variantName"`, `"ownPrice" … DEFAULT false`, `"variantSort" … DEFAULT 0`; index `Product(groupId)`; FK `SET NULL`;
   - chạy thử trên DB local riêng;
   - xin owner cho phép rồi mới đặt file vào `prisma/migrations/` (hook chặn file migration mới; #1747).
2. **Database** `packages/database/src/product-group.ts` (mới) và `product.ts`:
   - `createGroupWithVariants`, `addVariants`, `convertProductToGroup` (luật 10, trong 1 transaction);
   - `updateGroupShared` (luật 4, 5), `renameGroup` (luật 3), `deleteVariant`/`deleteGroup` (luật 9);
   - `listProductsGrouped` (luật 16);
   - viết test đơn vị trước cho từng hàm, với mock trả hàng không có các cột mới (bài học #1539).
3. **API** (`api-route-standard`):
   - `apps/api/app/api/product-groups/route.ts` (POST), `apps/api/app/api/product-groups/[id]/route.ts` (GET, PUT, DELETE);
   - `apps/api/app/api/products/[id]/variants/route.ts` (POST: thêm loại cho sản phẩm thường);
   - `apps/api/app/api/products/route.ts`: param `grouped`, thêm 3 key vào mỗi dòng (luật 12, 16);
   - `apps/api/app/api/products/[id]/route.ts` PUT: luật 13 cho loại, giữ #1788 từng loại;
   - xoá: `apps/api/app/api/products/[id]/route.ts` DELETE và batch-delete theo luật 9;
   - chỉ mục ảnh: chỉ loại đầu tiên đưa ảnh vào Qdrant; kết quả tìm bằng ảnh có `groupId` (luật 15);
   - trang shop: `apps/api/lib/public-product.ts`, `apps/api/app/api/public/[tenantKey]/products/route.ts` (luật 26);
   - `apps/api/app/api/products/listing/route.ts`: tick / bỏ tick áp cho cả nhóm (luật 29);
   - `bulk-import` (nhập tạo sản phẩm thường, không tạo nhóm), `merchants/[id]/products`, `admin/import-data`,
     `sync-standalone`: từ chối hoặc bỏ qua loại (luật 29);
   - giới hạn gói: `checkPlanLimitIfNeeded` nhận số dòng sắp tạo, kiểm tra `đang có + N` (luật 30);
   - cờ `productVariants` trong `apps/api/lib/mobile-app-config.ts` (luật 31).
4. **Mã lỗi, câu chữ** (`i18n-keys`): 3 mã lỗi mới vào `locales/*/errors.json`, iOS, Android, `errors-mobile.json`;
   chuỗi giao diện mới cho web và 2 app.
5. **Web** (`apps/client`):
   - `app/products/form/ProductFormPage.tsx`, `form-model.ts`: bảng loại (luật 24);
   - `app/products/list/list-model.ts` + danh sách: dòng mở/gập;
   - `app/products/[id]`: mục sản phẩm con;
   - tạo đơn `app/orders/create/`: chọn loại (luật 18, 19);
   - trang shop `app/[tenantKey]/products/components/PublicShop.tsx`, `PublicProductGrid.tsx`, `PublicProductSheet.tsx` (luật 27).
6. **iOS** (chuẩn, `mobile-parity`):
   - `Model/ProductsV2.swift` (model, luật 6, 7);
   - `Viewcontrollers/Products/v2/ProductsHomeViewController.swift`, `ProductsV2Views.swift` (luật 17, 18);
   - `ProductFormViewController.swift` (luật 21, 22), `ProductDetailViewController.swift` + `ProductDetailV2Logic.swift` (luật 23);
   - quét mã vạch (luật 19); chuỗi `vi-VN`, `en` và các ngôn ngữ đang có.
7. **Android** theo iOS:
   - `ui/home/v2/ProductsHomeScreen.kt`, `ProductsHomeViewModel.kt`, `ProductsV2Components.kt`;
   - `ProductFormV2Screen.kt`, `ProductDetailScreen.kt`;
   - `domain/products/ProductRules.kt`, `ProductDetailLogic.kt`;
   - `parseProduct` đọc 3 key mới bằng `opt*`.
8. **LOG** `.agent/api-changes/LOG.md`: một dòng #1305, status `dev`.

## Verify

- Test mới thêm: `product-groups-no-drift` (luật 29, 32: mọi đường ghi), `product-groups-plan-limit` (luật 30: N loại vượt trần thì từ chối cả lần).

- `cd tests && TZ=UTC yarn test` và `TZ=Asia/Ho_Chi_Minh yarn test`: không suite mới đỏ.
  Test mới:
  - `product-groups` (luật 3–11);
  - `products-list-grouped` (12, 16);
  - `product-update-variant-legacy` (13);
  - `public-products-groups` (26);
  - `locales-valid-json`, `mobile-error-catalog`.
- Golden `tests/api-compat`: `GET /api/products`, `GET /api/products/{id}`, `POST /api/orders` không đổi cho shop không có loại.
  Thêm ca: shop có loại, app cũ gọi mặc định nhận loại như sản phẩm.
- `yarn type-check` không thêm lỗi; `yarn lint` file đổi không thêm lỗi; `SKIP_ENV_VALIDATION=true yarn build` API + client.
- iOS: `ProductsV2Tests` + test mới, `xcodebuild … build`. Android: `./gradlew :app:testDebugUnitTest :app:assembleDebug`.
- E2E có cửa sổ (`mobile-e2e-local`, Chrome có đầu): tạo sản phẩm có 3 loại; thêm loại cho sản phẩm có đơn đang thuê;
  tạo đơn chọn loại; Giao đồ, Nhận trả; bill; xoá loại còn đơn bị chặn; trang shop chọn size.
- App cũ: build từ `origin/main-real` chạy với API mới. Danh sách thấy "Áo dài cưới đỏ · S"; tạo đơn, Giao đồ,
  Nhận trả; sửa cọc một loại thì cả nhóm đổi.

## Files

- `prisma/schema.prisma`, `prisma/migrations/<mới>` — bảng và cột mới (đợi owner cho phép)
- `packages/database/src/product-group.ts` (mới), `product.ts`, `index.ts` — logic nhóm
- `apps/api/app/api/product-groups/**`, `products/route.ts`, `products/[id]/route.ts`, `products/[id]/variants/route.ts`
- `apps/api/lib/public-product.ts`, `apps/api/app/api/public/[tenantKey]/products/route.ts`
- `apps/client/app/products/**`, `apps/client/app/orders/create/**`, `apps/client/app/[tenantKey]/products/components/**`
- iOS, Android: các file ở bước 6, 7; `locales/**`

## Risks

Bảng rủi ro đầy đủ (16/12) nằm ở issue #1305. Chốt: cao nhất là loại lệch nhau (luật 29, 32); bật dần bằng cờ (luật 31); tách PR A (API + web + trang shop) và B (iOS + Android).

- Phần dùng chung lệch giữa các loại nếu một đường ghi bỏ qua luật 4/5: mọi đường sửa sản phẩm đi qua một hàm chung, có test.
- App cũ sửa tên một loại không có tác dụng (luật 13); ghi trong ghi chú phát hành.
- Thêm loại cho sản phẩm có hàng lẫn size: đơn cũ tính vào loại đầu (owner chọn cách A).
- Giới hạn gói: mỗi loại tính 1 sản phẩm nếu owner không chọn khác.
- Migration thêm cột vào `Product`: `ADD COLUMN … DEFAULT` hằng số không ghi lại bảng trên Postgres 11+.

## Rollback

Revert PR. Bảng và cột mới ở lại (code cũ không đọc). Sản phẩm chính đã tạo không hiện nữa.
Các loại hiện như sản phẩm rời tên "Áo dài cưới đỏ · S", đơn và tồn vẫn đúng.

## Decision log (implementation)

- 2026-12-18 — Route names changed from the first plan, to reuse the product create path (images, outlet stock, plan limit, audit):
  - a main product with its variants is created by `POST /api/products` with an optional `variants` array (no `product-groups` POST);
  - `POST /api/products/{id}/variants` adds variants (a plain product becomes the first one);
  - `GET / PUT / DELETE /api/product-groups/{id}` for the main part; one variant's own data stays on `PUT /api/products/{id}`.
- 2026-12-18 — The variant rules live in one place, `packages/database/src/product-group.ts`, and are called from `db.products.update`
  (the function `PUT /api/products/{id}` and `merchants/[id]/products/[productId]` use). `updateProduct` in the same file is not used by a route.
- 2026-12-18 — Not in PR 1, next: `GET /api/products?grouped=1` (rule 16), the web (rules 17, 21–24, 27), the apps (iOS then Android).
  Image search keeps one entry per main product, its first variant (rule 15): create and edit refresh that one.


- 2026-12-18 — UI PR (this branch): `GET /api/products?grouped=1` (rule 16) done in `db.products.search` (`grouped: true` → the matching rows with every loại replaced by the group's first loại, count by rows) and the route (`group { id, name, variants[] }`, every loại shaped as a list row, today's free units counted for all of them). e2e BF-VAR-10, BF-VAR-11. The web, iOS and Android UI follow on the same branch family (`feat/1305-variants-ui`, `-ios`, `-android`).

- 2026-12-19 — UI PR: web (list, form, detail, create order, public shop), iOS and Android on one branch, all behind the `productVariants` flag (missing key = off on the apps). Findings carried into the PR body: `PUT /api/product-groups/{id}` takes FIXED and DAILY price options only (the group's BLOCK table is written per loại on the web, not at all on the apps); a saved loại cannot be renamed (the API ignores `variantName` on update); barcode scan of a loại is unit-tested but not run on a camera.
