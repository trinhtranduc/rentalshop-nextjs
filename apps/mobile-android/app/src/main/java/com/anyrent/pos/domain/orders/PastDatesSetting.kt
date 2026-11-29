package com.anyrent.pos.domain.orders

import org.json.JSONObject

/**
 * #1698 "Cho chọn ngày quá khứ": a shop-level switch, OFF by default (= the rule of #1685). `GET /api/settings/orders`
 * answers `data: { allowPastDates }` for every role; `PUT` with `{ "allowPastDates": Boolean }` is the shop owner only
 * (others get 403). Pure and unit tested.
 */
object PastDatesSetting {
    const val FIELD = "allowPastDates"
    const val PATH = "/api/settings/orders"

    /** Only the shop owner changes it; the other roles see the switch dimmed */
    fun canEdit(role: String?): Boolean = role.equals("MERCHANT", ignoreCase = true)

    /**
     * The setting from the GET / PUT answer. Only an explicit JSON `true` turns it on: a missing `data`, a missing key,
     * `null` (org.json gives `JSONObject.NULL`, never a Kotlin null) or any non-boolean reads as OFF.
     */
    fun fromResponse(json: JSONObject?): Boolean {
        val data = json?.optJSONObject("data") ?: return false
        return data.opt(FIELD) == true
    }

    fun body(allow: Boolean): JSONObject = JSONObject().put(FIELD, allow)
}
