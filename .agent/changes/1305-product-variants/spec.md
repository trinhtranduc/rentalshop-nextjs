# Spec — Sản phẩm con: nhiều loại trong một sản phẩm

Issue: #1305 · Status: accepted · Intent: ./intent.md · Mockup: tab "★ Sản phẩm con" (`sanphamcon.html`)

Từ ngữ: **sản phẩm chính** = một dòng `ProductGroup`. **Loại** = một dòng `Product` có `groupId`.
**Sản phẩm thường** = `Product` không có `groupId`. **App cũ** = iOS/Android/web tab build trước thay đổi này
(không gửi tham số mới). App cũ đối chiếu với `origin/main-real` (tag `release-2026-12-14.3`).

## Behavior

### Dữ liệu và luật chung

1. Sản phẩm thường giữ nguyên mọi response và hành vi. Golden `tests/api-compat` cho `GET /api/products`,
   `GET /api/products/{id}`, `POST /api/orders` không đổi khi shop không có loại nào.
2. Một loại là một sản phẩm đầy đủ:
   - có `id`, mã vạch (duy nhất theo shop, tự tạo như #994), `OutletStock` từng chi nhánh;
   - có đơn, còn trống, trùng lịch, lịch sử thay đổi của riêng nó;
   - dòng đơn trỏ `productId` của loại. Không có field mới trên `OrderItem`.
3. Tên loại lưu đầy đủ: `Product.name = "<tên chính> · <tên loại>"`, tên loại ở `Product.variantName`.
   - Đổi tên chính thì đổi `name` của mọi loại.
   - Đơn cũ giữ tên đã chụp (`OrderItem.productName`), không đổi.
4. Dùng chung, luôn giống nhau ở mọi loại của một sản phẩm chính: cọc, ảnh, danh mục, mô tả, "Hiện ở chi nhánh".
   Sửa một trong các field này ở bất kỳ loại nào (kể cả từ app cũ) thì API ghi cho mọi loại cùng nhóm.
5. Giá chung: mọi loại có `ownPrice = false` giữ cùng giá thuê, giá bán, giá vốn, kiểu tính giá, bảng giá
   (`pricingOptions`). Sửa giá ở sản phẩm chính thì ghi cho các loại đó.
   - Loại có `ownPrice = true` giữ giá riêng.
   - Tắt "Giá riêng" thì loại lấy lại giá chung.
   - Sản phẩm chính hiện giá chung. Nếu mọi loại đều có giá riêng, hiện giá thấp nhất kèm chữ "từ".
6. Tên loại: không rỗng sau khi bỏ khoảng trắng, tối đa 40 ký tự.
   Không trùng trong cùng sản phẩm chính (so không phân biệt hoa thường). Tối đa 50 loại mỗi sản phẩm chính.
7. Số lượng sản phẩm chính = tổng số lượng các loại (chỉ đọc). Còn hôm nay = tổng còn của các loại.
8. Luật #1788 áp cho từng loại: không giảm số lượng một loại xuống dưới số đang thuê của loại đó.
9. Xoá loại: theo luật xoá sản phẩm (`PRODUCT_HAS_OPEN_ORDERS`, xoá mềm).
   - Xoá sản phẩm chính: xoá mọi loại; bị chặn nếu một loại còn đơn chưa xong.
   - Còn 0 loại thì sản phẩm chính bị xoá mềm theo.

### Thêm loại cho sản phẩm đang có (cách A)

10. Thêm loại lần đầu cho một sản phẩm thường P:
    - tạo sản phẩm chính G với tên của P;
    - P thành loại đầu tiên của G: giữ `id`, số lượng từng chi nhánh, mã vạch, đơn, lịch sử. Người dùng đặt tên loại;
    - `P.name` đổi thành `"<tên chính> · <tên loại>"`;
    - các loại thêm mới chép phần dùng chung và giá chung từ P, mã vạch mới.
11. Sau bước 10, đơn cũ của P vẫn tính vào loại đầu tiên. Không có bước chọn lại loại cho đơn cũ.

### App cũ (không gửi tham số mới)

12. `GET /api/products` mặc định trả mỗi loại như một sản phẩm, như hôm nay, không bao giờ trả sản phẩm chính.
    Mỗi dòng có thêm `groupId`, `variantName`, `ownPrice` (`null`/`false` với sản phẩm thường).
13. `PUT /api/products/{id}` trên một loại từ app cũ:
    - cọc, ảnh, danh mục, mô tả: áp cho cả nhóm (luật 4);
    - giá khác giá chung: loại đó thành `ownPrice = true` với giá gửi lên;
    - tên khác tên đang lưu: bỏ qua, trả tên đang lưu;
    - số lượng, mã vạch: của riêng loại đó, như hôm nay.
14. Tạo đơn, Giao đồ, Nhận trả, còn trống, in bill trên app cũ với một loại: như sản phẩm thường, tên dòng có tên loại.
15. Tìm bằng ảnh: mỗi sản phẩm chính chỉ đưa ảnh của loại đầu tiên vào Qdrant.
    - App cũ nhận loại đó.
    - App mới nhận cả sản phẩm chính.

### App mới

16. `GET /api/products?grouped=1`: mỗi sản phẩm chính là một dòng.
    - Dòng đó là loại đầu tiên, kèm `group: { id, name, variants: [...] }`. Mỗi phần tử trong `variants` là một
      loại với `id`, `variantName`, `barcode`, `ownPrice`, giá, số lượng, đang thuê, còn từng chi nhánh.
    - Phân trang đếm theo dòng.
    - Tìm theo tên hoặc mã vạch của bất kỳ loại nào trả về dòng của sản phẩm chính.
17. Danh sách sản phẩm (iOS, Android, web): một dòng cho mỗi sản phẩm chính, nhãn "N loại", "Còn x/y hôm nay".
    Sản phẩm thường như hôm nay.
18. Bấm + ở sản phẩm chính mở bảng "chọn loại" (màn 8):
    - mỗi loại có số còn trống theo ngày của giỏ và nút − / +;
    - loại hết chỗ thì mờ, trừ khi shop bật "Cho tạo đơn khi trùng lịch";
    - "Thêm vào giỏ · N món" thêm các loại đã chọn.
19. Quét mã vạch của một loại thì thêm thẳng loại đó, không mở bảng chọn.
20. Giỏ, chi tiết đơn, bill in, ảnh chia sẻ, lịch: tên dòng "Áo dài cưới đỏ · S" (từ `productName`).
21. Form Thêm/Sửa sản phẩm (màn 1, 2, 5):
    - ô "Sản phẩm con" dưới Số lượng, nút "+ Thêm loại";
    - mỗi dòng có tên loại và số lượng − / +; ✕ bỏ loại chưa lưu;
    - có loại thì ô Số lượng chính khoá, bằng tổng;
    - sản phẩm thường có số lượng: thêm loại lần đầu thì hiện băng "Loại đầu tiên = sản phẩm đang có" (luật 10).
22. Bấm › ở một loại (màn 3): tên loại, số lượng (shop nhiều chi nhánh: ô tồn từng chi nhánh như hiện nay),
    mã vạch (sửa hoặc quét), công tắc "Giá riêng" + ô giá, nút "Xoá loại".
23. Chi tiết sản phẩm chính (màn 4):
    - mục "Sản phẩm con (N)": mỗi loại có số lượng, đang thuê, mã vạch, còn;
    - lịch còn trống 7 ngày, chọn "Tất cả" hoặc từng loại. "Tất cả" = tổng các loại.
24. Web, form Sửa sản phẩm: bảng loại (tên, số lượng, đang thuê, mã vạch, giá riêng, xoá), "+ Thêm loại".
    Danh sách web: dòng sản phẩm chính mở/gập được để xem các loại.
25. `OUTLET_STAFF` không thấy ô giá và công tắc "Giá riêng". API từ chối giá từ vai trò này như hôm nay.

### Trang shop công khai

26. `GET /api/public/{tenantKey}/products` thêm `groupId`, `variantName` vào danh sách field công khai (`toPublicProduct`).
27. Trang shop mới: một ô cho mỗi sản phẩm chính. Sheet sản phẩm có hàng chọn size.
    Lịch còn trống (#1646) và giỏ thuê (#1722) theo loại đã chọn.
28. Tab trang shop cũ chưa tải lại: thấy từng loại như sản phẩm rời, vẫn đặt được.

### Ghi vào mọi đường sửa, giới hạn gói, bật dần (owner chốt 16/12)

29. Mọi đường ghi vào `Product` đi qua một hàm chung giữ luật 4, 5: `POST/PUT /api/products`, `PUT /api/products/{id}`,
    `POST /api/products/listing` (tick / bỏ tick "Hiện ở chi nhánh" một loại thì áp cho cả nhóm), `bulk-import`,
    `batch-delete`. Đường `merchants/[id]/products`, `admin/import-data`, `sync-standalone` không được tạo
    hay sửa riêng một loại: từ chối hoặc bỏ qua loại, có test.
30. Giới hạn số sản phẩm của gói: mỗi loại tính 1 sản phẩm (như hôm nay khi tạo rời). Mọi lần tạo thêm
    (sản phẩm chính kèm N loại, thêm loại, thêm nhiều loại cùng lúc) kiểm tra `số đang có + số dòng sắp tạo`
    so với giới hạn gói, không chỉ kiểm tra một lần. Vượt thì từ chối cả lần tạo, không tạo dở.
31. Bật dần: `/api/mobile/app-config` có cờ `productVariants`. App mới chỉ hiện giao diện loại khi cờ bật
    (cờ tắt thì app chạy như hôm nay); web và trang shop theo cờ tương tự. Chỉ bật cờ sau khi API đã lên production.
32. Test "không loại nào lệch": sau mỗi đường ghi ở luật 29, mọi loại cùng nhóm có cùng cọc, ảnh, danh mục, mô tả,
    "Hiện ở chi nhánh", và cùng giá khi `ownPrice = false`.
33. Tìm bằng ảnh trên app cũ trả loại đầu tiên và app cũ thêm thẳng vào giỏ không hỏi size: ghi vào ghi chú
    phát hành (không sửa được vì app cũ không cập nhật). App mới nhận `groupId` và mở bảng chọn loại.

## Out of scope

- Nút "Gộp" các sản phẩm đã tạo rời, nút "Tách ra" (issue sau, owner 15/12).
- Ảnh riêng từng loại (owner 15/12).
- Thuộc tính nhiều chiều (Size × Màu): tên loại là một ô chữ tự do ("M / Đỏ").
- Cọc riêng từng loại.
- Nhập/xuất file theo nhóm: xuất vẫn mỗi loại một dòng; nhập tạo sản phẩm thường.
- Trang `admin`.
- Báo cáo gộp theo sản phẩm chính: báo cáo vẫn mỗi loại một dòng ("Áo dài đỏ · S", "· M" tách dòng). Làm ở issue sau cùng "Gộp".

## API and data

- Bảng mới `ProductGroup`: `id Int` tự tăng (id ngoài dạng số), `merchantId`, `name`, `createdAt`, `updatedAt`, `deletedAt?`.
- `Product` thêm:
  - `groupId Int?` (FK `ProductGroup`, `onDelete: SetNull`, index);
  - `variantName String?`;
  - `ownPrice Boolean @default(false)`;
  - `variantSort Int @default(0)`.
- Không đổi `OrderItem`, `OutletStock`, `ProductPricingOption`.
- Route mới cho app mới (tên cuối cùng ở `plan.md`): tạo sản phẩm chính kèm loại, sửa (dùng chung, giá chung,
  thêm/đổi tên/sắp xếp/xoá loại), thêm loại cho sản phẩm thường (luật 10).
  Mọi route theo `api-route-standard`, phạm vi merchant/chi nhánh như route sản phẩm.
- Mã lỗi mới: `PRODUCT_VARIANT_NAME_REQUIRED`, `PRODUCT_VARIANT_NAME_DUPLICATE`, `PRODUCT_VARIANT_LIMIT`.
  Mỗi mã cần: `locales/*/errors.json` (12 ngôn ngữ), iOS `Localizable.strings`, Android `strings.xml` +
  `ApiErrorMessages.kt`, `locales/vi/errors-mobile.json`.
- Câu chữ mới (vi, en và đủ ngôn ngữ đang bật): "Sản phẩm con", "+ Thêm loại", "N loại", "Còn x/y hôm nay",
  "Giá riêng cho loại này", "Xoá loại", "Chọn loại", "Thêm vào giỏ · N món", "Loại đầu tiên = sản phẩm đang có".

### API compatibility (so với `origin/main-real`)

| Route / vùng | Thay đổi | iOS cũ | Android cũ | Web / tab cũ | Rủi ro |
|---|---|---|---|---|---|
| `GET /api/products` | mặc định như cũ, loại là sản phẩm; thêm key `groupId`, `variantName`, `ownPrice`; `grouped=1` chỉ app mới gửi | `ProductService.swift:117` (`loadProducts`), `Codable` bỏ qua key lạ | `ApiClient.kt:878`, `parseProduct` `ApiClient.kt:1523` đọc theo key | như app cũ | thấp |
| `GET /api/products/{id}` | thêm 3 key | `ProductService.swift:207` | `ApiClient.kt:895` | — | thấp |
| `PUT /api/products/{id}` | trên một loại: phần dùng chung ghi cả nhóm, giá khác thành giá riêng, đổi tên bị bỏ qua (luật 13) | `ProductService.swift:319` | `ApiClient.kt:931`, `ApiParity.kt:609` | như app cũ | thấp: chỉ khi shop đã tạo loại bằng app mới |
| `DELETE /api/products/{id}` | loại = sản phẩm | `ProductService.swift:249` | `ApiClient.kt:938` | — | thấp |
| `POST/PUT /api/orders`, availability | không đổi, loại là sản phẩm | — | `ApiParity.kt:523` | — | không |
| `POST /api/products/searchByImage` | chỉ loại đầu tiên có ảnh trong chỉ mục | — | `ApiClient.kt:967` | — | thấp |
| `GET /api/public/{tenantKey}/products` | thêm `groupId`, `variantName` | — | — | tab cũ thấy từng loại | thấp |
| `prisma` | bảng mới, 4 cột có default/nullable | — | — | — | thấp |

## Acceptance

- [ ] Mỗi luật 1–33 có test, lệnh hoặc bước kiểm tra UI trong `plan.md`
- [ ] Golden api-compat xanh ở `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`; test riêng cho luật 4, 5, 10, 12, 13, 29, 30, 32
- [ ] iOS và Android cùng làm luật 17–25; iOS là chuẩn
- [ ] Câu chữ mới đủ các ngôn ngữ; mã lỗi mới đủ catalog mobile
- [ ] Đơn huỷ không tính doanh thu, ngày theo giờ Việt Nam, giới hạn vai trò vẫn đúng
- [ ] Dòng `.agent/api-changes/LOG.md`
