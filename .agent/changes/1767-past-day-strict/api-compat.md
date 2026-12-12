## API compatibility — #1767 (đối chiếu `origin/main-real` @ `fafab9204`, 11/12/2026)

Tag mới nhất `release-2026-10-12.2` cũ hơn: tag release không chạy từ khi tắt GitHub Actions, nên đầu nhánh `origin/main-real`
là bản khách đang chạy.

### Thay đổi

| Route / chỗ | Thay đổi |
|---|---|
| `POST /api/orders` (`apps/api/app/api/orders/route.ts`, `apps/api/lib/order-pickup-day.ts`) | Shop tắt "Cho chọn ngày quá khứ" (mặc định): đơn **thuê** có ngày giao (ngày VN) trước hôm nay → `400 PICKUP_DATE_IN_PAST` cho **mọi** client. Trước đây chỉ client gửi `X-Client-Capabilities: no-past-orders`. Hôm nay, tương lai, đơn bán, shop bật: như cũ. |
| `PUT /api/orders/[orderId]` (`apps/api/app/api/orders/[orderId]/route.ts`) | Shop tắt: body **đổi** ngày giao của đơn thuê (so ngày VN) sang một ngày trước hôm nay → `400 PICKUP_DATE_IN_PAST`. Không gửi `pickupPlanAt`, gửi lại cùng ngày (giờ khác cũng được), đổi sang hôm nay / tương lai, đơn bán, shop bật: như cũ. |

Không field mới, không đổi kiểu, không mã lỗi mới (`PICKUP_DATE_IN_PAST` có từ #1684, `errors.json` 12 ngôn ngữ), không
migration, không env. `PATCH /api/orders/[orderId]/status` không đổi.

### Caller cũ trên `origin/main-real`

| Client | Gọi | Hôm nay (main-real) | Sau #1767 |
|---|---|---|---|
| iOS tạo đơn (1.2.9, từ #1685) | `CartV2ViewController.swift:1186` lịch tối thiểu = hôm nay khi tạo; `Cart.swift:799` chặn ngày cũ trước khi gửi; gửi `no-past-orders` (`DepositPlan.swift:22`) | không gửi được ngày quá khứ khi tắt | không đổi |
| iOS sửa đơn | lịch sửa lùi một năm (`ProductsV2.swift:1286` trả `fallback` khi `isEditMode`); lưu bằng `CartOrderUpdate.send` (`CartViewModel.swift:360`, `CartV2ViewController.swift:1286`) → `Cart.swift:918` gửi `pickupPlanAt` (luôn có, cùng giá trị khi không đổi ngày) → `OrderService.swift:560` | đổi ngày giao sang ngày đã qua: lưu được | đổi sang ngày đã qua (shop tắt): `400`, hiện câu có sẵn `vi-VN.lproj/Localizable.strings:3342` qua `ErrorCodes.swift:1428`. Không đổi ngày giao: lưu được như cũ (so ngày VN) |
| iOS Gia hạn | `RentalExtension.swift:85-90` body `{ totalAmount, returnPlanAt, rentalDuration }`, không có `pickupPlanAt` | lưu được | không đổi |
| Android tạo đơn (main-real, từ #1685) | `CartV2Screen.kt:852` / `CartCheckoutScreen.kt:1015` `minDate = CartStore.minPickupDay()` (`PickupDayRule.kt:17`: hôm nay khi tạo); gửi `no-past-orders` (`DepositPlan.kt:27`) | không gửi được ngày quá khứ khi tắt | không đổi |
| Android sửa đơn | lịch sửa không có tối thiểu (`PickupDayRule.kt:17` trả `null` khi `editing`); lưu `CartOrderSubmit.kt:112` → `ApiClient.kt:692` (`pickupPlanAt` ở `:755`, ngày VN của giỏ) | đổi ngày giao sang ngày đã qua: lưu được | `400`, câu `ApiErrorMessages.kt:273` → `api_error_pickup_date_in_past`. Không đổi ngày: như cũ |
| Android Gia hạn | `ApiParity.kt:381` + `RentalExtension.kt:15-17` body `{ returnPlanAt, rentalDuration?, totalAmount? }` | lưu được | không đổi |
| Android màn chi tiết cũ (ô gõ ngày) | `OrderDetailActions.kt:162` `updateOrderFull` gửi `pickupPlanAt` gõ tay | lưu được | gõ ngày đã qua (shop tắt): `400`, kết quả không báo lỗi riêng (màn này chỉ tải lại); không gõ đổi ngày thì như cũ |
| App trước #1685 (27/11, `c0c4d3d09~1`) | không gửi capability, lịch tạo và sửa lùi một năm | tạo / sửa ngày quá khứ được | **bị chặn** (chủ shop đã chấp nhận 12/12). Không có câu riêng: iOS hiện `message` của server qua `ErrorCodes.swift:1434` (câu catalog vi/en theo Accept-Language), Android qua `ApiErrorMessages.kt:23` (`fallback` = `message`). Chưa kiểm trên máy thật; bản cũ hơn nữa có thể chỉ hiện lỗi chung |
| Web tạo | `create-model.ts:852` `minPickupDay` = hôm nay khi tạo; gửi capability | đã bị chặn | không đổi |
| Web sửa (tab cũ chưa tải lại) | `OrderEditor.tsx:631` không có tối thiểu khi sửa, `:335` không đọc settings khi sửa; lưu `OrderEditor.tsx:768` `ordersApi.updateOrder` | đổi sang ngày đã qua được | `400`, xử lý lỗi chung hiện `errors.PICKUP_DATE_IN_PAST` (có trong bundle cũ từ #1684). Web mới (cùng PR) tắt các ngày đó trên lịch |
| Gọi API trực tiếp | không header | tạo / sửa được | bị chặn như trên |

### Kiểm tra (skill bước 3)

| Mục | Kết quả |
|---|---|
| Field trả về | không đổi |
| Tham số / validation | payload cũ vẫn nhận; chỉ từ chối ngày giao quá khứ khi shop tắt |
| Mã lỗi / HTTP | `400 PICKUP_DATE_IN_PAST` xuất hiện thêm trên `POST` cho client không capability và trên `PUT`; mã đã có câu ở iOS / Android từ #1685, web từ #1684 |
| Quy tắc nghiệp vụ | chặt hơn có chủ đích (chủ shop 12/12) |
| Auth, phân trang | không đổi |
| Ý nghĩa dữ liệu | không đổi |
| Migration / env | không có |

### Kết luận

Rủi ro **thấp, có chủ đích**: chỉ thêm từ chối khi shop tắt cài đặt (mặc định). Người thấy khác:
(1) app trước 27/11 tạo / sửa đơn ở ngày đã qua (chủ shop chấp nhận); (2) iOS 1.2.9 / Android main-real **đổi** ngày giao
của đơn sang ngày đã qua khi sửa — có câu dịch; (3) tab web cũ khi sửa. Đơn cũ ở quá khứ không đổi ngày giao vẫn sửa được;
Gia hạn, Giao đồ / Nhận trả không bị ảnh hưởng.

Rủi ro phụ (hiếm): app rất cũ (trước #596) ở máy đặt múi giờ ngoài VN có thể gửi lại ngày giao lệch một ngày khi sửa đơn
quá khứ mà không đổi ngày → bị chặn.
