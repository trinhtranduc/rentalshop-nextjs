# Saving a product whose units on rent exceed its quantity

Issue: #1788 · Author: Claude (owner: Trinh Tran) · Status: in-progress · Created: 2026-12-15

## Problem

A shop on production (15/12) could not save a fur coat: quantity 1, "Đang cho thuê 2 · còn trống 0" (two rentals
handed over on one coat, one of them never marked returned). "Lưu thay đổi" showed "Số lượng không được thấp hơn 2
đang cho thuê." although the quantity was not touched. Every save of that product was blocked, a rename included.
The owner: "vô lý nhỉ tại sao không cho sửa", "lỗi trong tin nhắn nó ko đúng", "ví dụ sửa tên thì vẫn được chứ?".

The #359 / #1339 rule compares the quantity sent with the units on rent and never asks whether the quantity changed.
The same check is in the iOS form, the Android form and the API (the web shows the API's answer).

## Proposed outcome

- Quantity kept (or raised): the save goes through, whatever is on rent (name, prices, deposit, photos).
- Quantity lowered below the units on rent: still refused (app message, API `STOCK_BELOW_RENTED`).
- The app message says how many items are out with customers.
- A save never stores a negative `available`.

## Affected users and systems

MERCHANT, OUTLET_ADMIN, OUTLET_INVENTORY. API (`PUT /api/products/{id}`, `PUT /api/merchants/{id}/products/{productId}`),
iOS, Android; web through the API.

## Constraints

- Installed apps keep their own check until they update; the API change only relaxes a refusal (no field changes).
- No migration, no env var.
- Keep it simple: no new screen, no list of orders in the message.

## Open questions

None. Owner agreed 15/12.
