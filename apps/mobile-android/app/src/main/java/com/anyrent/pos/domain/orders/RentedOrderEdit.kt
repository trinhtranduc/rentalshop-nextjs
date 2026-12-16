package com.anyrent.pos.domain.orders

import java.time.LocalDate

/**
 * #1762 — Sửa đơn of a rented order (RENT, `PICKUPED`): the same cart as for a booked order, with the pickup day,
 * the deposit and the order type locked. Days are Vietnam civil days ([com.anyrent.pos.domain.ShopTime]), never the
 * phone's zone. iOS `RentedOrderEdit`.
 */
object RentedOrderEdit {
    /** A rental that is out (Đang thuê); Android also reads `PICKED_UP` */
    fun isRented(orderType: String, status: String): Boolean =
        orderType.equals("RENT", ignoreCase = true) && status.uppercase().let { it == "PICKUPED" || it == "PICKED_UP" }

    /** First return day a calendar may offer: `max(today, pickup day)` (spec 6) */
    fun floorDay(today: LocalDate, pickup: LocalDate): LocalDate = if (today.isAfter(pickup)) today else pickup

    /** A newly picked return day must be [floorDay] or later; the stored one is kept even when it is past */
    fun canPickReturn(day: LocalDate, today: LocalDate, pickup: LocalDate): Boolean = !day.isBefore(floorDay(today, pickup))

    /**
     * Q4: an item added while out is checked from `max(today, pickup)` to the return day; a late order (return day already
     * past) is checked for that first day only (iOS `availabilityWindow`: the end of today at least)
     */
    fun availabilityWindow(today: LocalDate, pickup: LocalDate, returnDay: LocalDate): Pair<LocalDate, LocalDate> {
        val from = floorDay(today, pickup)
        return from to (if (returnDay.isBefore(from)) from else returnDay)
    }

    /** Q3: the customer row is grey when the order used loyalty points */
    fun customerLocked(rented: Boolean, loyaltyPointsRedeemed: Int): Boolean = rented && loyaltyPointsRedeemed > 0

    /** Nhận trả shows "Sửa đơn ›" to whoever may edit this rented order */
    fun showsReturnEditLink(canEdit: Boolean, orderType: String, status: String): Boolean = canEdit && isRented(orderType, status)
}
