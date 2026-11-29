# Intent #1698

## Muốn gì
Chủ shop nhập lại các đơn thuê đã xảy ra (mục tiêu: nhập hàng / nhập sổ cũ). Từ #1684 web và app mới chặn ngày quá khứ, nên cần một công tắc để chủ shop mở lại khi cần.

## Vì sao
Quy tắc chặn đúng cho vận hành hằng ngày nhưng cản việc nhập dữ liệu cũ. Làm công tắc theo shop, mặc định tắt, thay vì bỏ quy tắc.

## Ràng buộc
- Chỉ chủ shop (`MERCHANT`) đổi; mọi vai trò đọc được kết quả.
- Mặc định tắt: shop chưa đụng tới vẫn chặn như #1684.
- Không migration (`Merchant.settings` JSON). Chỉ thêm, không đổi field app cũ đọc. App cài sẵn không đổi.
- API + web + iOS + Android; chủ shop gói Basic chỉ có điện thoại nên công tắc sửa được trong app.
- Sắp lại Cài đặt web theo mockup đã chốt (tab "Đơn hàng", "Nhận đặt online" sang "Trang công khai & đặt online").
- Không hiện lịch minh hoạ trong màn cài đặt.

## Không làm
Đổi đơn bán, sửa đơn, đơn đặt online, lịch tồn kho công khai; chặn ngày quá khứ theo vai trò khác nhau; ngày xa tương lai.
