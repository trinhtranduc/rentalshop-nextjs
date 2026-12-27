# Spec — Đầu trang Sản phẩm

Issue: #1827 · Status: accepted · Intent: ./intent.md

1. Đầu trang có tối đa hai điều khiển: **Thêm sản phẩm** (quyền như cũ) và nút **⋯** (menu).
2. Menu ⋯: **In tem** (mọi vai trò; kèm các sản phẩm đã chọn như hôm nay), **Nhập từ Excel** (`products.manage`), **Đồng bộ tìm bằng ảnh** (`products.manage`, như cũ). Mục không đủ quyền thì không hiện; không còn mục nào thì không hiện nút ⋯.
3. Không còn nút Xuất Excel ở đầu trang. Thanh chọn giữ "Xuất Excel (N)" (`canExport`); xuất cả danh sách = "Chọn cả N sản phẩm" rồi Xuất Excel.
4. Menu đóng khi bấm ra ngoài, hoặc sau khi chọn một mục; mở bằng bàn phím được (nút có `aria-haspopup`, mục `role="menuitem"`).
5. Không chuỗi mới; không đổi API.
