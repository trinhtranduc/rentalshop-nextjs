## API compatibility (app đã cài, so với `origin/main-real` 2e28b57cc)

Review lúc mở issue #1762 (skill `api-compat-review`, bước 1–3), làm lại trên diff thật khi mở PR. Tag mới nhất
`release-2026-10-12.2` đã cũ (không còn tạo tag từ đó), nên so với `origin/main-real` 2e28b57cc (05/12). Code đọc trên
`origin/dev` 90fa34208.

### Kết luận

**Có một thay đổi API nhỏ, chỉ thêm, không đổi hình dạng.** Mọi phần còn lại của #1762 nằm ở app và web.

- `PUT /api/orders/[orderId]` đã nhận mọi kiểu sửa trên đơn đang thuê: không có chặn theo trạng thái cho món, ngày, giá,
  giảm giá, khách (`apps/api/app/api/orders/[orderId]/route.ts:382-1229`; e2e BF-EDIT-13 "all edits 200"). Kho chạy theo
  phần chênh khi đang thuê (#504, `packages/database/src/order.ts:716-750`). Kiểm tra trùng lịch (#518) loại trừ chính
  đơn (`apps/api/lib/schedule-conflict-check.ts:219`). Không cần đổi gì cho những việc này.
- `pickupTotalAmount` chỉ được ghi khi đơn chuyển sang PICKUPED (`order.ts:688-691`), không nằm trong whitelist của
  `updateOrder` (`order.ts:519-529`), nên một lần sửa không bao giờ ghi đè nó. Không cần đổi.
- **Thay đổi duy nhất:** đơn giao trước #505 (10/10/2026) có `pickupTotalAmount = null`, nên tiền chênh của chúng luôn
  bằng 0 (`apps/api/lib/order-balance.ts:45-46`, `packages/utils/src/core/revenue-calculator.ts:129-135`). Nếu sửa đơn
  như vậy (+2 ngày, 300.000 → 500.000), 200.000 không được ai thu và doanh thu ngày giao nhảy lên 500.000. Đề xuất:
  trong `updateOrder`, khi đơn RENT đang PICKUPED (trước và sau request) có `pickupTotalAmount = null` và request đổi
  `totalAmount`, server lưu `totalAmount` cũ vào `pickupTotalAmount` trong cùng lần ghi. Không thêm cột, không
  migration, không thêm field, param, mã lỗi hay status code.

### 1. Thay đổi gì

| Route / khu vực | Thay đổi |
|---|---|
| `PUT /api/orders/[orderId]` qua `updateOrder` (`packages/database/src/order.ts`) | Đơn RENT, PICKUPED trước và sau, `pickupTotalAmount` null, request đổi `totalAmount` → lưu tổng cũ làm `pickupTotalAmount`. Select `oldOrder` thêm `pickupTotalAmount`. Các trường hợp khác giữ nguyên. |
| `POST /api/orders/[orderId]/revert` (cũng gọi `updateOrder`) | Cùng luật khi một lần hoàn tác đổi `totalAmount` của đơn như trên. Không client nào trên `main-real` hay `dev` gọi route này (`git grep "/revert"` chỉ thấy `/api/customers/.../revert` ở admin). |
| `PATCH /api/orders/[orderId]/status` | Không ảnh hưởng: schema của nó không có `totalAmount` (`status/route.ts:32-54`). |

### 2. Caller cũ (trên `origin/main-real`)

Chỉ có một đường gửi `totalAmount` cho đơn đang thuê từ app đã cài: **Gia hạn**.

- **iOS:** Gia hạn chỉ hiện cho đơn PICKUPED có quyền `orders.update`
  (`apps/mobile/POS ADBD/Model/RentalExtension.swift:14-16`). Body `{returnPlanAt, rentalDuration, totalAmount}`, với
  `totalAmount` chỉ khi "Tiền thuê thêm" > 0 (`RentalExtension.swift:88`). Gọi tại
  `Viewcontrollers/OrderDetail/OrderExtendSheetViewController.swift:192` → `Library/Services/OrderService.swift:560`
  (PUT `/api/orders/{id}`).
  Sửa đơn không mở cho đơn đang thuê (`ViewModels/OrderDetailLogic.swift:209`, `:219`). Body sửa từ giỏ có
  `status: nil` (`Model/Cart.swift:909`).
  App không đọc `pickupTotalAmount` (không có kết quả `git grep` trong `apps/mobile`). Màn Nhận trả tự tính, không có
  tiền chênh (`OrderDetailLogic.swift:440`). Lịch theo ngày đọc `amountDue` / `refundDue` của server
  (`Model/CalendarV2.swift:67-68`, `:119`).
- **Android:** Gia hạn hiện cho mọi vai trò có `orders.update`
  (`apps/mobile-android/app/src/main/java/com/anyrent/pos/domain/orders/RentalExtension.kt:29`). JSON
  `{returnPlanAt, rentalDuration?, totalAmount?}` (`RentalExtension.kt:15-17`). Gọi tại `ui/orders/v2/OrderExtendSheet.kt:163`
  → `data/ApiParity.kt:381` (PUT `/api/orders/$id`).
  Sửa đơn không mở cho đơn đang thuê (`domain/orders/OrderDetailLogic.kt:168`). Body sửa từ giỏ không có `status`
  (`data/ApiClient.kt:692-769`).
  App không đọc `pickupTotalAmount`. Nhận trả tự tính (`OrderDetailLogic.kt:394`). Danh sách, Việc cần làm và lịch đọc
  `amountDue` / `refundDue` (`data/ApiClient.kt:1628-1629`, `data/repository/DefaultTodayWorkRepository.kt:103-104`,
  `domain/calendar/CalendarLogic.kt:193-194`).
- **Web:** không có Gia hạn. Trang sửa từ chối đơn đang thuê (`apps/client/app/orders/create/create-model.ts:782`,
  `apps/client/app/orders/[id]/page.tsx:222`). `ordersApi.updateOrder` (`packages/utils/src/api/orders.ts:176`) không
  gửi `status`. `returnMoney` tự tính (`apps/client/app/orders/orders-model.ts:474`).
  Tab cũ mở từ lúc đơn còn RESERVED rồi lưu sau khi giao vẫn được API nhận. Nhưng đơn đó giao sau #505 nên đã có
  `pickupTotalAmount`, luật mới không chạm tới.

### 3. Đối chiếu từng mục

| Mục | Kết quả |
|---|---|
| Field response | Không thêm, không bỏ, không đổi kiểu. `pickupTotalAmount` (đã có từ #505, number hoặc null) chuyển từ null sang số cho các đơn cũ được đổi tổng. Không app cũ nào đọc nó. |
| Param request | Không đổi. Body Gia hạn cũ và body sửa từ giỏ được nhận như cũ. |
| Validation / mã lỗi / status | Không đổi. |
| Luật nghiệp vụ | Với đơn giao trước 10/10/2026: lần đổi tổng đầu tiên khi đang thuê cố định tiền thuê lúc giao. Sau đó `amountDue` / `refundDue` tính phần chênh, giống mọi đơn giao sau #505. |
| Ý nghĩa dữ liệu | Doanh thu của các đơn đó: ngày giao giữ tổng cũ thay vì nhảy theo tổng mới; phần chênh ghi vào ngày trả (luật #505). Đây là sửa có chủ ý. |
| Migration / env | Không có. |

### Bảng

| Route / khu vực | Thay đổi | iOS cũ | Android cũ | Web | Rủi ro |
|---|---|---|---|---|---|
| `PUT /api/orders/[orderId]` (`updateOrder`) | Đơn RENT đang PICKUPED, `pickupTotalAmount` null, request đổi `totalAmount` → lưu tổng cũ vào `pickupTotalAmount`. Không đổi shape. | Chỉ Gia hạn gửi `totalAmount` cho đơn đang thuê (`RentalExtension.swift:88` → `OrderExtendSheetViewController.swift:192`). Không đọc `pickupTotalAmount`. Nhận trả tự tính (`OrderDetailLogic.swift:440`): không đổi. Lịch theo ngày (`CalendarV2.swift:67-68`) hiện số của server, giờ có phần gia hạn. | Gia hạn (`RentalExtension.kt:15-17` → `ApiParity.kt:381`). Danh sách, Việc cần làm, lịch (`ApiClient.kt:1628-1629`, `DefaultTodayWorkRepository.kt:103-104`, `CalendarLogic.kt:193-194`) hiện "Thu X" có phần gia hạn. Màn Nhận trả tự tính (`OrderDetailLogic.kt:394`) không có: lệch giống mọi đơn gia hạn sau #505. | Không có Gia hạn. Trang sửa từ chối đơn đang thuê (`create-model.ts:782`). Model web cũ tự tính, không đổi. | Thấp. Chỉ đơn giao trước 10/10/2026 còn đang thuê và được đổi tổng. Đúng ý (#505). |
| `POST /api/orders/[orderId]/revert` (cùng `updateOrder`) | Cùng luật khi hoàn tác đổi tổng của đơn như trên. | Không gọi. | Không gọi. | Không gọi (chỉ admin gọi `/api/customers/.../revert`). | Không có với app. Ai gọi API trực tiếp: hoàn tác một lần Gia hạn cũ (trước #505) trên đơn cũ sẽ tính phần đó là tiền trả lại khi Nhận trả. |
| Luật (không đổi API): app mới sửa đơn đang thuê | App mới gửi body sửa từ giỏ hiện có cho đơn PICKUPED: món, ngày trả, giá, giảm giá, khách. Không gửi `status`, giữ `pickupPlanAt` và `depositAmount`. API đã nhận sẵn. | App cũ mở đơn đã sửa vẫn đọc bình thường (cùng shape). Nhận trả bằng app cũ không tính tiền chênh (`OrderDetailLogic.swift:440`): tổng hạ thì không trả lại khách, tổng tăng thì không thu thêm. | Giống iOS (`OrderDetailLogic.kt:394`). Danh sách hiện số đúng của server, màn Nhận trả hiện số sai. | Web deploy cùng API. Tab cũ đang mở đơn bị sửa chỉ cần tải lại. | Trung bình, **chủ shop đã chấp nhận** (chặn app cũ nằm ngoài phạm vi, 08–09/12). Shop có máy chưa cập nhật nên Nhận trả bằng app mới. |
| Luật (không đổi API): bỏ Gia hạn ở app mới | Route giữ nguyên, app cũ vẫn Gia hạn. | Vẫn có Gia hạn. | Vẫn có Gia hạn. | Không có. | Không có với API. Xem Q1 (quyền nhân viên) trong `intent.md`. |

### LOG

Một dòng `planned` trong `.agent/api-changes/LOG.md` cho thay đổi `updateOrder`, ở commit đầu của nhánh
`feat/1762-edit-rented-order`. Sẽ chuyển sang `dev` khi merge.
