package com.anyrent.pos.domain.orders

import com.anyrent.pos.domain.DayText
import com.anyrent.pos.domain.ShopTime
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

/**
 * #1744 "Nhận đồ, trả sau" (iOS `ItemsReceivedLogic`): the items of a rental came back, the money is settled later. The
 * order stays PICKUPED with `itemsReceivedAt` set; "Trả tiền" is the normal return (PICKUPED → RETURNED).
 */
data class ItemsReceivedInfo(
    /** ISO instant of the receive; null = not received, or an API from before #1744 */
    val at: String? = null,
    val byName: String? = null,
    /** "Đã nhận đủ đồ" ticked; false = something is missing (`returnNotes` says what) */
    val complete: Boolean? = null,
)

/** #1744 (owner 09/12): the money step of a received order: the shop gives back = "Hoàn tiền", the customer pays more = "Thu tiền" */
enum class SettleKind { REFUND, COLLECT }

/** The settle button: its kind and the amount it names; [amount] null = nothing moves ("Hoàn tiền" alone) */
data class SettleButton(val kind: SettleKind, val amount: Double? = null)

object ItemsReceivedLogic {
    /**
     * #1744 (owner 09/12, mockup "refundword"): what the settle button of a received order says. [refund] > 0 "Hoàn tiền N",
     * [collect] > 0 "Thu tiền N", nothing to move "Hoàn tiền".
     */
    fun settleButton(refund: Double, collect: Double): SettleButton = when {
        refund > 0 -> SettleButton(SettleKind.REFUND, refund)
        collect > 0 -> SettleButton(SettleKind.COLLECT, collect)
        else -> SettleButton(SettleKind.REFUND)
    }

    /**
     * The three fields of an order JSON (orders list, detail, PUT answer). Read by hand: org.json reads a JSON null as the
     * text "null" (`optString`) or false (`optBoolean`); a missing key or a null is "not received".
     */
    fun fromJson(o: JSONObject): ItemsReceivedInfo = ItemsReceivedInfo(
        at = text(o, "itemsReceivedAt"),
        byName = text(o, "itemsReceivedByName"),
        complete = bool(o, "itemsComplete"),
    )

    internal fun text(o: JSONObject, key: String): String? {
        if (!o.has(key) || o.isNull(key)) return null
        return (o.opt(key) as? String)?.trim()?.takeIf { it.isNotEmpty() && !it.equals("null", ignoreCase = true) }
    }

    internal fun bool(o: JSONObject, key: String): Boolean? {
        if (!o.has(key) || o.isNull(key)) return null
        return o.opt(key) as? Boolean
    }

    internal fun instant(o: JSONObject, key: String): Instant? =
        text(o, key)?.let { runCatching { Instant.parse(it) }.getOrNull() }

    /** Items back, money still to settle: a picked-up rental with a receive time */
    fun isReceived(orderType: String, status: String, itemsReceivedAt: String?): Boolean =
        itemsReceivedAt != null && orderType.equals("RENT", ignoreCase = true) && isPickedUp(status)

    fun isPickedUp(status: String): Boolean =
        status.equals("PICKUPED", ignoreCase = true) || status.equals("PICKED_UP", ignoreCase = true)

    /** "Nhận đồ, trả sau" works when everything came back, or when the note says what is missing */
    fun canReceive(complete: Boolean, note: String): Boolean = complete || note.isNotBlank()

    /** "Đủ đồ · Bẩn vạt váy" / "Thiếu đồ · Thiếu khăn voan" / "Đủ đồ" ([completeLabel] / [missingLabel] from the screen) */
    fun state(complete: Boolean?, note: String?, completeLabel: String, missingLabel: String): String {
        val label = if (complete == false) missingLabel else completeLabel
        val text = note?.trim().orEmpty()
        return if (text.isEmpty()) label else "$label · $text"
    }

    /**
     * "Lan · 03/12/26 14:00" (a list row passes [withTime] false: "Lan · 03/12/26"), in the shop zone; the time alone
     * when the name is unknown; null before the items came back
     */
    fun byLine(name: String?, at: Instant?, withTime: Boolean = true, zone: ZoneId = ShopTime.zone): String? {
        at ?: return null
        val time = if (withTime) DayText.dmyTime(at, zone) else DayText.dmy(at, zone)
        val who = name?.trim().orEmpty()
        return if (who.isEmpty()) time else "$who · $time"
    }

    /**
     * `PUT /api/orders/{id}` of "Nhận đồ, trả sau": the order stays PICKUPED. The one "Phụ thu" (#1494) goes along only when
     * its total changed, as damageFee with lateFee 0 (iOS `surchargeUpdate`).
     */
    fun receiveBody(
        complete: Boolean,
        note: String,
        surcharge: Double,
        savedLateFee: Double,
        savedDamageFee: Double,
    ): JSONObject = JSONObject()
        .put("itemsReceived", true)
        .put("itemsComplete", complete)
        .put("returnNotes", note.trim())
        .apply {
            if (surcharge != savedLateFee + savedDamageFee) {
                put("lateFee", 0.0)
                put("damageFee", surcharge)
            }
        }

    /** The note typed in the return sheet, to save before RETURNED; null when empty or unchanged (iOS `noteChanged`) */
    fun noteToSave(typed: String, saved: String?): String? =
        typed.trim().takeIf { it.isNotEmpty() && it != saved?.trim().orEmpty() }
}
