package com.anyrent.pos.domain.calendar

import com.anyrent.pos.data.model.optionalAmount
import com.anyrent.pos.domain.ShopTime
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit

/** Hand-overs (RESERVED by pickup plan) and returns (PICKUPED by return plan) of one day (#374) */
data class CalendarDayCount(val pickups: Int, val returns: Int)

/** `data` of `GET /api/calendar/orders/count?month&year&timeZone` */
data class CalendarMonthCounts(val byDate: Map<String, CalendarDayCount>, val lateReturns: Int)

/** One order of `GET /api/calendar/orders/by-date` */
data class CalendarDayOrder(
    val id: Int,
    val orderNumber: String,
    val customerName: String?,
    val status: String?,
    val orderType: String?,
    val totalAmount: Double,
    val itemsSummary: String,
    /** Balances and the stored late fee (#389); null on an older API */
    val amountDue: Double? = null,
    val refundDue: Double? = null,
    val lateFee: Double? = null,
    /** #496 the row's date lines; null when missing */
    val createdAt: Instant? = null,
    val pickupPlanAt: Instant? = null,
    val returnPlanAt: Instant? = null,
    /** #893: "Sẵn sàng giao" on a hand-over row; null on an older API (treated as not prepared) */
    val isReadyToDeliver: Boolean? = null,
    /** #938: days past the return day, sent by outlet-operations `overdueReturns` (by-date leaves it out) */
    val lateDays: Int? = null,
    /** #1740: the items with their note, for the "N món" box (by-date `orderItems`, outlet-operations `items`) */
    val items: List<com.anyrent.pos.domain.orders.RowItem> = emptyList(),
    /** #1740: the real hand-over time ("✓ Đã giao", "↗ 07/12/26 09:15"); by-date sends it */
    val pickedUpAt: Instant? = null,
    /** #1752: the items came back (#1744 "Nhận đồ, trả sau"); by-date sends it, null when not received or on an older API */
    val itemsReceivedAt: Instant? = null,
)

/** Note under a day row's total (board Lich, #390) */
sealed interface CalendarNote {
    /** "Trễ N ngày", plus " · phí X" when a fee is stored */
    data class Late(val days: Int, val fee: Double?) : CalendarNote
    data class Refund(val amount: Double) : CalendarNote
    data class Due(val amount: Double) : CalendarNote
    data object None : CalendarNote
}

data class CalendarDayMarks(val handOver: Boolean = false, val returning: Boolean = false, val lateReturn: Boolean = false) {
    companion object {
        val NONE = CalendarDayMarks()
    }
}

data class CalendarCell(val key: String, val day: Int, val inMonth: Boolean, val isToday: Boolean)

enum class CalendarRowKind { HAND_OVER, TAKE_BACK }

data class CalendarDayRow(val kind: CalendarRowKind, val order: CalendarDayOrder, val lateDays: Int)

/** #1740 (owner, 07/12): the right side of a day row: the Giao đồ / Nhận trả button, "✓ Đã giao" / "✓ Đã trả", or the old tag */
sealed interface CalendarRowState {
    data class Action(val action: com.anyrent.pos.domain.orders.RowQuickAction) : CalendarRowState
    data object HandedOver : CalendarRowState
    data object Returned : CalendarRowState
    data object Tag : CalendarRowState
}

/** #1740: the chips under the day header: Tất cả · Giao · Trả · Chưa soạn đồ */
enum class CalendarDayFilter { ALL, HAND_OVER, TAKE_BACK, NOT_PREPARED }

/** Pure logic of the redesigned calendar; days are `yyyy-MM-dd` keys in the shop zone (#602) */
object CalendarLogic {
    /** Month marks; `timeZone` is the shop zone, whatever the phone zone (#602, iOS `calendarMonthParameters`) */
    /** #828: [outletId] is a merchant's chosen branch (outlet users are scoped by the API) */
    fun monthCountPath(month: YearMonth, outletId: Int? = null): String =
        "/api/calendar/orders/count?month=${month.monthValue}&year=${month.year}&timeZone=${ShopTime.timeZoneParam()}" +
            (outletId?.let { "&outletId=$it" } ?: "")

    /** Orders of one shop day; the caller adds `&status=RESERVED` or `&kind=return` */
    fun dayPath(key: String, outletId: Int? = null): String =
        "/api/calendar/orders/by-date?date=$key&timeZone=${ShopTime.timeZoneParam()}&limit=200" +
            (outletId?.let { "&outletId=$it" } ?: "")

    /** Month grid, weeks starting on Monday, whole weeks only */
    fun monthGrid(month: YearMonth, todayKey: String): List<CalendarCell> {
        val first = month.atDay(1)
        val leading = (first.dayOfWeek.value - DayOfWeek.MONDAY.value + 7) % 7
        val total = ((leading + month.lengthOfMonth() + 6) / 7) * 7
        return (0 until total).map { index ->
            val date = first.plusDays((index - leading).toLong())
            val key = date.toString()
            CalendarCell(key, date.dayOfMonth, YearMonth.from(date) == month, key == todayKey)
        }
    }

    /** Dot for hand-overs; ring for returns due today or later; red square for returns due before today
     * (still out, so late) */
    fun marks(key: String, counts: CalendarMonthCounts?, todayKey: String): CalendarDayMarks {
        val day = counts?.byDate?.get(key) ?: return CalendarDayMarks.NONE
        val isPast = key < todayKey
        return CalendarDayMarks(
            handOver = day.pickups > 0,
            returning = day.returns > 0 && !isPast,
            lateReturn = day.returns > 0 && isPast,
        )
    }

    fun lateDays(dayKey: String, todayKey: String): Int =
        ChronoUnit.DAYS.between(LocalDate.parse(dayKey), LocalDate.parse(todayKey)).toInt().coerceAtLeast(0)

    /**
     * Hand-overs first, then returns, in the API order. #938: on today, then the late returns ([lateReturns], rentals still
     * out past their return day) not listed yet, each with its own days late, as the web calendar; other days ignore them.
     */
    fun rows(
        dayKey: String,
        todayKey: String,
        pickups: List<CalendarDayOrder>,
        returns: List<CalendarDayOrder>,
        lateReturns: List<CalendarDayOrder> = emptyList(),
        zone: java.time.ZoneId = ShopTime.zone,
    ): List<CalendarDayRow> {
        val late = lateDays(dayKey, todayKey)
        // #1752: a rental whose items came back (#1744) is never late
        val rows = pickups.map { CalendarDayRow(CalendarRowKind.HAND_OVER, it, late) } +
            returns.map { CalendarDayRow(CalendarRowKind.TAKE_BACK, it, if (isItemsReceived(it)) 0 else late) }
        if (dayKey != todayKey) return rows
        val seen = rows.map { it.order.id }.toMutableSet()
        return rows + lateReturns.filter { seen.add(it.id) }.map { order ->
            val days = if (isItemsReceived(order)) 0 else order.lateDays
                ?: order.returnPlanAt?.let { lateDays(it.atZone(zone).toLocalDate().toString(), todayKey) }
                ?: 0
            CalendarDayRow(CalendarRowKind.TAKE_BACK, order, days)
        }
    }

    /** #938: `data.overdueReturns.orders` of `GET /api/analytics/outlet-operations` (web calendar `useLateReturns`) */
    fun lateReturnsFromJson(data: JSONObject): List<CalendarDayOrder> =
        dayOrdersFromJson(data.optJSONObject("overdueReturns") ?: JSONObject())

    /**
     * #1752: items back, money still to settle (#1744): a PICKUPED rental with `itemsReceivedAt` (iOS
     * `CalendarV2Logic.isItemsReceived`, same rule as the order list's late days)
     */
    fun isItemsReceived(order: CalendarDayOrder): Boolean =
        order.status.equals("PICKUPED", ignoreCase = true) && order.itemsReceivedAt != null

    /** #1752: the settle button of a received row says "Thu tiền" while the customer still pays, else "Hoàn tiền" */
    fun settleCollects(row: CalendarDayRow): Boolean = (row.order.amountDue ?: 0.0) > 0.0

    /** Owner rule (#893): only a late order gets a note ("Trễ N ngày", plus the stored fee unless money is hidden); never "còn thu" or a refund note */
    fun note(row: CalendarDayRow, hidesMoney: Boolean = false): CalendarNote {
        if (row.lateDays <= 0) return CalendarNote.None
        val fee = row.order.lateFee?.takeIf { it > 0 && !hidesMoney }
        return CalendarNote.Late(row.lateDays, fee)
    }

    /** Day selected when a month opens: today in its own month, else the first day */
    fun defaultSelection(month: YearMonth, todayKey: String): String =
        if (YearMonth.from(LocalDate.parse(todayKey)) == month) todayKey else month.atDay(1).toString()

    fun countsFromJson(data: JSONObject): CalendarMonthCounts {
        val raw = data.optJSONObject("byDate")
        val byDate = buildMap {
            raw?.keys()?.forEach { key ->
                val day = raw.optJSONObject(key) ?: return@forEach
                put(key, CalendarDayCount(day.optInt("pickups", 0), day.optInt("returns", 0)))
            }
        }
        return CalendarMonthCounts(byDate, data.optInt("lateReturns", 0))
    }

    /** #893 (owner, calendar lean row): kinds of the chips on line 2 */
    enum class RowChipKind { PICKUP, RETURN, READY, NOT_PREPARED, RECEIVED }

    /** #1740: [tappable] READY / NOT_PREPARED chip switches "Sẵn sàng giao" (orders.update, an open hand-over) */
    data class RowChip(val kind: RowChipKind, val date: String? = null, val tappable: Boolean = false)

    /**
     * #893: the day task's date chip; a hand-over adds "Sẵn sàng giao" (ready) or "Chưa soạn đồ" (iOS calendarChips).
     * #1740: a hand-over already done shows the real time and no ready chip; the ready chip of a RESERVED rental is
     * tappable with [canToggleReady]; a cancelled order shows no ready chip.
     */
    fun rowChips(
        row: CalendarDayRow,
        canToggleReady: Boolean = false,
        zone: java.time.ZoneId = com.anyrent.pos.domain.ShopTime.zone,
    ): List<RowChip> = buildList {
        val handOver = row.kind == CalendarRowKind.HAND_OVER
        val state = rowState(row)
        val real = if (handOver && state == CalendarRowState.HandedOver) row.order.pickedUpAt else null
        val date = real ?: if (handOver) row.order.pickupPlanAt else row.order.returnPlanAt
        date?.let {
            val text = if (real != null) com.anyrent.pos.domain.DayText.dmyTime(it, zone) else com.anyrent.pos.domain.DayText.dmy(it, zone)
            add(RowChip(if (handOver) RowChipKind.PICKUP else RowChipKind.RETURN, text))
        }
        // #1752: a Trả row whose items came back (#1744): "Đã nhận đồ" after its date, never "Trễ N ngày"
        if (!handOver && isItemsReceived(row.order)) add(RowChip(RowChipKind.RECEIVED))
        val openHandOver = state == CalendarRowState.Action(com.anyrent.pos.domain.orders.RowQuickAction.HAND_OVER)
        if (handOver && (openHandOver || state == CalendarRowState.Tag && !isClosed(row))) {
            val tappable = canToggleReady && openHandOver
            add(RowChip(if (row.order.isReadyToDeliver == true) RowChipKind.READY else RowChipKind.NOT_PREPARED, tappable = tappable))
        }
    }

    /**
     * #1740: a sale or a cancelled order keeps the tag; a RENT row shows the button while its task is open, then
     * "✓ Đã giao" / "✓ Đã trả" (an older API without `status` keeps the tag)
     */
    fun rowState(row: CalendarDayRow): CalendarRowState {
        if (row.order.orderType.equals("SALE", ignoreCase = true)) return CalendarRowState.Tag
        val status = row.order.status?.uppercase()
        return when (row.kind) {
            CalendarRowKind.HAND_OVER -> when (status) {
                "RESERVED" -> CalendarRowState.Action(com.anyrent.pos.domain.orders.RowQuickAction.HAND_OVER)
                "PICKUPED", "RETURNED", "COMPLETED" -> CalendarRowState.HandedOver
                else -> CalendarRowState.Tag
            }
            CalendarRowKind.TAKE_BACK -> when (status) {
                "PICKUPED" -> CalendarRowState.Action(
                    // #1752: items back (#1744): the settle button, as Việc cần làm
                    if (isItemsReceived(row.order)) com.anyrent.pos.domain.orders.RowQuickAction.SETTLE
                    else com.anyrent.pos.domain.orders.RowQuickAction.TAKE_RETURN,
                )
                "RETURNED", "COMPLETED" -> CalendarRowState.Returned
                else -> CalendarRowState.Tag
            }
        }
    }

    /** Cancelled (or finished) orders: no ready chip, not "Chưa soạn đồ" */
    fun isClosed(row: CalendarDayRow): Boolean =
        row.order.status?.uppercase() in setOf("CANCELLED", "RETURNED", "COMPLETED", "PICKUPED")

    /** "Chưa soạn đồ": a hand-over still to do whose items are not prepared */
    fun isNotPrepared(row: CalendarDayRow): Boolean =
        row.kind == CalendarRowKind.HAND_OVER && !isClosed(row) && row.order.isReadyToDeliver != true

    fun matches(row: CalendarDayRow, filter: CalendarDayFilter): Boolean = when (filter) {
        CalendarDayFilter.ALL -> true
        CalendarDayFilter.HAND_OVER -> row.kind == CalendarRowKind.HAND_OVER
        CalendarDayFilter.TAKE_BACK -> row.kind == CalendarRowKind.TAKE_BACK
        CalendarDayFilter.NOT_PREPARED -> isNotPrepared(row)
    }

    fun filter(rows: List<CalendarDayRow>, filter: CalendarDayFilter): List<CalendarDayRow> = rows.filter { matches(it, filter) }

    /** The number on each chip */
    fun filterCounts(rows: List<CalendarDayRow>): Map<CalendarDayFilter, Int> =
        CalendarDayFilter.entries.associateWith { f -> rows.count { matches(it, f) } }

    /** #1740: the Monday-first week holding [key] (7 `yyyy-MM-dd` keys) */
    fun weekKeys(key: String): List<String> {
        val date = runCatching { LocalDate.parse(key) }.getOrNull() ?: return emptyList()
        val monday = date.minusDays((date.dayOfWeek.value - DayOfWeek.MONDAY.value).toLong())
        return (0L until 7L).map { monday.plusDays(it).toString() }
    }

    /** #1740: the collapsed calendar: one week, every day tappable (days of the next month too) */
    fun weekGrid(selectedKey: String, todayKey: String): List<CalendarCell> =
        weekKeys(selectedKey).map { key -> CalendarCell(key, LocalDate.parse(key).dayOfMonth, inMonth = true, isToday = key == todayKey) }

    /** #1740: "T2 07 – CN 13/12/2026"; "T2 30/11 – CN 06/12/2026" over two months; the year twice over two years */
    fun weekTitle(selectedKey: String, weekdays: List<String>): String {
        val keys = weekKeys(selectedKey)
        if (keys.size != 7 || weekdays.size != 7) return selectedKey
        val first = LocalDate.parse(keys.first())
        val last = LocalDate.parse(keys.last())
        val start = when {
            first.year != last.year -> "%s %02d/%02d/%04d".format(weekdays[0], first.dayOfMonth, first.monthValue, first.year)
            first.monthValue != last.monthValue -> "%s %02d/%02d".format(weekdays[0], first.dayOfMonth, first.monthValue)
            else -> "%s %02d".format(weekdays[0], first.dayOfMonth)
        }
        val end = "%s %02d/%02d/%04d".format(weekdays[6], last.dayOfMonth, last.monthValue, last.year)
        return "$start – $end"
    }

    /** #1740: the day [days] after [key] */
    fun shift(key: String, days: Long): String = LocalDate.parse(key).plusDays(days).toString()

    private fun instant(value: String?): Instant? = value?.let { runCatching { Instant.parse(it) }.getOrNull() }

    fun dayOrdersFromJson(data: JSONObject): List<CalendarDayOrder> {
        val orders = data.optJSONArray("orders") ?: return emptyList()
        return (0 until orders.length()).mapNotNull { index ->
            val o = orders.optJSONObject(index) ?: return@mapNotNull null
            if (!o.has("id") || o.isNull("id")) return@mapNotNull null
            fun text(key: String): String? = if (o.isNull(key)) null else o.optString(key).takeIf { it.isNotBlank() }
            // outlet-operations rows (#938) name their items `items: [{ name, quantity }]`
            val nameKey = if (o.has("orderItems")) "productName" else "name"
            val items = o.optJSONArray("orderItems") ?: o.optJSONArray("items")
            val summary = (0 until (items?.length() ?: 0)).mapNotNull { i ->
                val item = items?.optJSONObject(i) ?: return@mapNotNull null
                val name = if (item.isNull(nameKey)) "" else item.optString(nameKey)
                if (name.isBlank()) return@mapNotNull null
                val quantity = item.optInt("quantity", 1)
                if (quantity > 1) "$name ×$quantity" else name
            }.joinToString(", ")
            CalendarDayOrder(
                id = o.optInt("id"),
                orderNumber = text("orderNumber").orEmpty(),
                customerName = text("customerName"),
                status = text("status"),
                orderType = text("orderType"),
                totalAmount = o.optDouble("totalAmount").let { if (it.isNaN()) 0.0 else it },
                itemsSummary = summary,
                amountDue = optionalAmount(o, "amountDue"),
                refundDue = optionalAmount(o, "refundDue"),
                lateFee = optionalAmount(o, "lateFee"),
                createdAt = instant(text("createdAt")),
                pickupPlanAt = instant(text("pickupPlanAt")),
                returnPlanAt = instant(text("returnPlanAt")),
                isReadyToDeliver = if (o.has("isReadyToDeliver") && !o.isNull("isReadyToDeliver")) o.optBoolean("isReadyToDeliver") else null,
                lateDays = if (o.has("lateDays") && !o.isNull("lateDays")) o.optInt("lateDays") else null,
                items = com.anyrent.pos.domain.orders.RowItemsLogic.fromJson(items),
                pickedUpAt = instant(text("pickedUpAt")),
                itemsReceivedAt = instant(text("itemsReceivedAt")),
            )
        }
    }
}
