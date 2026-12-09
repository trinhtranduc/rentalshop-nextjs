package com.anyrent.pos.domain.orders

import org.json.JSONArray
import org.json.JSONObject

/** #1740: one line of the "N món" box of an order row: the item, its quantity and its note (size, alterations) */
data class RowItem(val name: String, val quantity: Int, val note: String?)

/**
 * #1740 (owner, 07/12): the button that replaces the task tag on Việc cần làm and Lịch thuê.
 * [SETTLE] (#1744): "Trả tiền" of a rental whose items came back; the detail opens the same return sheet.
 */
enum class RowQuickAction {
    HAND_OVER, TAKE_RETURN, SETTLE;

    /** The detail action it starts */
    val primary: DetailPrimary get() = if (this == HAND_OVER) DetailPrimary.HAND_OVER else DetailPrimary.TAKE_RETURN
}

/** #1740: the "N món" chip and box of an order row (iOS `RowItemsLogic`); pure and unit tested */
object RowItemsLogic {
    /** The note on one line: trimmed, line breaks become " · "; null when empty */
    fun note(raw: String?): String? {
        val parts = raw.orEmpty().split("\r\n", "\n", "\r").map { it.trim() }.filter { it.isNotEmpty() }
        return if (parts.isEmpty()) null else parts.joinToString(" · ")
    }

    fun name(raw: String?): String = raw?.trim()?.takeIf { it.isNotEmpty() } ?: "—"

    /** The chip shows only when the order has an item */
    fun showsChip(count: Int): Boolean = count > 0

    /**
     * The items of a JSON array: `orderItems[]` of the orders list and the calendar (`productName`, else `product.name`),
     * `items[]` of outlet-operations (`name`). A null field is never read as the text "null" (org.json `optString`).
     * [skipNameless] drops a line without a name (Việc cần làm, as iOS `itemLines`).
     */
    fun fromJson(items: JSONArray?, skipNameless: Boolean = false): List<RowItem> =
        (0 until (items?.length() ?: 0)).mapNotNull { index ->
            val item = items?.optJSONObject(index) ?: return@mapNotNull null
            val rawName = text(item, "productName") ?: text(item, "name") ?: item.optJSONObject("product")?.let { text(it, "name") }
            if (skipNameless && rawName.isNullOrBlank()) return@mapNotNull null
            val quantity = if (item.isNull("quantity")) 1 else item.optInt("quantity", 1)
            RowItem(name(rawName), quantity.coerceAtLeast(1), note(text(item, "notes")))
        }

    private fun text(o: JSONObject, key: String): String? = if (!o.has(key) || o.isNull(key)) null else o.optString(key)
}
