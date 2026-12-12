# Intent #1767: tắt "Cho chọn ngày quá khứ" thì API luôn chặn ngày giao quá khứ, cả khi sửa đơn

Issue: #1767 · Status: accepted · Created: 2026-12-12

## Vấn đề

Shop **tắt** "Cho chọn ngày quá khứ" (`allowPastDates`, #1698) nhưng vẫn tạo được đơn thuê ở ngày đã qua, vì server chỉ
chặn khi client gửi capability `no-past-orders` (#1684, `apps/api/lib/order-pickup-day.ts`, `apps/api/app/api/orders/route.ts:741`):

- app cũ trên store (trước #1685, 27/11) không gửi capability;
- gọi API trực tiếp, không có header;
- sửa đơn (`PUT /api/orders/[orderId]`) không xét ngày; lịch sửa đơn trên web (`create-model.ts:852`), iOS và Android
  (`PickupDayRule`, #1685) không có ngày tối thiểu khi sửa.

## Kết quả mong muốn (chủ shop 12/12)

"nếu không cho phép tạo ngày quá khứ thì api sẽ báo lỗi nếu app chọn ngày quá khứ"; "khi sửa thì nếu chọn quá khứ cũng báo lỗi";
"app cũ mobile chọn quá khứ thì khi tạo server sẽ báo lỗi".

Khi cài đặt **tắt** (thiếu = tắt), đơn **thuê**, ngày theo giờ Việt Nam:

1. `POST /api/orders`: ngày giao trước hôm nay → `400 PICKUP_DATE_IN_PAST`, mọi client (có hay không có capability).
   Hôm nay luôn được, dù giờ đã qua.
2. `PUT /api/orders/[orderId]`: chỉ khi body **đổi** ngày giao (so ngày VN, không so giờ) sang một ngày trước hôm nay →
   `400 PICKUP_DATE_IN_PAST`. Đơn có ngày giao đã qua mà không đổi ngày giao vẫn sửa được. Gia hạn, Giao đồ / Nhận trả,
   `PATCH /status` không bị ảnh hưởng. Đơn bán không xét.
3. Cài đặt **bật**: không chặn gì.
4. Web, iOS, Android: khi cài đặt tắt, lịch tạo và lịch sửa không cho chọn ngày giao trước hôm nay; ngày giao cũ của đơn
   đang sửa vẫn giữ được. Lỗi `PICKUP_DATE_IN_PAST` hiện câu đã có.

## Người dùng và hệ thống

Mọi vai trò tạo / sửa đơn (`MERCHANT`, `OUTLET_ADMIN`, `OUTLET_STAFF`, `OUTLET_INVENTORY`, ADMIN qua cùng route).
API, web (`apps/client`), iOS, Android. Dữ liệu: `Merchant.settings.orders.allowPastDates` (JSON có sẵn).

## Ràng buộc

- Không field mới, không mã lỗi mới, không migration, không env.
- Ngày theo `Asia/Ho_Chi_Minh` (`timezone-dates`); đọc settings bằng `select: { settings: true }` + `readOrderSettings`,
  chỉ khi ngày đó sẽ bị chặn (đường thường không thêm truy vấn).
- App cũ trước #1685 không có câu dịch cho mã này: chủ shop chấp nhận (họ thấy lỗi chung hoặc câu `message` của server).
- iOS là chuẩn; Android đổi theo iOS.

## Câu hỏi mở

Không. Một điểm nhỏ ghi ở decision log (ngày trả trước hôm nay trên lịch sửa đơn).

## Decision log

- 2026-12-12 — Chặn mọi client khi tạo, kể cả app cũ (chủ shop, comment issue).
- 2026-12-12 — Sửa đơn: chỉ chặn khi đổi ngày giao sang ngày trước hôm nay; so ngày VN vì iOS ghi lại giờ đầu ngày khi sửa (chủ shop / người giao việc).
- 2026-12-12 — Lịch sửa đơn (cài đặt tắt) cho chọn: ngày giao cũ của đơn + từ hôm nay. Các ngày khác trước hôm nay bị tắt,
  kể cả làm ngày trả (lịch Android M3 không đổi ngày được chọn giữa lần chạm đầu và lần chạm cuối, nên ba nền tảng làm giống
  nhau). Ngày trả cũ đã qua vẫn giữ nếu không đụng lịch; muốn nhập ngày cũ thì bật cài đặt. (agent, chờ chủ shop xem)
- 2026-12-12 — Không làm trong #1767 (ngoài plan): route cũ `PUT /api/orders?id=N` (`apps/api/app/api/orders/route.ts` `PUT`)
  vẫn đổi được ngày giao mà không xét. Không client nào trên `main-real` gọi nó (web, iOS, Android dùng
  `PUT /api/orders/[orderId]`), nên chỉ gọi tay mới tới được. Đề xuất issue riêng nếu chủ shop muốn chặn cả đường này. (agent)
- 2026-12-12 — Owner agreed: with the setting off, the edit calendar offers today onward plus the order's own pickup day (other past days off, return day included); to enter old orders the shop turns the setting on. The existing `PICKUP_DATE_IN_PAST` text stays unchanged for edits. (owner)
