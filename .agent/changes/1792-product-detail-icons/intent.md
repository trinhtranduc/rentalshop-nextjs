# Icon cho nút Sửa / Xóa ở chi tiết sản phẩm

Issue: #1792 · Author: Claude (owner chốt 16/12) · Status: in-progress · Created: 2026-12-16

## Problem

Hai nút nổi trên ảnh chi tiết sản phẩm (iOS, Android) chỉ có chữ "Xóa" và "Sửa"; nút quay lại chỉ có icon.

## Proposed outcome

Sửa có icon bút chì, Xóa có icon thùng rác đỏ, giữ chữ, giữ chỗ và cỡ nút. Mockup: tab "Nút Sửa / Xóa ở chi tiết sản phẩm: thêm icon" trong https://claude.ai/artifact/9b56KwErJWiGpiyFEfyEY4.

## Affected users and systems

Chủ shop, quản lý chi nhánh, nhân viên kho (nút hiện theo `ProductAccess`, không đổi). iOS, Android. Không đổi API.

## Constraints

iOS là chuẩn. Chuỗi giữ nguyên. Không đổi quyền hay luồng xóa.

## Open questions

Không còn.

## Decision log

- 2026-12-16 — Icon + chữ (đề xuất của Claude), làm cho sản phẩm thường; "làm đi". (owner)
