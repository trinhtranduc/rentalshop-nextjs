# Spec — #1776

1. `showsReceivedTag(row)` is true only for a rental row built from a PICKUPED order with `itemsReceivedAt` (the row's note is `received`); false for a rental still out, RESERVED, RETURNED, SALE, CANCELLED, and for an older API row without the field.
2. Wide screens: the status cell holds `StatusTag` and, when (1), `ReceivedTag` on the same line (no wrap), then the branch line below as today.
3. Phones (card): `ReceivedTag` sits under `StatusTag` at the top right of the card, so the customer name keeps its width (two labels side by side squeezed the name to two lines at 390 px).
4. `ReceivedTag` text is `t('status.ITEMS_RECEIVED')` ("Đã nhận đồ"), same shape as `StatusTag`, orange (`ar-unprepared` colours, like "Thiếu đồ").
5. Note column, total, pay text, filters and revenue: unchanged.
