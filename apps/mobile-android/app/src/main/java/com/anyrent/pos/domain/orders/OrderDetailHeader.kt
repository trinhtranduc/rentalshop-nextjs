package com.anyrent.pos.domain.orders

import com.anyrent.pos.data.UserRole
import com.anyrent.pos.data.model.OrderSummary
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * #643 calmer order detail header (mockup `.agent/changes/643-order-header/mockups/header-truoc-sau.png`, iOS reference):
 * title "Đơn thuê #n" / "Đơn bán #n", customer name + small phone + round call button, one light box with the status
 * pill, the note "N ngày · trả sau K ngày" and three steps with two-line labels ("Đặt / T2 14/09").
 *
 * Every day is a Vietnam civil day (timezone-dates), whatever the phone zone. Pure and unit tested; the screen maps
 * the enums to string resources.
 */
object OrderDetailHeader {
    /** Day logic runs in shop days */
    private val shopZone: ZoneId get() = com.anyrent.pos.domain.ShopTime.zone

    /** First line of a step label; [ITEMS_RECEIVED] (#1744) "Đã nhận đồ": the items are back, the money not settled */
    enum class StepTitle { BOOKED, HAND_OVER, HANDED_OVER, RETURN, RETURNED, ITEMS_RECEIVED }

    /**
     * One step under the bar: [title] / [day] ("T4 01/10", "—" without a date); [accent] colours the day.
     * [itemsReceived] (#1744): the return step of a rental whose items came back, drawn in orange.
     */
    data class Step(val title: StepTitle, val day: String, val done: Boolean, val accent: Boolean, val itemsReceived: Boolean = false)

    /** Right part of the note after "N ngày" */
    sealed interface Due {
        /** Picked up: "trả sau K ngày" */
        data class ReturnIn(val days: Int) : Due

        /** Picked up, return planned today: "trả hôm nay" */
        data object ReturnToday : Due

        /** Reserved: "giao sau K ngày" */
        data class HandOverIn(val days: Int) : Due

        /** Reserved, hand-over planned today: "giao hôm nay" */
        data object HandOverToday : Due

        /** Reserved past the planned hand-over: "quá ngày lấy K ngày" (the Overview's wording, never "trễ") */
        data class PastPickup(val days: Int) : Due

        /** Returned: "đã trả" */
        data object Returned : Due
    }

    /** The note right of the pill: "[rentalDays] ngày · [due]"; either part may be missing */
    data class Note(val rentalDays: Int?, val due: Due?) {
        val isEmpty: Boolean get() = rentalDays == null && due == null
    }

    fun isRent(orderType: String): Boolean = orderType.equals("RENT", ignoreCase = true)

    private fun normalized(status: String): String = status.uppercase().let { if (it == "PICKED_UP") "PICKUPED" else it }

    /** The customer name, or null for a walk-in order (the screen shows "Khách lẻ") */
    fun customerName(name: String?): String? = name?.trim()?.takeIf { it.isNotEmpty() }

    /** The number dialled by the call button (spaces removed), or null: no button */
    fun dialNumber(phone: String?): String? = phone?.filterNot { it.isWhitespace() }?.takeIf { it.isNotEmpty() }

    /** Shop civil day of an ISO instant */
    fun dayOf(value: String?, zone: ZoneId = shopZone): LocalDate? =
        value?.let { parse(it) }?.atZone(zone)?.toLocalDate()

    private fun parse(value: String): Instant? =
        runCatching { Instant.parse(value) }.getOrNull()
            ?: runCatching { java.time.OffsetDateTime.parse(value).toInstant() }.getOrNull()

    /** "01/10/26 14:30" (#888: the created day with its time) in the shop zone; "—" without a date */
    fun dayTimeLabel(value: String?, zone: ZoneId = shopZone): String =
        value?.let { parse(it) }?.let { com.anyrent.pos.domain.DayText.dmyTime(it, zone) } ?: "—"

    /** "01/10/26" (dd/mm/yy, #888) in the shop zone; "—" without a date. [weekdays] is kept for callers, unused */
    @Suppress("UNUSED_PARAMETER")
    fun dayLabel(value: String?, weekdays: List<String> = OrderRowDates.Texts().weekdays, zone: ZoneId = shopZone): String =
        value?.let { parse(it) }?.let { OrderRowDates.dmy(it, zone) } ?: "—"

    /** #891 (owner): "Người tạo" of the detail; null (no line) when the name is empty */
    fun creatorName(summary: OrderSummary): String? = summary.createdByName?.trim()?.takeIf { it.isNotEmpty() }

    /**
     * #1618: the order's branch on the detail, for an owner with 2+ active branches (a one-branch shop and the branch
     * roles only ever see one branch); null when the name is blank (iOS branchName)
     */
    fun branchName(name: String?, role: UserRole?, activeOutletCount: Int): String? =
        if (role != UserRole.MERCHANT || activeOutletCount < 2) null else name?.trim()?.takeIf { it.isNotEmpty() }

    /** #891 (owner): the header hides the "lấy sau N ngày" / "trả sau N ngày" countdowns; late and today notes stay */
    fun shownDue(due: Due?): Due? = due.takeUnless { it is Due.HandOverIn || it is Due.ReturnIn || it is Due.PastPickup }

    /** #893 (owner): the detail shows no overdue banner (late pickup or late return); Việc cần làm shows lateness */
    const val showsLateBanner = false

    /** Note of a rent ("7 ngày · trả sau 2 ngày"); a sale or a cancelled rent has none beyond the day count */
    fun note(summary: OrderSummary, now: Instant = Instant.now(), zone: ZoneId = shopZone): Note {
        if (!isRent(summary.orderType)) return Note(null, null)
        val days = OrderDetailLogic.rentalDays(summary.pickupPlanAt, summary.returnPlanAt, zone)
        val today = now.atZone(zone).toLocalDate()
        fun until(value: String?): Long? = dayOf(value, zone)?.let { ChronoUnit.DAYS.between(today, it) }
        val due = when (normalized(summary.status)) {
            "RESERVED" -> until(summary.pickupPlanAt)?.let {
                when {
                    it > 0 -> Due.HandOverIn(it.toInt())
                    it == 0L -> Due.HandOverToday
                    else -> Due.PastPickup((-it).toInt())
                }
            }
            // #1744: the items are back: "trả hôm nay" no longer applies
            "PICKUPED" -> if (summary.itemsReceived) null else until(summary.returnPlanAt)?.let {
                // A late return: the red banner says it; the note keeps only "N ngày"
                when {
                    it > 0 -> Due.ReturnIn(it.toInt())
                    it == 0L -> Due.ReturnToday
                    else -> null
                }
            }
            "RETURNED" -> Due.Returned
            else -> null
        }
        return Note(days, due)
    }

    /**
     * The three steps of a rent: "Đặt" (created day), "Giao"/"Đã giao" (actual or planned hand-over), "Trả"/"Đã trả"
     * (actual or planned return). No time. Empty for a sale or a cancelled order.
     * #1744: the items are back (still PICKUPED): the third step is "Đã nhận đồ", done, with the receive day and time.
     */
    fun steps(
        summary: OrderSummary,
        weekdays: List<String> = OrderRowDates.Texts().weekdays,
        zone: ZoneId = shopZone,
    ): List<Step> {
        val status = normalized(summary.status)
        if (!isRent(summary.orderType) || status == "CANCELLED") return emptyList()
        val reached = when (status) {
            "RESERVED" -> 1
            "PICKUPED" -> 2
            "RETURNED" -> 3
            else -> 0
        }
        val days = OrderDetailLogic.progressDays(summary)
        val handedOver = reached >= 2
        val returned = reached >= 3
        return listOf(
            // #888: the booked (created) step carries its time; pickup and return stay date-only
            Step(StepTitle.BOOKED, dayTimeLabel(days.booked, zone), done = reached >= 1, accent = false),
            Step(
                if (handedOver) StepTitle.HANDED_OVER else StepTitle.HAND_OVER,
                if (handedOver) dayTimeLabel(days.handOver, zone) else dayLabel(days.handOver, weekdays, zone),
                done = handedOver,
                accent = handedOver,
            ),
            if (summary.itemsReceived) {
                Step(StepTitle.ITEMS_RECEIVED, dayTimeLabel(summary.itemsReceivedAt, zone), done = true, accent = true, itemsReceived = true)
            } else {
                Step(
                    if (returned) StepTitle.RETURNED else StepTitle.RETURN,
                    dayLabel(days.returned, weekdays, zone),
                    done = returned,
                    accent = returned,
                )
            },
        )
    }

    /** Right of the pill on a sale: the sale day "T4 01/10" */
    fun saleDay(summary: OrderSummary, weekdays: List<String> = OrderRowDates.Texts().weekdays, zone: ZoneId = shopZone): String =
        dayTimeLabel(summary.createdAt, zone)
}
