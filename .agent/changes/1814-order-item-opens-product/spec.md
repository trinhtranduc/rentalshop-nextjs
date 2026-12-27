# Spec — bấm vào món trong chi tiết đơn

Issue: #1814 · Status: accepted · Intent: ./intent.md

1. Chi tiết đơn (iOS `OrderDetailViewController.itemRow`, Android `OrderDetailV2Screen.ItemRow`): bấm vào dòng món mở chi tiết sản phẩm của `productId` (cùng màn mở từ danh sách sản phẩm).
2. Màn chi tiết sản phẩm tải sản phẩm theo `productId` (iOS `ProductService.loadProduct(productId:)`, Android route `product-v2/{id}`); trong lúc tải app không treo, bấm lần nữa không mở hai màn.
3. Quay lại về chi tiết đơn, giữ vị trí cuộn.
4. Dòng không có `productId` (đơn cũ) hoặc sản phẩm đã xoá / không còn quyền xem: báo một câu theo danh mục lỗi (không văng app, không màn trắng); đơn vẫn ở nguyên.
5. Vai trò hạn chế (`OUTLET_STAFF`): màn chi tiết sản phẩm hiện như khi mở từ danh sách (không Sửa, không giá vốn).
6. Dòng món là một vùng bấm (đọc được bằng VoiceOver / TalkBack, nhãn là tên món); các điều khác trong chi tiết đơn (Sửa, ghi chú, Giao đồ, Nhận trả) không đổi.
7. Một loại của sản phẩm con (#1305) mở chi tiết của loại đó (`productId` của dòng).

## Out of scope
Web; giỏ nháp (cart); danh sách đơn; thêm mũi tên ở dòng.

## API and data
Không đổi. `OrderItem.productId` (iOS `Int?`, Android `Int`) đã có.

## Acceptance
- [ ] Test đơn vị cho luật 4 (không `productId` thì không điều hướng, báo lỗi) mỗi nền tảng
- [ ] e2e có cửa sổ: mở đơn, bấm món, thấy chi tiết sản phẩm, Quay lại; sản phẩm đã xoá báo lỗi
- [ ] iOS và Android cùng hành vi
