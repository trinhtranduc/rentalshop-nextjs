# Spec — Save a product while more units are on rent than its quantity

Issue: #1788 · Status: in-progress · Intent: ./intent.md

## Behavior

1. API `PUT /api/products/{id}`: an `outletStock` entry is refused with 400 `STOCK_BELOW_RENTED` only when its stock is
   below that outlet's `renting` **and** below the stock saved for that outlet. Same stock (or higher) is accepted.
   Example: saved stock 1, renting 2: stock 1 → 200 (rename saved); stock 0 → 400.
2. Same rule in `planOutletStockUpserts` (`PUT /api/merchants/{id}/products/{productId}`).
3. A write stores `available = max(0, stock - renting)`.
4. An outlet with no saved row has stock 0 and renting 0: unchanged behavior.
5. iOS and Android form (one quantity): `quantityBelowRented` only when quantity < rented and quantity < the quantity
   when the form opened. A new product has nothing on rent: unchanged.
6. iOS and Android branch box: a row is below rented only when its quantity < renting and < its quantity when the form
   opened.
7. Message (vi): "Đang có %d món khách đang thuê. Không giảm Số lượng xuống dưới số này được."
   (en): "%d units are out with customers. The quantity cannot go below that." Other languages keep their text (it is
   right when the quantity is lowered).

## Out of scope

- Showing which orders hold the units; fixing the shop's data (the shop marks the returned order as returned).
- Bulk import and other stock writes.
