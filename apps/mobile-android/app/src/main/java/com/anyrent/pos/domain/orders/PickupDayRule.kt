package com.anyrent.pos.domain.orders

import com.anyrent.pos.domain.ShopTime
import java.time.Instant
import java.time.LocalDate

/**
 * #1685 (API #1684): a new rental cannot be picked up on a day before today. The days are Vietnam civil days
 * ([ShopTime], never the phone's zone), so today stays allowed after any hour and 00:30 Vietnam is still today.
 * #1767 (iOS `PickupDayRule.canPick`): an edited rental cannot MOVE its pickup to a day before today either (the API
 * refuses it); the pickup day the order already has stays pickable ([keptPickupDay]). A sale has no pickup day.
 */
object PickupDayRule {
    /**
     * First day a calendar may offer for the pickup: today, for a new or an edited rental; null (no minimum) when the shop
     * allows past days (#1698, [PastDatesSetting]; false while unknown, so a failed read keeps the rule)
     */
    fun minPickupDay(allowPast: Boolean = false, today: LocalDate = ShopTime.today()): LocalDate? =
        if (allowPast) null else today

    /** #1767: the pickup day of the order being edited, offered even before [minPickupDay]; null for a new order */
    fun keptPickupDay(editing: Boolean, original: LocalDate?): LocalDate? = if (editing) original else null

    /** True when [pickup] is a day before [today] */
    fun isPast(pickup: LocalDate, today: LocalDate = ShopTime.today()): Boolean = pickup.isBefore(today)

    /** The same rule for an instant (e.g. `pickupPlanAt`), read as a Vietnam day */
    fun isPast(pickupAt: Instant, now: Instant = Instant.now()): Boolean =
        isPast(ShopTime.today(pickupAt), ShopTime.today(now))

    /**
     * A cart that must ask for its days again: a new rental whose chosen pickup day is before today (a draft kept
     * overnight, a booking request of a day that passed). A sale, an edit, or a cart without chosen days is fine.
     */
    fun mustAskDaysAgain(
        isSale: Boolean, editing: Boolean, datesChosen: Boolean, pickup: LocalDate,
        today: LocalDate = ShopTime.today(), allowPast: Boolean = false,
    ): Boolean = !isSale && !editing && !allowPast && datesChosen && isPast(pickup, today)
}
