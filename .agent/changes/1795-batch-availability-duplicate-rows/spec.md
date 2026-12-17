# Spec

Status: in-progress

1. Trong `POST /api/products/batch-availability`, mỗi đơn vào danh sách conflict của một sản phẩm đúng một lần, dù có n dòng cùng sản phẩm đó.
2. `conflictingQuantity` = tổng số lượng các dòng của sản phẩm (RENT: số cái bị giữ ở ngày đông nhất). Đơn 3 dòng (1 + 1 + 1) giữ 3, không phải 9.
3. `conflicts[]` có một phần tử cho mỗi dòng hàng (đơn 2 dòng = 2 phần tử, mỗi phần tử số lượng của dòng đó).
4. Đơn một dòng: kết quả không đổi. Tên field và kiểu không đổi.
5. `GET /api/products/[id]/availability` và `batch-availability` trả cùng số còn cho cùng một lịch.

Ngoài phạm vi: `ScheduleConflict.swift` (iOS) và Android đọc `conflicts` như cũ.
