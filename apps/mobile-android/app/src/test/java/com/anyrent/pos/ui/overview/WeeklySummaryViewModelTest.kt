package com.anyrent.pos.ui.overview

import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.overview.WeeklySummaryLogic
import com.anyrent.pos.domain.overview.WeeklySummaryStatus
import com.anyrent.pos.domain.overview.WeeklySummaryPeriod
import com.anyrent.pos.ui.overview.v2.WeeklySheetPhase
import com.anyrent.pos.ui.overview.v2.WeeklySummaryViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** #1612 "✦ Tóm tắt tuần": GET shows the button and the dot, the sheet POSTs, errors retry */
@OptIn(ExperimentalCoroutinesApi::class)
class WeeklySummaryViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private fun answer(status: String, available: Boolean = true): JSONObject {
        val summary = when (status) {
            "READY" -> """{"generatedAt":"2026-11-16T01:12:00.000Z","numbers":{},"content":{"summary":"S","actions":["A"]}}"""
            "NO_ORDERS" -> """{"generatedAt":"2026-11-16T01:12:00.000Z","numbers":{},"content":null}"""
            else -> "null"
        }
        return JSONObject(
            """{"success":true,"data":{"available":$available,"week":{"start":"2026-11-09","end":"2026-11-15"},
               "nextWeekStart":"2026-11-23","status":"$status","branchName":null,"summary":$summary}}""",
        )
    }

    @Test fun `staff never asks and never sees the button`() = runTest(dispatcher) {
        var gets = 0
        val vm = WeeklySummaryViewModel(get = { gets++; answer("NONE") }, post = { error("no") }, role = "OUTLET_STAFF", io = dispatcher)
        advanceUntilIdle()
        vm.load(); advanceUntilIdle()
        assertEquals(0, gets)
        assertFalse(WeeklySummaryLogic.showsButton(vm.state.value.summary))
    }

    @Test fun `first open of the week writes it and the dot goes`() = runTest(dispatcher) {
        var posts = 0
        val vm = WeeklySummaryViewModel(get = { answer("NONE") }, post = { posts++; answer("READY") }, role = "MERCHANT", io = dispatcher)
        advanceUntilIdle()
        assertTrue(WeeklySummaryLogic.showsButton(vm.state.value.summary))
        assertTrue(WeeklySummaryLogic.showsDot(vm.state.value.summary))

        vm.open()
        assertTrue(vm.state.value.sheetOpen)
        assertEquals(WeeklySheetPhase.Loading, vm.state.value.phase)
        advanceUntilIdle()
        assertEquals(1, posts)
        val shown = vm.state.value.phase as WeeklySheetPhase.Shown
        assertEquals(WeeklySummaryStatus.READY, shown.summary.status)
        assertFalse("opened: no dot", WeeklySummaryLogic.showsDot(vm.state.value.summary))
        assertTrue(WeeklySummaryLogic.showsButton(vm.state.value.summary))

        vm.close()
        assertFalse(vm.state.value.sheetOpen)
    }

    @Test fun `a stored summary shows at once`() = runTest(dispatcher) {
        val vm = WeeklySummaryViewModel(get = { answer("READY") }, post = { answer("READY") }, role = "OUTLET_ADMIN", io = dispatcher)
        advanceUntilIdle()
        assertFalse(WeeklySummaryLogic.showsDot(vm.state.value.summary))
        vm.open()
        assertTrue("no spinner for a stored summary", vm.state.value.phase is WeeklySheetPhase.Shown)
        advanceUntilIdle()
        assertTrue(vm.state.value.phase is WeeklySheetPhase.Shown)
    }

    @Test fun `no orders shows the empty state`() = runTest(dispatcher) {
        val vm = WeeklySummaryViewModel(get = { answer("NONE") }, post = { answer("NO_ORDERS") }, role = "MERCHANT", io = dispatcher)
        advanceUntilIdle()
        vm.open(); advanceUntilIdle()
        val shown = vm.state.value.phase as WeeklySheetPhase.Shown
        assertEquals(WeeklySummaryStatus.NO_ORDERS, shown.summary.status)
        assertNull(shown.summary.content)
        assertFalse(WeeklySummaryLogic.showsDot(vm.state.value.summary))
    }

    @Test fun `an AI error shows retry, and retry posts again`() = runTest(dispatcher) {
        var fail = true
        var posts = 0
        val vm = WeeklySummaryViewModel(
            get = { answer("NONE") },
            post = { posts++; if (fail) throw AppError.Http(502, "AI failed", "AI_SUMMARY_FAILED") else answer("READY") },
            role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        vm.open(); advanceUntilIdle()
        assertEquals(WeeklySheetPhase.Failed, vm.state.value.phase)
        assertTrue("nothing stored: still new", WeeklySummaryLogic.showsDot(vm.state.value.summary))

        fail = false
        vm.retry()
        assertEquals(WeeklySheetPhase.Loading, vm.state.value.phase)
        advanceUntilIdle()
        assertEquals(2, posts)
        assertTrue(vm.state.value.phase is WeeklySheetPhase.Shown)
        assertFalse(WeeklySummaryLogic.showsDot(vm.state.value.summary))
    }

    @Test fun `GET errors, 403 and no AI key hide the button`() = runTest(dispatcher) {
        var get: () -> JSONObject = { throw AppError.Http(403, "Forbidden", "FORBIDDEN") }
        val vm = WeeklySummaryViewModel(get = { get() }, post = { error("no") }, role = "ADMIN", io = dispatcher)
        advanceUntilIdle()
        assertNull(vm.state.value.summary)

        get = { answer("NONE", available = false) }
        vm.load(); advanceUntilIdle()
        assertFalse(WeeklySummaryLogic.showsButton(vm.state.value.summary))

        get = { answer("NONE") }
        vm.load(); advanceUntilIdle()
        assertTrue("pull to refresh brings it back", WeeklySummaryLogic.showsButton(vm.state.value.summary))

        get = { throw AppError.Network("offline") }
        vm.load(); advanceUntilIdle()
        assertFalse(WeeklySummaryLogic.showsButton(vm.state.value.summary))
    }

    // ---- #1619 Tuần | Tháng ----

    private val week = WeeklySummaryPeriod.WEEK
    private val month = WeeklySummaryPeriod.MONTH

    /** A #1619 month answer (`period` MONTH) */
    private fun monthAnswer(status: String): JSONObject = answer(status).apply {
        getJSONObject("data").apply {
            put("period", "MONTH")
            put("range", JSONObject("""{"start":"2026-11-01","end":"2026-11-30"}"""))
            put("week", JSONObject("""{"start":"2026-11-01","end":"2026-11-30"}"""))
            put("nextStart", "2026-12-01")
            put("nextWeekStart", "2026-12-01")
        }
    }

    @Test fun `loads the week and the month, and asks the month with period=month`() = runTest(dispatcher) {
        val asked = mutableListOf<WeeklySummaryPeriod>()
        val vm = WeeklySummaryViewModel(
            get = { asked += it; if (it == month) monthAnswer("READY") else answer("READY") }, post = { error("no") },
            role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        assertEquals(setOf(week, month), asked.toSet())
        assertEquals(2, asked.size)
        assertTrue(vm.state.value.hasMonth)
        assertFalse(vm.state.value.showsDot)
        assertEquals(WeeklySummaryPeriod.MONTH, vm.state.value.month!!.period)
    }

    @Test fun `a new month shows the dot, opens on Thang and writes the month`() = runTest(dispatcher) {
        val posts = mutableListOf<WeeklySummaryPeriod>()
        val vm = WeeklySummaryViewModel(
            get = { if (it == month) monthAnswer("NONE") else answer("READY") },
            post = { posts += it; if (it == month) monthAnswer("READY") else answer("READY") },
            role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        assertTrue("the month is new", vm.state.value.showsDot)
        assertFalse("the week alone is opened", WeeklySummaryLogic.showsDot(vm.state.value.summary))

        vm.open()
        assertEquals(month, vm.state.value.tab)
        assertEquals(WeeklySheetPhase.Loading, vm.state.value.monthPhase)
        advanceUntilIdle()
        assertEquals(listOf(month), posts)
        val shown = vm.state.value.monthPhase as WeeklySheetPhase.Shown
        assertEquals(WeeklySummaryPeriod.MONTH, shown.summary.period)
        assertFalse("both opened: no dot", vm.state.value.showsDot)

        // Tuần: the stored week shows at once and is posted, as the week always was on open
        vm.select(week)
        assertEquals(week, vm.state.value.tab)
        assertTrue(vm.state.value.phase is WeeklySheetPhase.Shown)
        advanceUntilIdle()
        assertEquals(listOf(month, week), posts)

        // Back and forth: each tab was written once since the sheet opened
        vm.select(month); vm.select(week); advanceUntilIdle()
        assertEquals(listOf(month, week), posts)

        // Opening again starts on Tuần (the month is no longer new) and posts it again, like #1612
        vm.close(); vm.open(); advanceUntilIdle()
        assertEquals(week, vm.state.value.tab)
        assertEquals(listOf(month, week, week), posts)
    }

    @Test fun `both new opens on Thang, then Tuan writes the week when shown`() = runTest(dispatcher) {
        val posts = mutableListOf<WeeklySummaryPeriod>()
        val vm = WeeklySummaryViewModel(
            get = { if (it == month) monthAnswer("NONE") else answer("NONE") },
            post = { posts += it; if (it == month) monthAnswer("NO_ORDERS") else answer("READY") },
            role = "OUTLET_ADMIN", io = dispatcher,
        )
        advanceUntilIdle()
        assertTrue(vm.state.value.showsDot)
        vm.open()
        assertEquals("both new: the month first", month, vm.state.value.tab)
        advanceUntilIdle()
        val monthShown = vm.state.value.monthPhase as WeeklySheetPhase.Shown
        assertEquals("empty month", WeeklySummaryStatus.NO_ORDERS, monthShown.summary.status)
        assertTrue("the week is still new", vm.state.value.showsDot)

        vm.select(week)
        assertEquals(WeeklySheetPhase.Loading, vm.state.value.phase)
        advanceUntilIdle()
        assertEquals(listOf(month, week), posts)
        assertTrue(vm.state.value.phase is WeeklySheetPhase.Shown)
        assertFalse(vm.state.value.showsDot)
    }

    @Test fun `a month failure retries the month only, one write in flight per period`() = runTest(dispatcher) {
        var fail = true
        val posts = mutableListOf<WeeklySummaryPeriod>()
        val vm = WeeklySummaryViewModel(
            get = { if (it == month) monthAnswer("NONE") else answer("READY") },
            post = {
                posts += it
                if (it == month && fail) throw AppError.Http(502, "AI failed", "AI_SUMMARY_FAILED")
                if (it == month) monthAnswer("READY") else answer("READY")
            },
            role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        vm.open()
        // Taps while the month is being written do not start a second write
        vm.retry(); vm.select(week); vm.select(month)
        advanceUntilIdle()
        assertEquals(listOf(month, week), posts)
        assertEquals(WeeklySheetPhase.Failed, vm.state.value.monthPhase)
        assertTrue("the week is untouched", vm.state.value.phase is WeeklySheetPhase.Shown)
        assertTrue("nothing stored: still new", vm.state.value.showsDot)

        fail = false
        vm.retry()
        assertEquals(WeeklySheetPhase.Loading, vm.state.value.monthPhase)
        advanceUntilIdle()
        assertEquals(listOf(month, week, month), posts)
        assertTrue(vm.state.value.monthPhase is WeeklySheetPhase.Shown)
        assertFalse(vm.state.value.showsDot)
    }

    /** #1619 coordinator rule: an API without #1619 answers the week to `period=month`; the sheet stays the week sheet */
    @Test fun `an older API without months has no Thang tab, no month dot, the week as before`() = runTest(dispatcher) {
        val posts = mutableListOf<WeeklySummaryPeriod>()
        val vm = WeeklySummaryViewModel(
            get = { answer(if (it == month) "NONE" else "READY") },
            post = { posts += it; answer("READY") },
            role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        assertFalse(vm.state.value.hasMonth)
        assertFalse("the week is opened; the week answer to the month request counts for nothing", vm.state.value.showsDot)
        vm.open()
        assertEquals(week, vm.state.value.tab)
        vm.select(month)
        assertEquals("no Tháng tab to switch to", week, vm.state.value.tab)
        advanceUntilIdle()
        assertEquals(listOf(week), posts)
    }

    @Test fun `a failed month GET leaves the week alone`() = runTest(dispatcher) {
        val vm = WeeklySummaryViewModel(
            get = { if (it == month) throw AppError.Network("offline") else answer("NONE") },
            post = { answer("READY") }, role = "MERCHANT", io = dispatcher,
        )
        advanceUntilIdle()
        assertTrue(WeeklySummaryLogic.showsButton(vm.state.value.summary))
        assertFalse(vm.state.value.hasMonth)
        assertTrue(vm.state.value.showsDot)
        vm.open()
        assertEquals(week, vm.state.value.tab)
    }
}
