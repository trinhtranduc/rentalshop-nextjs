# Plan #1708

1. iOS `OrderRowCell`: middle truncation in `setName`, tail in `configure(customerOrder:)`. Test the line-break mode of both.
2. Android: `domain/orders/MiddleEllipsis.kt` + `MiddleEllipsisTest`; `NameAndPhone` uses it for customer names;
   `CustomerOrderListRow` keeps the tail ellipsis.
3. Verify: iOS `OrdersHomeTests`, picture of the rows before / after; Android unit tests + `assembleDebug`.
