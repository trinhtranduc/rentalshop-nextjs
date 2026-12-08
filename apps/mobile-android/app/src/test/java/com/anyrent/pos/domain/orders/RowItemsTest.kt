package com.anyrent.pos.domain.orders

import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.repository.todayWorkFromJson
import com.anyrent.pos.domain.calendar.CalendarDayFilter
import com.anyrent.pos.domain.calendar.CalendarDayOrder
import com.anyrent.pos.domain.calendar.CalendarDayRow
import com.anyrent.pos.domain.calendar.CalendarLogic
import com.anyrent.pos.domain.calendar.CalendarRowKind
import com.anyrent.pos.domain.calendar.CalendarRowState
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic
import com.anyrent.pos.ui.orders.v2.WorkKind
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** #1740: "N món" on order rows, real times, quick actions, Lịch thuê filters and week (iOS OrderRowItemsTests) */
class RowItemsTest {
    private val vietnam = ZoneId.of("Asia/Ho_Chi_Minh")
    private val utc = ZoneId.of("UTC")

    private fun listOrder(status: String = "RESERVED", pickedUpAt: String? = null, returnedAt: String? = null): OrderSummary {
        val api = ApiClient(baseUrl = "https://example.test", tokenProvider = { "token" }, onUnauthorized = {}, client = OkHttpClient(), appVersion = "1.0.0")
        val picked = pickedUpAt?.let { ""","pickedUpAt":"$it"""" }.orEmpty()
        val returned = returnedAt?.let { ""","returnedAt":"$it"""" }.orEmpty()
        val order = """{"id":7,"orderNumber":"902311","orderType":"RENT","status":"$status","createdAt":"2026-12-03T03:00:00.000Z",
            "pickupPlanAt":"2026-12-09T17:00:00.000Z","returnPlanAt":"2026-12-11T17:00:00.000Z"$picked$returned,"customerName":"Thảo",
            "totalAmount":3600000,"orderItems":[
              {"id":1,"quantity":1,"unitPrice":1,"totalPrice":1,"productId":4,"productName":"Áo cưới xoè ren","notes":"  Size S\n nới eo 2 cm "},
              {"id":2,"quantity":2,"unitPrice":1,"totalPrice":2,"productId":9,"productName":"Vương miện","notes":"   "},
              {"id":3,"quantity":1,"unitPrice":1,"totalPrice":1,"productId":5,"product":{"name":"Giày"},"notes":null}]}"""
        return api.parseOrdersPage(JSONObject("""{"success":true,"data":{"orders":[$order]}}""")).items.single()
    }

    @Test
    fun `list order items keep notes on one line`() {
        assertEquals(
            listOf(
                RowItem("Áo cưới xoè ren", 1, "Size S · nới eo 2 cm"),
                RowItem("Vương miện", 2, null),
                // a null note is no note (org.json optString would read "null"); the nested product name is used
                RowItem("Giày", 1, null),
            ),
            listOrder().rowItems,
        )
    }

    @Test
    fun `chip shows only with items and names never blank`() {
        assertFalse(RowItemsLogic.showsChip(0))
        assertTrue(RowItemsLogic.showsChip(2))
        assertEquals("—", RowItemsLogic.name("  "))
        assertEquals("—", RowItemsLogic.name(null))
        assertNull(RowItemsLogic.note(" \n \r\n "))
        assertEquals("a · b", RowItemsLogic.note("a\r\nb"))
        assertEquals(listOf(RowItem("—", 1, null)), RowItemsLogic.fromJson(JSONArray("""[{"quantity":0}]""")))
    }

    @Test
    fun `work row items decode notes and skip nameless lines`() {
        val work = todayWorkFromJson(
            JSONObject(
                """{"pickupsToday":{"count":1,"orders":[{"id":3,"orderNumber":"903377","customerName":"Ngọc","isReadyToDeliver":false,
                "totalAmount":2150000,"amountDue":1500000,"refundDue":0,"lateDays":0,"items":[
                {"name":"Áo dài trắng nữ sinh","quantity":1,"notes":"Size M · lên lai 3 cm"},
                {"name":"Áo cưới xoè ren","quantity":1,"notes":null},
                {"name":null,"quantity":1,"notes":"x"}]}]}}""",
            ),
        )
        assertEquals(
            listOf(RowItem("Áo dài trắng nữ sinh", 1, "Size M · lên lai 3 cm"), RowItem("Áo cưới xoè ren", 1, null)),
            work.pickupsToday.single().itemLines,
        )
    }

    @Test
    fun `calendar order items from by-date and operations`() {
        val byDate = CalendarLogic.dayOrdersFromJson(
            JSONObject("""{"orders":[{"id":1,"orderNumber":"1","status":"PICKUPED","orderType":"RENT","totalAmount":1,"pickedUpAt":"2026-12-07T02:15:00.000Z","orderItems":[{"productName":"Vest","quantity":1,"notes":"Size L"}]}]}"""),
        ).single()
        val operations = CalendarLogic.dayOrdersFromJson(
            JSONObject("""{"orders":[{"id":2,"orderNumber":"2","totalAmount":1,"items":[{"name":"Giày","quantity":2,"notes":"Size 37"}]}]}"""),
        ).single()
        assertEquals(listOf(RowItem("Vest", 1, "Size L")), byDate.items)
        assertEquals(listOf(RowItem("Giày", 2, "Size 37")), operations.items)
        assertEquals(Instant.parse("2026-12-07T02:15:00Z"), byDate.pickedUpAt)
        assertNull(operations.pickedUpAt)
    }

    @Test
    fun `date chips show real times once done`() {
        for (zone in listOf(vietnam, utc)) {
            // Planned days are Vietnam days whatever the device zone
            assertEquals(listOf("10/12/26", "12/12/26"), OrdersBoardLogic.dateChips(listOrder(), null, zone = vietnam).map { it.date })
        }
        val done = listOrder("RETURNED", pickedUpAt = "2026-12-10T07:30:00.000Z", returnedAt = "2026-12-13T03:20:00.000Z")
        assertEquals(listOf("10/12/26 14:30", "13/12/26 10:20"), OrdersBoardLogic.dateChips(done, null, zone = vietnam).map { it.date })
        assertEquals(listOf(false, true), OrdersBoardLogic.dateChips(done, com.anyrent.pos.ui.orders.v2.SortDate.RETURN, zone = vietnam).map { it.bold })
    }

    @Test
    fun `quick action per work kind`() {
        assertEquals(RowQuickAction.HAND_OVER, OrdersBoardLogic.quickAction(WorkKind.HAND_OVER))
        assertEquals(RowQuickAction.TAKE_RETURN, OrdersBoardLogic.quickAction(WorkKind.TAKE_BACK))
        assertNull(OrdersBoardLogic.quickAction(WorkKind.COLLECT))
        assertEquals(DetailPrimary.TAKE_RETURN, RowQuickAction.TAKE_RETURN.primary)
        assertEquals(DetailPrimary.HAND_OVER, RowQuickAction.HAND_OVER.primary)
    }

    @Test
    fun `work chips ready toggle`() {
        val notReady = TodayWorkRow(id = 1, orderNumber = "1", pickupPlanAt = Instant.parse("2026-12-07T02:00:00Z"))
        val ready = TodayWorkRow(id = 2, orderNumber = "2", isReadyToDeliver = true)
        // Without orders.update: as before, "Chưa soạn đồ" not tappable and nothing when ready
        assertNull(OrdersBoardLogic.workChips(notReady, WorkKind.HAND_OVER).last().readyToggle)
        assertTrue(OrdersBoardLogic.workChips(ready, WorkKind.HAND_OVER).isEmpty())
        // With it: "Chưa soạn đồ" taps to ready, "Sẵn sàng giao" taps back
        assertEquals(false, OrdersBoardLogic.workChips(notReady, WorkKind.HAND_OVER, canToggleReady = true).last().readyToggle)
        val readyChip = OrdersBoardLogic.workChips(ready, WorkKind.HAND_OVER, canToggleReady = true).last()
        assertEquals(OrdersBoardLogic.WorkChipKind.READY, readyChip.kind)
        assertEquals(true, readyChip.readyToggle)
        // The value just tapped wins until the list reloads
        assertEquals(true, OrdersBoardLogic.workChips(notReady, WorkKind.HAND_OVER, canToggleReady = true, ready = true).last().readyToggle)
        // Never on a return
        assertTrue(OrdersBoardLogic.workChips(TodayWorkRow(id = 3, orderNumber = "3"), WorkKind.TAKE_BACK, canToggleReady = true).isEmpty())
    }

    private var nextId = 1

    private fun dayRow(
        kind: CalendarRowKind, status: String?, ready: Boolean? = null, type: String = "RENT", pickedUpAt: String? = null,
    ) = CalendarDayRow(
        kind,
        CalendarDayOrder(
            id = nextId++, orderNumber = "1", customerName = "A", status = status, orderType = type, totalAmount = 1.0,
            itemsSummary = "", pickupPlanAt = Instant.parse("2026-12-06T17:00:00Z"), isReadyToDeliver = ready,
            pickedUpAt = pickedUpAt?.let(Instant::parse),
        ),
        0,
    )

    @Test
    fun `calendar row state`() {
        assertEquals(CalendarRowState.Action(RowQuickAction.HAND_OVER), CalendarLogic.rowState(dayRow(CalendarRowKind.HAND_OVER, "RESERVED")))
        assertEquals(CalendarRowState.HandedOver, CalendarLogic.rowState(dayRow(CalendarRowKind.HAND_OVER, "PICKUPED")))
        assertEquals(CalendarRowState.Action(RowQuickAction.TAKE_RETURN), CalendarLogic.rowState(dayRow(CalendarRowKind.TAKE_BACK, "PICKUPED")))
        assertEquals(CalendarRowState.Returned, CalendarLogic.rowState(dayRow(CalendarRowKind.TAKE_BACK, "RETURNED")))
        assertEquals(CalendarRowState.Tag, CalendarLogic.rowState(dayRow(CalendarRowKind.HAND_OVER, "CANCELLED")))
        assertEquals(CalendarRowState.Tag, CalendarLogic.rowState(dayRow(CalendarRowKind.HAND_OVER, null)))
        assertEquals(CalendarRowState.Tag, CalendarLogic.rowState(dayRow(CalendarRowKind.HAND_OVER, "RESERVED", type = "SALE")))
    }

    @Test
    fun `calendar chips of a handed-over row show the real time and no ready chip`() {
        for (zone in listOf(vietnam)) {
            val done = dayRow(CalendarRowKind.HAND_OVER, "PICKUPED", ready = true, pickedUpAt = "2026-12-07T02:15:00Z")
            assertEquals(listOf("07/12/26 09:15"), CalendarLogic.rowChips(done, canToggleReady = true, zone = zone).map { it.date })
            val open = CalendarLogic.rowChips(dayRow(CalendarRowKind.HAND_OVER, "RESERVED"), canToggleReady = true, zone = zone)
            assertEquals(listOf(CalendarLogic.RowChipKind.PICKUP, CalendarLogic.RowChipKind.NOT_PREPARED), open.map { it.kind })
            assertEquals(listOf(false, true), open.map { it.tappable })
            assertEquals("07/12/26", open[0].date)
            // Without orders.update the ready chip is still shown, not tappable
            assertEquals(listOf(false, false), CalendarLogic.rowChips(dayRow(CalendarRowKind.HAND_OVER, "RESERVED"), zone = zone).map { it.tappable })
            assertEquals(1, CalendarLogic.rowChips(dayRow(CalendarRowKind.HAND_OVER, "CANCELLED"), canToggleReady = true, zone = zone).size)
        }
    }

    @Test
    fun `calendar filter counts`() {
        val rows = listOf(
            dayRow(CalendarRowKind.HAND_OVER, "RESERVED"),
            dayRow(CalendarRowKind.HAND_OVER, "RESERVED", ready = true),
            dayRow(CalendarRowKind.HAND_OVER, "PICKUPED"),
            dayRow(CalendarRowKind.TAKE_BACK, "PICKUPED"),
            dayRow(CalendarRowKind.HAND_OVER, "CANCELLED"),
        )
        val counts = CalendarLogic.filterCounts(rows)
        assertEquals(5, counts[CalendarDayFilter.ALL])
        assertEquals(4, counts[CalendarDayFilter.HAND_OVER])
        assertEquals(1, counts[CalendarDayFilter.TAKE_BACK])
        assertEquals(1, counts[CalendarDayFilter.NOT_PREPARED])
        assertEquals(listOf(rows[0]), CalendarLogic.filter(rows, CalendarDayFilter.NOT_PREPARED))
    }

    @Test
    fun `week of a day starts on Monday`() {
        assertEquals(
            listOf("2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"),
            CalendarLogic.weekKeys("2026-12-08"),
        )
        assertEquals("2026-12-07", CalendarLogic.weekKeys("2026-12-13").first()) // Sunday ends the week
        val grid = CalendarLogic.weekGrid("2026-12-31", "2026-12-31")
        assertEquals(listOf(28, 29, 30, 31, 1, 2, 3), grid.map { it.day })
        assertTrue(grid.all { it.inMonth }) // every day of the week row is tappable
        assertEquals(listOf("2026-12-31"), grid.filter { it.isToday }.map { it.key })
        assertEquals("2026-12-15", CalendarLogic.shift("2026-12-08", 7))
        assertEquals("2026-11-24", CalendarLogic.shift("2026-12-01", -7))
    }

    @Test
    fun `week title`() {
        val days = listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
        assertEquals("T2 07 – CN 13/12/2026", CalendarLogic.weekTitle("2026-12-08", days))
        assertEquals("T2 30/11 – CN 06/12/2026", CalendarLogic.weekTitle("2026-12-02", days))
        assertEquals("T2 28/12/2026 – CN 03/01/2027", CalendarLogic.weekTitle("2026-12-31", days))
    }

    @Test
    fun `expansion toggles by order id and saves the open ones`() {
        val expansion = com.anyrent.pos.ui.orders.v2.RowItemsExpansion()
        assertFalse(expansion.isOpen(7))
        expansion.toggle(7)
        assertTrue(expansion.isOpen(7))
        assertFalse(expansion.isOpen(8))
        expansion.toggle(9)
        assertEquals(listOf(7, 9), expansion.openIds)
        assertTrue(com.anyrent.pos.ui.orders.v2.RowItemsExpansion(expansion.openIds).isOpen(9))
        expansion.toggle(7)
        assertFalse(expansion.isOpen(7))
        assertEquals(listOf(9), expansion.openIds)
    }
}
