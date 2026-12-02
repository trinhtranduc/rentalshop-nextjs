package com.anyrent.pos.domain.orders

import com.anyrent.pos.domain.customers.CustomerRules
import org.json.JSONObject

/**
 * #1706 "Hiện đủ số điện thoại ở danh sách đơn": a shop-level switch, OFF by default = order rows show the masked phone
 * (`09xxxx099`, [CustomerRules.maskPhone], same as iOS `maskedPhoneNumber`). Read with the same
 * `GET /api/settings/orders` as [PastDatesSetting]; `PUT` with `{ "showFullPhone": Boolean }` alone is the shop owner only.
 * Only the order rows change: the order detail and the customer screens keep the full number. Pure and unit tested.
 */
object RowPhoneSetting {
    const val FIELD = "showFullPhone"

    /** Only an explicit JSON `true` turns it on (missing `data`, missing key, `null`, non-boolean = OFF) */
    fun fromResponse(json: JSONObject?): Boolean {
        val data = json?.optJSONObject("data") ?: return false
        return data.opt(FIELD) == true
    }

    fun body(showFull: Boolean): JSONObject = JSONObject().put(FIELD, showFull)

    /**
     * The phone shown after the customer name on an order row: null when there is none (blank), the trimmed number
     * when the shop shows it in full, else the masked one (a value of 5 characters or fewer stays as it is).
     */
    fun rowPhone(phone: String?, showFull: Boolean): String? {
        val trimmed = phone?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        return if (showFull) trimmed else CustomerRules.maskPhone(trimmed)
    }
}

/** The answer of `GET` / `PUT /api/settings/orders`: both shop switches, OFF when unknown */
data class ShopOrderSettings(
    val allowPastDates: Boolean = false,
    val showFullPhone: Boolean = false,
) {
    companion object {
        fun fromResponse(json: JSONObject?): ShopOrderSettings = ShopOrderSettings(
            allowPastDates = PastDatesSetting.fromResponse(json),
            showFullPhone = RowPhoneSetting.fromResponse(json),
        )
    }
}
