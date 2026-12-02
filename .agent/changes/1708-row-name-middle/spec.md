# Spec #1708

| Row | Before | After |
|---|---|---|
| Order row naming the customer (Việc cần làm, Tất cả đơn, search, calendar, product orders, late list, ranking) | `Nguyễn Thị Thanh Hư…  0987654321` | `Nguyễn Thị Th…h Hương  0987654321` |
| A name that fits | `Nguyễn Thị Mai  09xxxx567` | unchanged |
| Customer detail → its orders (line 1 = item names) | tail cut | unchanged (tail cut) |

- The phone (masked or full, #1706) and the status tag never shrink; only the name gives up room.
- iOS: `nameLabel.lineBreakMode = .byTruncatingMiddle` when the row names the customer; `.byTruncatingTail` for item names.
- Android: Compose BOM 2025.02.00 (UI 1.7) has no `TextOverflow.MiddleEllipsis`. A pure `MiddleEllipsis.shorten(text, fits)`
  keeps the most characters that fit, about half from the start and half from the end, joined by `…`; it never splits
  a letter from its accent marks (grapheme clusters, NFD input included) and trims spaces next to `…`.
  The row measures candidates with `rememberTextMeasurer` inside `BoxWithConstraints`.
