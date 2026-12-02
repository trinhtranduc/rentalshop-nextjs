# Intent #1706

## Muốn gì
Dòng đơn trong app hiện thêm số điện thoại khách cạnh tên, để nhân viên nhận ra khách nhanh (hai khách trùng tên, khách gọi tới đọc số). Chủ shop chọn hiện đầy đủ hay che `09xxxx099`.

## Vì sao
Danh sách đơn đang chỉ có tên. Số đầy đủ ở dòng đơn có thể lộ cho khách đứng ở quầy nhìn màn hình, nên mặc định che, chủ shop muốn thì mở.

## Ràng buộc (chủ shop chốt 2/12)
- Chỉ dòng đơn. Chi tiết đơn và trang khách hàng không đổi (vẫn hiện số đầy đủ). Không phải để giấu số với nhân viên.
- Mặc định che, kiểu che app đang dùng: `0901234099` → `09xxxx099`.
- Chỉ chủ shop (`MERCHANT`) đổi; công tắc có trong app (gói Basic không có web).
- Không migration (`Merchant.settings.orders`). Chỉ thêm khoá; app cài sẵn không đổi.

## Không làm
Web (dòng đơn web không hiện số); che số ở màn khác; giấu số theo vai trò; nút gọi trên dòng đơn.
