package com.anyrent.pos.domain.overview

import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.TimeZone

/** #1612 AI weekly summary: parsing, growth badges, red dot, bars, day labels (same rules as the web model) */
class WeeklySummaryTest {
    private val savedZone: TimeZone = TimeZone.getDefault()

    @After fun restore() = TimeZone.setDefault(savedZone)

    private val vi = listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
    private val en = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

    private val ready = """
        {"available":true,"week":{"start":"2026-11-09","end":"2026-11-15"},"nextWeekStart":"2026-11-23","status":"READY",
         "branchName":null,"futureField":{"x":1},
         "summary":{"generatedAt":"2026-11-16T01:12:00.000Z","language":"vi","model":"m",
          "numbers":{"week":{"start":"2026-11-09","end":"2026-11-15"},
           "revenue":{"orderValue":{"current":18450000,"previous":16470000,"growth":12.02},
                      "collected":{"current":15200000,"previous":14000000,"growth":8.57},"outstanding":3250000,"fees":600000},
           "branches":[{"outletId":3,"name":"Lê Lợi","orderValue":{"current":10200000,"previous":8640000,"growth":18.06},"collected":8400000,"newOrders":21},
                       {"outletId":4,"name":"Võ Văn Tần","orderValue":{"current":8250000,"previous":7830000,"growth":5.36},"collected":6800000,"newOrders":21}],
           "orders":{"new":{"current":42,"previous":37,"growth":13.51},"rent":38,"sale":4,"cancelled":2,
                     "byDay":[{"date":"2026-11-09","count":3},{"date":"2026-11-10","count":4},{"date":"2026-11-11","count":5},
                              {"date":"2026-11-12","count":4},{"date":"2026-11-13","count":6},{"date":"2026-11-14","count":14},{"date":"2026-11-15","count":0}]},
           "rentals":{"pickedUp":36,"returned":31,"late":{"current":4,"previous":1,"growth":300},"notPickedUp":2},
           "products":{"hot":[{"productId":7,"name":"Áo dài cưới đỏ","rentals":9,"sales":0,"revenue":3600000},
                              {"productId":8,"name":"Giày","rentals":0,"sales":3,"revenue":900000}],"notRented":12},
           "customers":{"total":30,"new":18,"returning":12,"returningShare":55}},
          "content":{"summary":"Tuần đông hơn.","actions":["Một","  ","Hai",null,"Ba"],"revenueNote":"R","ordersNote":"","productsNote":null}}}
    """.trimIndent()

    @Test fun parsesAReadySummaryAndIgnoresUnknownKeys() {
        val s = WeeklySummaryLogic.fromJson(JSONObject(ready))
        assertTrue(s.available)
        assertEquals(WeeklySummaryStatus.READY, s.status)
        assertEquals(LocalDate.parse("2026-11-09"), s.weekStart)
        assertEquals(LocalDate.parse("2026-11-15"), s.weekEnd)
        assertEquals(LocalDate.parse("2026-11-23"), s.nextWeekStart)
        assertNull("JSON null is not the text \"null\"", s.branchName)
        assertEquals(Instant.parse("2026-11-16T01:12:00Z"), s.generatedAt)
        val n = s.numbers!!
        assertEquals(18_450_000.0, n.orderValue!!.current, 0.0)
        assertEquals(12.02, n.orderValue!!.growth, 0.0)
        assertEquals(3_250_000.0, n.outstanding!!, 0.0)
        assertEquals(listOf("Lê Lợi", "Võ Văn Tần"), n.branches.map { it.name })
        assertEquals(21, n.branches[0].newOrders)
        assertEquals(7, n.byDay.size)
        assertEquals(LocalDate.parse("2026-11-09"), n.byDay.first().date)
        assertEquals(4.0, n.late!!.current, 0.0)
        assertEquals(2, n.notPickedUp)
        assertEquals(30, n.customers)
        assertEquals(18, n.newCustomers)
        assertEquals(12, n.returningCustomers)
        val c = s.content!!
        assertEquals("Tuần đông hơn.", c.summary)
        assertEquals("blank and null actions dropped", listOf("Một", "Hai", "Ba"), c.actions)
        assertEquals("R", c.revenueNote)
        assertNull(c.ordersNote)
        assertNull(c.productsNote)
        assertTrue(WeeklySummaryLogic.isShowable(s))
    }

    @Test fun hotItemsCountRentalsAndSales() {
        val hot = WeeklySummaryLogic.fromJson(JSONObject(ready)).numbers!!.hot
        assertEquals(listOf(9, 3), hot.map { WeeklySummaryLogic.times(it) })
    }

    @Test fun noneAndNoOrdersAndMissingParts() {
        val none = WeeklySummaryLogic.fromJson(
            JSONObject("""{"available":true,"week":{"start":"2026-11-09","end":"2026-11-15"},"nextWeekStart":"2026-11-23","status":"NONE","branchName":"Lê Lợi","summary":null}"""),
        )
        assertEquals(WeeklySummaryStatus.NONE, none.status)
        assertEquals("Lê Lợi", none.branchName)
        assertNull(none.numbers)
        assertNull(none.content)
        assertFalse(WeeklySummaryLogic.isShowable(none))

        val empty = WeeklySummaryLogic.fromJson(
            JSONObject("""{"available":true,"status":"NO_ORDERS","summary":{"generatedAt":"2026-11-16T01:12:00.000Z","numbers":{"revenue":{"orderValue":{"current":0,"previous":0,"growth":0}}},"content":null}}"""),
        )
        assertEquals(WeeklySummaryStatus.NO_ORDERS, empty.status)
        assertNull(empty.content)
        assertTrue(WeeklySummaryLogic.isShowable(empty))
        assertTrue(empty.numbers!!.branches.isEmpty())
        assertNull("missing parts stay null, never NaN", empty.numbers!!.outstanding)

        // READY without text (should not happen) is not shown as READY
        val noText = WeeklySummaryLogic.fromJson(JSONObject("""{"available":true,"status":"READY","summary":{"content":{"summary":null}}}"""))
        assertFalse(WeeklySummaryLogic.isShowable(noText))

        // An unknown status reads as NONE; a missing `available` hides the button
        val odd = WeeklySummaryLogic.fromJson(JSONObject("""{"status":"LATER"}"""))
        assertEquals(WeeklySummaryStatus.NONE, odd.status)
        assertFalse(WeeklySummaryLogic.showsButton(odd))
    }

    @Test fun buttonAndRedDot() {
        fun s(available: Boolean, status: WeeklySummaryStatus) = WeeklySummary(available, null, null, null, status, null)
        assertFalse(WeeklySummaryLogic.showsButton(null))
        assertFalse(WeeklySummaryLogic.showsDot(null))
        assertFalse("no AI key", WeeklySummaryLogic.showsButton(s(false, WeeklySummaryStatus.NONE)))
        assertFalse(WeeklySummaryLogic.showsDot(s(false, WeeklySummaryStatus.NONE)))
        assertTrue(WeeklySummaryLogic.showsButton(s(true, WeeklySummaryStatus.NONE)))
        assertTrue("not opened this week", WeeklySummaryLogic.showsDot(s(true, WeeklySummaryStatus.NONE)))
        assertFalse(WeeklySummaryLogic.showsDot(s(true, WeeklySummaryStatus.READY)))
        assertFalse(WeeklySummaryLogic.showsDot(s(true, WeeklySummaryStatus.NO_ORDERS)))
    }

    @Test fun percentBadgeRoundsAndHidesZero() {
        fun c(growth: Double) = WeeklyChange(1.0, 1.0, growth)
        assertEquals(WeeklyBadge("▲12%", WeeklyTone.GOOD), WeeklySummaryLogic.percentBadge(c(12.02)))
        assertEquals(WeeklyBadge("▲9%", WeeklyTone.GOOD), WeeklySummaryLogic.percentBadge(c(8.57)))
        assertEquals(WeeklyBadge("▼5%", WeeklyTone.BAD), WeeklySummaryLogic.percentBadge(c(-4.6)))
        assertNull("rounds to 0", WeeklySummaryLogic.percentBadge(c(0.4)))
        assertNull(WeeklySummaryLogic.percentBadge(c(0.0)))
        assertNull(WeeklySummaryLogic.percentBadge(null))
        // Late returns: up is bad
        assertEquals(WeeklyBadge("▲300%", WeeklyTone.BAD), WeeklySummaryLogic.percentBadge(c(300.0), upIsBad = true))
        assertEquals(WeeklyBadge("▼50%", WeeklyTone.GOOD), WeeklySummaryLogic.percentBadge(c(-50.0), upIsBad = true))
    }

    @Test fun countBadgeIsTheDifference() {
        assertEquals(WeeklyBadge("▲5", WeeklyTone.GOOD), WeeklySummaryLogic.countBadge(WeeklyChange(42.0, 37.0, 13.51)))
        assertEquals(WeeklyBadge("▼3", WeeklyTone.BAD), WeeklySummaryLogic.countBadge(WeeklyChange(7.0, 10.0, -30.0)))
        assertNull(WeeklySummaryLogic.countBadge(WeeklyChange(4.0, 4.0, 0.0)))
        // Late returns 1 → 4: red ▲3; 4 → 1: green ▼3
        assertEquals(WeeklyBadge("▲3", WeeklyTone.BAD), WeeklySummaryLogic.countBadge(WeeklyChange(4.0, 1.0, 300.0), upIsBad = true))
        assertEquals(WeeklyBadge("▼3", WeeklyTone.GOOD), WeeklySummaryLogic.countBadge(WeeklyChange(1.0, 4.0, -75.0), upIsBad = true))
    }

    @Test fun dayBarsMarkTheBusiestDay() {
        val n = WeeklySummaryLogic.fromJson(JSONObject(ready)).numbers!!
        val bars = WeeklySummaryLogic.dayBars(n.byDay, vi)
        assertEquals(vi, bars.map { it.label })
        assertEquals(listOf(false, false, false, false, false, true, false), bars.map { it.top })
        assertEquals(1.0, bars[5].ratio, 0.0)
        assertEquals(3.0 / 14, bars[0].ratio, 1e-9)
        assertTrue("a zero day keeps a stub", bars[6].ratio > 0)
        // Two busiest days are both solid; a week of zeros has no solid bar
        val tie = WeeklySummaryLogic.dayBars(listOf(WeeklyDayCount(LocalDate.parse("2026-11-09"), 2), WeeklyDayCount(LocalDate.parse("2026-11-10"), 2)), en)
        assertEquals(listOf(true, true), tie.map { it.top })
        val zero = WeeklySummaryLogic.dayBars(listOf(WeeklyDayCount(LocalDate.parse("2026-11-09"), 0)), en)
        assertFalse(zero.single().top)
        assertEquals("Mon", zero.single().label)
    }

    @Test fun dayLabelsUseTheAppWeekdaysAndTheShopZone() {
        for (id in listOf("Asia/Ho_Chi_Minh", "UTC", "America/Los_Angeles")) {
            TimeZone.setDefault(TimeZone.getTimeZone(id))
            val s = WeeklySummaryLogic.fromJson(JSONObject(ready))
            assertEquals(id, "T2 09/11 – CN 15/11", WeeklySummaryLogic.weekLabel(s.weekStart, s.weekEnd, vi))
            assertEquals(id, "Mon 09/11 – Sun 15/11", WeeklySummaryLogic.weekLabel(s.weekStart, s.weekEnd, en))
            // 01:12 UTC is 08:12 in Vietnam, whatever the phone zone
            assertEquals(id, "T2 16/11 08:12", WeeklySummaryLogic.writtenAt(s.generatedAt!!, vi))
            assertEquals(id, "T2 23/11", WeeklySummaryLogic.dayLabel(s.nextWeekStart!!, vi))
        }
        // 23:30 UTC on Sunday is already Monday in Vietnam
        assertEquals("T2 16/11 06:30", WeeklySummaryLogic.writtenAt(Instant.parse("2026-11-15T23:30:00Z"), vi))
        assertEquals("", WeeklySummaryLogic.weekLabel(null, LocalDate.parse("2026-11-15"), vi))
    }

    @Test fun joinedFigures() {
        assertEquals("38 · 4 · 2", WeeklySummaryLogic.joined(38, 4, 2))
        assertEquals("36 · —", WeeklySummaryLogic.joined(36, null))
    }

    @Test fun pathSendsTheShopZone() {
        assertEquals("/api/analytics/weekly-summary?timeZone=Asia%2FHo_Chi_Minh", WeeklySummaryLogic.path())
        // #1619: the week path stays byte for byte what installed apps send; the month adds `period=month`
        assertEquals("/api/analytics/weekly-summary?timeZone=Asia%2FHo_Chi_Minh", WeeklySummaryLogic.path(WeeklySummaryPeriod.WEEK))
        assertEquals("/api/analytics/weekly-summary?timeZone=Asia%2FHo_Chi_Minh&period=month", WeeklySummaryLogic.path(WeeklySummaryPeriod.MONTH))
    }

    // ---- #1619 AI summary of last month ----

    private val lastYearJson = """
        "lastYear":{"range":{"start":"2025-11-01","end":"2025-11-30"},
          "orderValue":{"current":72000000,"previous":60000000,"growth":20},
          "collected":{"current":65000000,"previous":58000000,"growth":12.07},
          "newOrders":{"current":160,"previous":170,"growth":-5.88}},
    """.trimIndent()

    private fun month(lastYear: String = lastYearJson): String {
        val byDay = (1..30).joinToString(",") { """{"date":"2026-11-%02d","count":%d}""".format(it, it % 7) }
        return """
        {"available":true,"period":"MONTH","range":{"start":"2026-11-01","end":"2026-11-30"},"nextStart":"2026-12-01",
         "week":{"start":"2026-11-01","end":"2026-11-30"},"nextWeekStart":"2026-12-01","status":"READY","branchName":null,
         "summary":{"generatedAt":"2026-12-01T01:12:00.000Z","language":"vi","model":"m",
          "numbers":{"week":{"start":"2026-11-01","end":"2026-11-30"},"previousWeek":{"start":"2026-10-01","end":"2026-10-31"},
           $lastYear
           "revenue":{"orderValue":{"current":72000000,"previous":64000000,"growth":12.5},
                      "collected":{"current":65000000,"previous":61000000,"growth":6.56},"outstanding":7000000,"fees":1200000},
           "branches":[],
           "orders":{"new":{"current":160,"previous":150,"growth":6.67},"rent":150,"sale":10,"cancelled":4,"byDay":[$byDay]},
           "rentals":{"pickedUp":140,"returned":131,"late":{"current":9,"previous":7,"growth":28.57},"notPickedUp":3},
           "products":{"hot":[],"notRented":12},
           "customers":{"total":120,"new":70,"returning":50,"returningShare":40}},
          "content":{"summary":"Month text.","actions":["One","Two","Three"],"revenueNote":"R","ordersNote":"O","productsNote":"P"}}}
        """.trimIndent()
    }

    @Test fun parsesAMonthWithLastYear() {
        val s = WeeklySummaryLogic.fromJson(JSONObject(month()))
        assertEquals(WeeklySummaryPeriod.MONTH, s.period)
        assertTrue(WeeklySummaryLogic.hasMonth(s))
        assertEquals(WeeklySummaryStatus.READY, s.status)
        assertEquals(LocalDate.parse("2026-11-01"), s.weekStart)
        assertEquals(LocalDate.parse("2026-11-30"), s.weekEnd)
        assertEquals("the footer's next one is the 1st of next month", LocalDate.parse("2026-12-01"), s.nextWeekStart)
        val n = s.numbers!!
        assertEquals("one byDay entry per day of the month", 30, n.byDay.size)
        assertEquals(72_000_000.0, n.orderValue!!.current, 0.0)
        val y = n.lastYear!!
        assertEquals(LocalDate.parse("2025-11-01"), y.start)
        assertEquals(LocalDate.parse("2025-11-30"), y.end)
        assertEquals(72_000_000.0, y.orderValue!!.current, 0.0)
        assertEquals(60_000_000.0, y.orderValue!!.previous, 0.0)
        assertEquals(12.07, y.collected!!.growth, 0.0)
        assertEquals(-5.88, y.newOrders!!.growth, 0.0)
        assertEquals(y, WeeklySummaryLogic.lastYear(s))
        // The row's badges: order value and new orders against the same month last year
        assertEquals(WeeklyBadge("▲20%", WeeklyTone.GOOD), WeeklySummaryLogic.percentBadge(y.orderValue))
        assertEquals(WeeklyBadge("▼6%", WeeklyTone.BAD), WeeklySummaryLogic.percentBadge(y.newOrders))
        assertTrue(WeeklySummaryLogic.isShowable(s))
    }

    @Test fun aMonthWithoutLastYearHasNoLastYearRow() {
        val s = WeeklySummaryLogic.fromJson(JSONObject(month(lastYear = "")))
        assertEquals(WeeklySummaryPeriod.MONTH, s.period)
        assertNull(s.numbers!!.lastYear)
        assertNull(WeeklySummaryLogic.lastYear(s))
        assertEquals(30, s.numbers!!.byDay.size)
        // `lastYear: null` reads as absent, never as a row of zeros
        val nullYear = WeeklySummaryLogic.fromJson(JSONObject(month(lastYear = "\"lastYear\":null,")))
        assertNull(WeeklySummaryLogic.lastYear(nullYear))
        // A week never shows the row, whatever its figures carry
        val week = WeeklySummaryLogic.fromJson(JSONObject(month().replace("\"MONTH\"", "\"WEEK\"")))
        assertNull(WeeklySummaryLogic.lastYear(week))
    }

    @Test fun aWeekAnswerReadsAsBeforeAndIsNotAMonth() {
        // An answer without the #1619 keys (older API) and the new week answer read the same
        val old = WeeklySummaryLogic.fromJson(JSONObject(ready))
        assertEquals(WeeklySummaryPeriod.WEEK, old.period)
        assertFalse(WeeklySummaryLogic.hasMonth(old))
        val withNewKeys = JSONObject(ready).apply {
            put("period", "WEEK")
            put("range", JSONObject("""{"start":"2026-11-09","end":"2026-11-15"}"""))
            put("nextStart", "2026-11-23")
        }
        assertEquals(old, WeeklySummaryLogic.fromJson(withNewKeys))
    }

    private fun s(status: WeeklySummaryStatus, period: WeeklySummaryPeriod = WeeklySummaryPeriod.WEEK, available: Boolean = true) =
        WeeklySummary(available, null, null, null, status, null, period = period)

    @Test fun redDotWhileTheWeekOrTheMonthIsNew() {
        val month = WeeklySummaryPeriod.MONTH
        val none = WeeklySummaryStatus.NONE
        val ready = WeeklySummaryStatus.READY
        assertTrue("week new", WeeklySummaryLogic.showsDot(s(none), s(ready, month)))
        assertTrue("month new", WeeklySummaryLogic.showsDot(s(ready), s(none, month)))
        assertTrue("both new", WeeklySummaryLogic.showsDot(s(none), s(none, month)))
        assertFalse("both opened", WeeklySummaryLogic.showsDot(s(ready), s(ready, month)))
        assertFalse("a month without orders is opened", WeeklySummaryLogic.showsDot(s(ready), s(WeeklySummaryStatus.NO_ORDERS, month)))
        assertFalse("no AI key", WeeklySummaryLogic.showsDot(s(none, available = false), s(none, month, available = false)))
        assertFalse("no AI key on the week: no button, no dot", WeeklySummaryLogic.showsDot(s(ready, available = false), s(none, month)))
        assertFalse("no week answer: no button, no dot", WeeklySummaryLogic.showsDot(null, s(none, month)))
        assertTrue("month GET failed: the week alone", WeeklySummaryLogic.showsDot(s(none), null))
        assertFalse(WeeklySummaryLogic.showsDot(s(ready), null))
    }

    /** #1619: an API without #1619 ignores `period=month` and answers the week; that answer is not a month */
    @Test fun anOlderApiAnswerToTheMonthRequestCountsForNothing() {
        val weekAnswer = s(WeeklySummaryStatus.NONE)
        assertFalse(WeeklySummaryLogic.hasMonth(weekAnswer))
        assertFalse(WeeklySummaryLogic.hasMonth(null))
        assertFalse("no dot from it", WeeklySummaryLogic.showsDot(s(WeeklySummaryStatus.READY), weekAnswer))
        assertEquals("opens on Tuần", WeeklySummaryPeriod.WEEK, WeeklySummaryLogic.initialTab(weekAnswer))
        // The JSON such an API sends for `?period=month`: a week without a `period` key
        val parsed = WeeklySummaryLogic.fromJson(JSONObject(ready.replace("\"status\":\"READY\"", "\"status\":\"NONE\"")))
        assertEquals(WeeklySummaryStatus.NONE, parsed.status)
        assertFalse(WeeklySummaryLogic.hasMonth(parsed))
        assertEquals(WeeklySummaryPeriod.WEEK, WeeklySummaryLogic.initialTab(parsed))
        assertFalse(WeeklySummaryLogic.showsDot(s(WeeklySummaryStatus.READY), parsed))
    }

    @Test fun opensOnTheMonthOnlyWhileTheMonthIsNew() {
        val month = WeeklySummaryPeriod.MONTH
        assertEquals(month, WeeklySummaryLogic.initialTab(s(WeeklySummaryStatus.NONE, month)))
        assertEquals(WeeklySummaryPeriod.WEEK, WeeklySummaryLogic.initialTab(s(WeeklySummaryStatus.READY, month)))
        assertEquals(WeeklySummaryPeriod.WEEK, WeeklySummaryLogic.initialTab(s(WeeklySummaryStatus.NO_ORDERS, month)))
        assertEquals(WeeklySummaryPeriod.WEEK, WeeklySummaryLogic.initialTab(null))
    }

    /**
     * The app formats with `android.icu` (skeleton yMMMM), which JVM tests do not have. The JDK's CLDR data answers the
     * same skeleton (`DateTimeFormatter.ofLocalizedPattern`, JDK 19+), so it stands in here. Unit tests compile against
     * android.jar's java.time, which lacks it, hence the reflection; the Gradle JVM (JBR 21) has it at run time.
     */
    private val ofLocalizedPattern = runCatching { DateTimeFormatter::class.java.getMethod("ofLocalizedPattern", String::class.java) }.getOrNull()

    private val cldrYearMonth: (LocalDate, Locale) -> String = { date, locale ->
        (ofLocalizedPattern!!.invoke(null, WeeklySummaryLogic.YEAR_MONTH_SKELETON) as DateTimeFormatter).withLocale(locale).format(date)
    }

    @Test fun monthLabelInTheAppLanguage() {
        val november = LocalDate.parse("2026-11-01")
        // Only the first letter changes; the formatter's text is kept as it is
        assertEquals("Abc def", WeeklySummaryLogic.monthLabel(november, Locale.ENGLISH) { _, _ -> "abc def" })
        assertEquals("", WeeklySummaryLogic.monthLabel(null, Locale.ENGLISH) { _, _ -> "abc def" })
        assumeTrue("needs a JDK 19+ test JVM for the CLDR year-month form", ofLocalizedPattern != null)
        fun label(tag: String) = WeeklySummaryLogic.monthLabel(november, Locale.forLanguageTag(tag), cldrYearMonth)
        assertEquals("first letter upper-cased", "Tháng 11 năm 2026", label("vi"))
        assertEquals("November 2026", label("en"))
        assertEquals("2026年11月", label("ja"))
        assertEquals("2026年11月", label("zh"))
        assertEquals("2026년 11월", label("ko"))
        // The last day of a month is still that month
        assertEquals("November 2026", WeeklySummaryLogic.monthLabel(LocalDate.parse("2026-11-30"), Locale.ENGLISH, cldrYearMonth))
    }

    /** #1618 (owner): the ✦ pops with a quarter turn and rests; the loop ends where a 4-point star looks like the start */
    @Test
    fun sparkleTwinkleLoopsWithoutAJump() {
        assertEquals(1f to 0f, WeeklySummaryTwinkle.at(0f))
        assertEquals(1.3f to 45f, WeeklySummaryTwinkle.at(0.15f))
        assertEquals(1f to 90f, WeeklySummaryTwinkle.at(0.35f))
        assertEquals(1f to 90f, WeeklySummaryTwinkle.at(1f))
        val (midScale, midTurn) = WeeklySummaryTwinkle.at(0.075f)
        assertEquals(1.15f, midScale, 0.001f)
        assertEquals(22.5f, midTurn, 0.001f)
        assertEquals(true, WeeklySummaryTwinkle.runs(1f))
        assertEquals(false, WeeklySummaryTwinkle.runs(0f))
    }
}
