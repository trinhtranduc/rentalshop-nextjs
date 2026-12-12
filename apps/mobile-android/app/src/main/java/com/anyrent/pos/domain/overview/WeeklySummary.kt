package com.anyrent.pos.domain.overview

import com.anyrent.pos.domain.ShopTime
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/** #1612 a figure of last week with the week before (`growth` in percent) */
data class WeeklyChange(val current: Double, val previous: Double, val growth: Double)

/** One open branch of the owner's shop */
data class WeeklyBranch(val name: String, val orderValue: WeeklyChange?, val newOrders: Int)

data class WeeklyDayCount(val date: LocalDate, val count: Int)

data class WeeklyHotProduct(val name: String, val rentals: Int, val sales: Int, val revenue: Double)

/** #1619 a month against the same month last year (`current` = this month); only when that month had orders */
data class WeeklyLastYear(
    val start: LocalDate?,
    val end: LocalDate?,
    val orderValue: WeeklyChange?,
    val collected: WeeklyChange?,
    val newOrders: WeeklyChange?,
)

/** Figures of the week, computed by the API (never AI). Every part may be missing in an older or newer answer. */
data class WeeklyNumbers(
    val orderValue: WeeklyChange? = null,
    val collected: WeeklyChange? = null,
    val outstanding: Double? = null,
    val fees: Double? = null,
    val branches: List<WeeklyBranch> = emptyList(),
    val newOrders: WeeklyChange? = null,
    val rent: Int? = null,
    val sale: Int? = null,
    val cancelled: Int? = null,
    val byDay: List<WeeklyDayCount> = emptyList(),
    val pickedUp: Int? = null,
    val returned: Int? = null,
    val late: WeeklyChange? = null,
    val notPickedUp: Int? = null,
    val hot: List<WeeklyHotProduct> = emptyList(),
    val customers: Int? = null,
    val newCustomers: Int? = null,
    val returningCustomers: Int? = null,
    /** #1619 month only, and only when the same month last year had orders */
    val lastYear: WeeklyLastYear? = null,
)

/** The AI text ("✦" lines) */
data class WeeklyContent(
    val summary: String,
    val actions: List<String>,
    val revenueNote: String?,
    val ordersNote: String?,
    val productsNote: String?,
)

enum class WeeklySummaryStatus { NONE, READY, NO_ORDERS }

/** #1619 what a summary covers: last week (no `period` query, as before) or last month (`&period=month`) */
enum class WeeklySummaryPeriod { WEEK, MONTH }

/** `data` of GET / POST `/api/analytics/weekly-summary` */
data class WeeklySummary(
    /** The API has an AI key; false hides the button */
    val available: Boolean,
    /** The period summarized (`range`, else `week`): the week, or #1619 the month */
    val weekStart: LocalDate?,
    val weekEnd: LocalDate?,
    /** When the next one can be written (`nextStart`, else `nextWeekStart`): next Monday, or the 1st of next month */
    val nextWeekStart: LocalDate?,
    /** NONE: nobody opened this week's summary yet (red dot) */
    val status: WeeklySummaryStatus,
    /** A branch manager's branch; null for the whole shop */
    val branchName: String?,
    val generatedAt: Instant? = null,
    val numbers: WeeklyNumbers? = null,
    val content: WeeklyContent? = null,
    /** #1619 `period` of the answer; an API without #1619 has none (WEEK), even when asked for the month */
    val period: WeeklySummaryPeriod = WeeklySummaryPeriod.WEEK,
)

enum class WeeklyTone { GOOD, BAD }

/** "▲12%" / "▼3" with its colour */
data class WeeklyBadge(val text: String, val tone: WeeklyTone)

/** One day of the new-orders bars: [ratio] of the tallest day, [top] = the tallest (solid) */
data class WeeklyDayBar(val label: String, val count: Int, val ratio: Double, val top: Boolean)

/** #1612 AI summary of last week on Tổng quan: what the button and the sheet show (iOS and web read the same API) */
object WeeklySummaryLogic {
    /** Same `timeZone` as the Overview routes; the week keeps the path it always had, #1619 the month adds `&period=month` */
    fun path(period: WeeklySummaryPeriod = WeeklySummaryPeriod.WEEK): String {
        val week = "/api/analytics/weekly-summary?timeZone=${ShopTime.timeZoneParam()}"
        return if (period == WeeklySummaryPeriod.MONTH) "$week&period=month" else week
    }

    fun showsButton(summary: WeeklySummary?): Boolean = summary?.available == true

    /** Red dot until this week's summary is opened (on any device of the shop / branch) */
    fun showsDot(summary: WeeklySummary?): Boolean = showsButton(summary) && summary?.status == WeeklySummaryStatus.NONE

    /**
     * #1619 the month GET answered a month. An API without #1619 ignores `period=month` and answers the week: then
     * the sheet has no Tháng tab and the month counts for nothing.
     */
    fun hasMonth(month: WeeklySummary?): Boolean = month?.period == WeeklySummaryPeriod.MONTH

    /** #1619 red dot on "✦ Tóm tắt" while last week or last month is not opened yet (and the AI is available) */
    fun showsDot(week: WeeklySummary?, month: WeeklySummary?): Boolean =
        showsButton(week) && (week?.status == WeeklySummaryStatus.NONE || (hasMonth(month) && showsDot(month)))

    /** #1619 the sheet opens on Tháng while last month is not opened yet, otherwise on Tuần */
    fun initialTab(month: WeeklySummary?): WeeklySummaryPeriod =
        if (hasMonth(month) && month?.status == WeeklySummaryStatus.NONE) WeeklySummaryPeriod.MONTH else WeeklySummaryPeriod.WEEK

    /** #1619 the "Cùng tháng năm ngoái" row: a month answer that carries `lastYear` */
    fun lastYear(summary: WeeklySummary?): WeeklyLastYear? =
        if (summary?.period == WeeklySummaryPeriod.MONTH) summary.numbers?.lastYear else null

    /** #1619 the locale's own year + month form (CLDR skeleton), as iOS and the web ask for it */
    const val YEAR_MONTH_SKELETON = "yMMMM"

    /**
     * #1619 "Tháng 11 năm 2026" / "November 2026" / "2026年11月" / "2026년 11월": the month of [start] in the app
     * language, first letter upper-cased (same as iOS and the web); empty when unknown. [format] is the Android ICU
     * formatter; JVM unit tests, which have no `android.icu`, pass their own.
     */
    fun monthLabel(
        start: LocalDate?,
        locale: Locale,
        format: (LocalDate, Locale) -> String = { date, l -> icuYearMonth(date, l) },
    ): String {
        if (start == null) return ""
        return format(start, locale).replaceFirstChar { it.titlecase(locale) }
    }

    /** `android.icu` (API 24, minSdk 26) skeleton [YEAR_MONTH_SKELETON]; the day is read in UTC so the 1st stays the 1st */
    private fun icuYearMonth(date: LocalDate, locale: Locale): String {
        val formatter = android.icu.text.DateFormat.getInstanceForSkeleton(YEAR_MONTH_SKELETON, locale)
        formatter.timeZone = android.icu.util.TimeZone.getTimeZone("UTC")
        return formatter.format(Date.from(date.atStartOfDay(ZoneOffset.UTC).toInstant()))
    }

    /** A stored summary the sheet can show at once (READY with text, or NO_ORDERS) */
    fun isShowable(summary: WeeklySummary?): Boolean = when (summary?.status) {
        WeeklySummaryStatus.READY -> summary.content != null
        WeeklySummaryStatus.NO_ORDERS -> true
        else -> false
    }

    /** ▲ / ▼ rounded percent vs the week before; null when it rounds to 0. [upIsBad] flips the colour (late returns). */
    fun percentBadge(change: WeeklyChange?, upIsBad: Boolean = false): WeeklyBadge? {
        val value = change?.growth?.takeIf { it.isFinite() }?.roundToInt() ?: return null
        if (value == 0) return null
        return badge(value, "%", upIsBad)
    }

    /** ▲ / ▼ count difference vs the week before (new orders, late returns); null when equal */
    fun countBadge(change: WeeklyChange?, upIsBad: Boolean = false): WeeklyBadge? {
        val diff = change?.let { (it.current - it.previous).roundToInt() } ?: return null
        if (diff == 0) return null
        return badge(diff, "", upIsBad)
    }

    private fun badge(value: Int, suffix: String, upIsBad: Boolean): WeeklyBadge {
        val up = value > 0
        return WeeklyBadge((if (up) "▲" else "▼") + abs(value) + suffix, if (up != upIsBad) WeeklyTone.GOOD else WeeklyTone.BAD)
    }

    /** "T2" … "CN" from the Monday-first list of the app ([weekdays], `order_row_weekdays`) */
    fun weekday(date: LocalDate, weekdays: List<String>): String = weekdays.getOrNull(date.dayOfWeek.value - 1).orEmpty()

    /** "T2 09/11" */
    fun dayLabel(date: LocalDate, weekdays: List<String>): String =
        "${weekday(date, weekdays)} %02d/%02d".format(date.dayOfMonth, date.monthValue).trim()

    /** "T2 09/11 – CN 15/11"; empty when the week is unknown */
    fun weekLabel(start: LocalDate?, end: LocalDate?, weekdays: List<String>): String = when {
        start == null || end == null -> ""
        else -> "${dayLabel(start, weekdays)} – ${dayLabel(end, weekdays)}"
    }

    /** "T2 16/11 08:12": when the summary was written, in the shop zone */
    fun writtenAt(instant: Instant, weekdays: List<String>, zone: ZoneId = ShopTime.zone): String {
        val local = instant.atZone(zone)
        return dayLabel(local.toLocalDate(), weekdays) + " %02d:%02d".format(local.hour, local.minute)
    }

    /** New orders per day, Monday first; a zero day keeps a small stub so it still shows */
    fun dayBars(byDay: List<WeeklyDayCount>, weekdays: List<String>): List<WeeklyDayBar> {
        val most = byDay.maxOfOrNull { it.count } ?: 0
        return byDay.map { day ->
            val ratio = if (most > 0) max(MIN_BAR, day.count.toDouble() / most) else MIN_BAR
            WeeklyDayBar(weekday(day.date, weekdays), day.count, ratio, most > 0 && day.count == most)
        }
    }

    /** Times a hot item went out last week: rentals and sales ("9 lượt"; a sold-only item is not "0") */
    fun times(product: WeeklyHotProduct): Int = product.rentals + product.sales

    /** "38 · 4 · 2"; "—" for a missing figure */
    fun joined(vararg values: Int?): String = values.joinToString(" · ") { it?.toString() ?: "—" }

    private const val MIN_BAR = 0.06

    // ---- parsing (tolerant: optional fields, unknown keys ignored; org.json `optDouble` of null is NaN) ----

    fun fromJson(data: JSONObject): WeeklySummary {
        // #1619 `range` / `nextStart` (week and month); `week` / `nextWeekStart` carry the same days for older readers
        val range = data.optJSONObject("range") ?: data.optJSONObject("week")
        val summary = data.optJSONObject("summary")
        return WeeklySummary(
            available = data.optBoolean("available", false),
            weekStart = day(range, "start"),
            weekEnd = day(range, "end"),
            nextWeekStart = day(data, "nextStart") ?: day(data, "nextWeekStart"),
            status = when (text(data, "status")) {
                "READY" -> WeeklySummaryStatus.READY
                "NO_ORDERS" -> WeeklySummaryStatus.NO_ORDERS
                else -> WeeklySummaryStatus.NONE
            },
            branchName = text(data, "branchName"),
            generatedAt = text(summary, "generatedAt")?.let { runCatching { Instant.parse(it) }.getOrNull() },
            numbers = summary?.optJSONObject("numbers")?.let(::numbersFromJson),
            content = summary?.optJSONObject("content")?.let(::contentFromJson),
            period = if (text(data, "period") == "MONTH") WeeklySummaryPeriod.MONTH else WeeklySummaryPeriod.WEEK,
        )
    }

    private fun numbersFromJson(o: JSONObject): WeeklyNumbers {
        val revenue = o.optJSONObject("revenue")
        val orders = o.optJSONObject("orders")
        val rentals = o.optJSONObject("rentals")
        val products = o.optJSONObject("products")
        val customers = o.optJSONObject("customers")
        return WeeklyNumbers(
            orderValue = change(revenue?.optJSONObject("orderValue")),
            collected = change(revenue?.optJSONObject("collected")),
            outstanding = num(revenue, "outstanding"),
            fees = num(revenue, "fees"),
            branches = objects(o.optJSONArray("branches")).map { b ->
                WeeklyBranch(text(b, "name").orEmpty(), change(b.optJSONObject("orderValue")), int(b, "newOrders") ?: 0)
            },
            newOrders = change(orders?.optJSONObject("new")),
            rent = int(orders, "rent"),
            sale = int(orders, "sale"),
            cancelled = int(orders, "cancelled"),
            byDay = objects(orders?.optJSONArray("byDay")).mapNotNull { d ->
                day(d, "date")?.let { WeeklyDayCount(it, int(d, "count") ?: 0) }
            },
            pickedUp = int(rentals, "pickedUp"),
            returned = int(rentals, "returned"),
            late = change(rentals?.optJSONObject("late")),
            notPickedUp = int(rentals, "notPickedUp"),
            hot = objects(products?.optJSONArray("hot")).map { p ->
                WeeklyHotProduct(text(p, "name").orEmpty(), int(p, "rentals") ?: 0, int(p, "sales") ?: 0, num(p, "revenue") ?: 0.0)
            },
            customers = int(customers, "total"),
            newCustomers = int(customers, "new"),
            returningCustomers = int(customers, "returning"),
            lastYear = o.optJSONObject("lastYear")?.let { y ->
                val range = y.optJSONObject("range")
                WeeklyLastYear(
                    day(range, "start"), day(range, "end"),
                    change(y.optJSONObject("orderValue")), change(y.optJSONObject("collected")), change(y.optJSONObject("newOrders")),
                )
            },
        )
    }

    private fun contentFromJson(o: JSONObject): WeeklyContent? {
        val summary = text(o, "summary") ?: return null
        val actions = o.optJSONArray("actions")?.let { arr ->
            (0 until arr.length()).mapNotNull { i -> if (arr.isNull(i)) null else arr.optString(i).trim().takeIf { it.isNotEmpty() } }
        }.orEmpty()
        return WeeklyContent(summary, actions, text(o, "revenueNote"), text(o, "ordersNote"), text(o, "productsNote"))
    }

    private fun change(o: JSONObject?): WeeklyChange? {
        val current = num(o, "current") ?: return null
        return WeeklyChange(current, num(o, "previous") ?: 0.0, num(o, "growth") ?: 0.0)
    }

    private fun objects(arr: JSONArray?): List<JSONObject> =
        if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }

    private fun num(o: JSONObject?, key: String): Double? =
        if (o == null || !o.has(key) || o.isNull(key)) null else o.optDouble(key).takeIf { it.isFinite() }

    private fun int(o: JSONObject?, key: String): Int? = num(o, key)?.roundToInt()

    /** A trimmed non-blank string; null for a missing key or JSON null (Android's `optString` gives "null") */
    private fun text(o: JSONObject?, key: String): String? =
        if (o == null || !o.has(key) || o.isNull(key)) null else o.optString(key).trim().takeIf { it.isNotEmpty() }

    private fun day(o: JSONObject?, key: String): LocalDate? = text(o, key)?.let { runCatching { LocalDate.parse(it.take(10)) }.getOrNull() }
}

/**
 * #1618 (owner): the ✦ on the weekly summary button twinkles: a pop with a quarter turn, then a rest. ✦ looks the same
 * after a quarter turn, so the loop has no jump. Off when the system turns animations off. iOS: `WeeklySummaryTwinkle`.
 */
object WeeklySummaryTwinkle {
    const val DURATION_MS = 2400
    val keyTimes = listOf(0f, 0.15f, 0.35f, 1f)
    val scales = listOf(1f, 1.3f, 1f, 1f)
    /** Degrees */
    val turns = listOf(0f, 45f, 90f, 90f)

    fun runs(animatorDurationScale: Float): Boolean = animatorDurationScale > 0f

    /** Scale and turn (degrees) at [progress] 0..1 of one loop; ease in-out between key times, like iOS */
    fun at(progress: Float): Pair<Float, Float> {
        val p = progress.coerceIn(0f, 1f)
        val i = (1 until keyTimes.size).first { p <= keyTimes[it] }
        val f = ((p - keyTimes[i - 1]) / (keyTimes[i] - keyTimes[i - 1])).let { it * it * (3 - 2 * it) }
        fun lerp(values: List<Float>) = values[i - 1] + (values[i] - values[i - 1]) * f
        return lerp(scales) to lerp(turns)
    }
}
