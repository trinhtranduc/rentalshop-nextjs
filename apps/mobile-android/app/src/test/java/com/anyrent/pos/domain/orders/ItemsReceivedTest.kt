package com.anyrent.pos.domain.orders

import com.anyrent.pos.R
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.repository.todayWorkFromJson
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.domain.overview.OverviewLinks
import com.anyrent.pos.domain.overview.RentedOutLogic
import com.anyrent.pos.ui.orders.v2.OrderDetailSource
import com.anyrent.pos.ui.orders.v2.OrderDetailV2ViewModel
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic.WorkChip
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic.WorkChipKind
import com.anyrent.pos.ui.orders.v2.OrdersHomeLogic
import com.anyrent.pos.ui.orders.v2.OrderStateTag
import com.anyrent.pos.ui.orders.v2.OrdersRow
import com.anyrent.pos.ui.orders.v2.RentOrdersFilter
import com.anyrent.pos.ui.orders.v2.SectionKind
import com.anyrent.pos.ui.orders.v2.WorkKind
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** #1744 "Nhận đồ, trả sau" (iOS ItemsReceivedTests): parsing, lateness, Việc cần làm group, return sheet, detail */
@OptIn(ExperimentalCoroutinesApi::class)
class ItemsReceivedTest {
    private val vn = ZoneId.of("Asia/Ho_Chi_Minh")
    private val dispatcher = StandardTestDispatcher()

    /** 14:00 on 03/12 in Vietnam */
    private val receivedAt = "2026-12-03T07:00:00.000Z"

    /** 10:00 on 09/12 in Vietnam: the planned return (05/12) is 4 days ago */
    private val now = Instant.parse("2026-12-09T03:00:00Z")

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private fun summary(status: String = "PICKUPED", itemsReceivedAt: String? = receivedAt, type: String = "RENT") = OrderSummary(
        id = 7, orderNumber = "902311", orderType = type, status = status, totalAmount = 100.0,
        depositAmount = 0.0, customerName = "Thảo", customerPhone = null,
        pickupPlanAt = "2026-12-01T03:00:00.000Z", returnPlanAt = "2026-12-05T03:00:00.000Z",
        createdAt = "2026-11-28T03:00:00.000Z", notes = null, pickedUpAt = "2026-12-01T03:00:00.000Z",
        itemsReceivedAt = itemsReceivedAt, itemsReceivedByName = "Lan", itemsComplete = false,
    )

    // --- Parsing (org.json nulls) ---

    private fun parsed(extra: String): OrderSummary {
        val api = ApiClient(baseUrl = "https://example.test", tokenProvider = { "token" }, onUnauthorized = {}, client = OkHttpClient(), appVersion = "1.0.0")
        val order = """{"id":7,"orderNumber":"902311","orderType":"RENT","status":"PICKUPED","createdAt":"2026-12-03T03:00:00.000Z",
            "pickupPlanAt":"2026-12-01T03:00:00.000Z","returnPlanAt":"2026-12-05T03:00:00.000Z","totalAmount":100$extra}"""
        return api.parseOrdersPage(JSONObject("""{"success":true,"data":{"orders":[$order]}}""")).items.single()
    }

    @Test
    fun `an old answer without the keys is not received`() {
        val order = parsed("")
        assertNull(order.itemsReceivedAt)
        assertNull(order.itemsReceivedByName)
        assertNull(order.itemsComplete)
        assertFalse(order.itemsReceived)
    }

    @Test
    fun `JSON nulls are not received and never the text null`() {
        val order = parsed(""","itemsReceivedAt":null,"itemsReceivedByName":null,"itemsComplete":null""")
        assertNull(order.itemsReceivedAt)
        assertNull(order.itemsReceivedByName)
        assertNull(order.itemsComplete)
        assertFalse(order.itemsReceived)
    }

    @Test
    fun `received order fields are read`() {
        val order = parsed(""","itemsReceivedAt":"$receivedAt","itemsReceivedByName":" Lan ","itemsComplete":false""")
        assertEquals(receivedAt, order.itemsReceivedAt)
        assertEquals("Lan", order.itemsReceivedByName)
        assertEquals(false, order.itemsComplete)
        assertTrue(order.itemsReceived)
    }

    @Test
    fun `only a picked-up rental with a receive time is received`() {
        assertTrue(summary().itemsReceived)
        assertFalse(summary(itemsReceivedAt = null).itemsReceived)
        assertFalse(summary(status = "RETURNED").itemsReceived)
        assertFalse(summary(type = "SALE").itemsReceived)
        assertTrue(ItemsReceivedLogic.isReceived("RENT", "PICKED_UP", receivedAt))
    }

    // --- Lateness ---

    @Test
    fun `a received order is never late`() {
        val ret = Instant.parse("2026-12-05T03:00:00Z")
        assertEquals(4, OrdersHomeLogic.lateDays("RENT", "PICKUPED", null, ret, now, vn))
        assertEquals(0, OrdersHomeLogic.lateDays("RENT", "PICKUPED", null, ret, now, vn, itemsReceivedAt = receivedAt))
        assertEquals(listOf(0, 4), OrdersHomeLogic.orderRows(listOf(summary(), summary(itemsReceivedAt = null)), now, vn).map { it.lateDays })
        assertFalse(RentedOutLogic.isLate(summary(), now, vn))
        assertTrue(RentedOutLogic.isLate(summary(itemsReceivedAt = null), now, vn))
    }

    @Test
    fun `overview late list skips received orders without cutting the scan`() {
        val late = summary(itemsReceivedAt = null).copy(id = 2)
        val notLate = summary(itemsReceivedAt = null).copy(id = 3, returnPlanAt = "2026-12-12T03:00:00.000Z")
        val (rows, more) = OverviewLinks.latePage(listOf(summary().copy(id = 1), late), hasMore = true, now = now, zone = vn)
        assertEquals(listOf(2), rows.map { it.id })
        assertTrue(more)
        val (cutRows, cutMore) = OverviewLinks.latePage(listOf(summary().copy(id = 1), late, notLate), hasMore = true, now = now, zone = vn)
        assertEquals(listOf(2), cutRows.map { it.id })
        assertFalse(cutMore)
    }

    // --- Việc cần làm ---

    private fun workRow(id: Int, extra: String = "", lateDays: Int = 0) = """
        {"id":$id,"orderNumber":"90231$id","customerName":"Lan","pickupPlanAt":"2026-12-01T03:00:00.000Z",
         "returnPlanAt":"2026-12-05T03:00:00.000Z","isReadyToDeliver":false,"productNames":"Áo dài","totalAmount":800000,
         "amountDue":0,"refundDue":200000,"lateDays":$lateDays$extra}
    """.trimIndent()

    private val withGroup = """
        {"pickupsToday":{"count":1,"orders":[${workRow(1)}]},"returnsToday":{"count":0,"orders":[]},
         "overdueReturns":{"count":1,"orders":[${workRow(2, lateDays = 2)}]},"noShows":{"count":0,"orders":[]},
         "itemsReceived":{"count":2,"orders":[
           ${workRow(3, ""","itemsReceivedAt":"$receivedAt","itemsReceivedByName":"Lan","itemsComplete":false,"returnNotes":" Thiếu khăn voan """")},
           ${workRow(4, ""","itemsReceivedAt":"$receivedAt","itemsReceivedByName":null,"itemsComplete":null,"returnNotes":null""")}]}}
    """.trimIndent()

    @Test
    fun `received group comes after late and is not in the badge`() {
        val work = todayWorkFromJson(JSONObject(withGroup))
        val sections = OrdersHomeLogic.todaySections(work)
        assertEquals(listOf(SectionKind.LATE, SectionKind.RECEIVED, SectionKind.TODAY), sections.map { it.kind })
        assertEquals(listOf(3, 4), sections[1].rows.map { it.orderId })
        assertTrue(sections[1].rows.all { (it as OrdersRow.Work).kind == WorkKind.SETTLE })
        // late 1 + today 1; the received orders wait for money, they are not late or due
        assertEquals(2, OrdersBoardLogic.badgeCount(sections))
    }

    @Test
    fun `received rows parse nulls by hand`() {
        val rows = todayWorkFromJson(JSONObject(withGroup)).itemsReceived
        assertEquals(Instant.parse(receivedAt), rows[0].itemsReceivedAt)
        assertEquals("Lan", rows[0].itemsReceivedByName)
        assertEquals(false, rows[0].itemsComplete)
        assertEquals("Thiếu khăn voan", rows[0].returnNotes)
        assertNull(rows[1].itemsReceivedByName)
        assertNull(rows[1].itemsComplete)
        assertNull(rows[1].returnNotes)
        // an API from before #1744 has no group
        val old = todayWorkFromJson(JSONObject("""{"pickupsToday":{"count":1,"orders":[${workRow(1)}]}}"""))
        assertTrue(old.itemsReceived.isEmpty())
        assertEquals(listOf(SectionKind.TODAY), OrdersHomeLogic.todaySections(old).map { it.kind })
    }

    @Test
    fun `received row shows the state, who and when, and a Hoan tien button`() {
        val rows = todayWorkFromJson(JSONObject(withGroup)).itemsReceived
        assertEquals(
            listOf(WorkChip(WorkChipKind.RECEIVED_STATE, label = "Thiếu khăn voan", missing = true), WorkChip(WorkChipKind.RECEIVED_BY, label = "Lan · 03/12/26")),
            OrdersBoardLogic.workChips(rows[0], WorkKind.SETTLE, zone = vn),
        )
        // complete unknown (null) reads "Đủ đồ"; no name: the day alone
        assertEquals(
            listOf(WorkChip(WorkChipKind.RECEIVED_STATE), WorkChip(WorkChipKind.RECEIVED_BY, label = "03/12/26")),
            OrdersBoardLogic.workChips(rows[1], WorkKind.SETTLE, zone = vn),
        )
        assertEquals(RowQuickAction.SETTLE, OrdersBoardLogic.quickAction(WorkKind.SETTLE))
        // the row button opens the return sheet, which settles
        assertEquals(DetailPrimary.TAKE_RETURN, RowQuickAction.SETTLE.primary)
        assertEquals(200000.0, OrdersBoardLogic.settleGiveBack(rows[0], WorkKind.SETTLE)!!, 0.0)
        assertNull(OrdersBoardLogic.settleGiveBack(rows[0], WorkKind.TAKE_BACK))
    }

    @Test
    fun `settle button refunds, collects, or just says Hoan tien`() {
        // owner 09/12 (mockup "refundword"): the shop gives back -> "Hoàn tiền N"; the customer pays more -> "Thu tiền N"
        assertEquals(SettleButton(SettleKind.REFUND, 200000.0), ItemsReceivedLogic.settleButton(refund = 200000.0, collect = 0.0))
        assertEquals(SettleButton(SettleKind.COLLECT, 150000.0), ItemsReceivedLogic.settleButton(refund = 0.0, collect = 150000.0))
        // nothing moves -> "Hoàn tiền" without an amount
        assertEquals(SettleButton(SettleKind.REFUND, null), ItemsReceivedLogic.settleButton(refund = 0.0, collect = 0.0))
        // the detail asks the same rule as the money block ("Khi hoàn tiền: trả khách" / "Khi thu tiền: thu thêm")
        val giveBack = OrderDetailLogic.returnMoney(0.0, 0.0, 500000.0, emptyList(), 0.0, 100.0)
        assertEquals(SettleButton(SettleKind.REFUND, 500000.0), ItemsReceivedLogic.settleButton(giveBack.refund, giveBack.collect))
        val collect = OrderDetailLogic.returnMoney(0.0, 80000.0, 0.0, emptyList(), 0.0, 100.0)
        assertEquals(SettleButton(SettleKind.COLLECT, 80000.0), ItemsReceivedLogic.settleButton(collect.refund, collect.collect))
    }

    @Test
    fun `received row says Thu tien only when the customer pays more`() {
        val row = TodayWorkRow(id = 1, orderNumber = "902311", itemsReceivedAt = Instant.parse(receivedAt))
        assertFalse(OrdersBoardLogic.settleCollects(row.copy(refundDue = 200000.0), WorkKind.SETTLE))
        assertFalse(OrdersBoardLogic.settleCollects(row, WorkKind.SETTLE))
        assertTrue(OrdersBoardLogic.settleCollects(row.copy(amountDue = 150000.0), WorkKind.SETTLE))
        // a take-back row with money due keeps its own words
        assertFalse(OrdersBoardLogic.settleCollects(row.copy(amountDue = 150000.0), WorkKind.TAKE_BACK))
    }

    @Test
    fun `received tag asks the API for itemsReceived (the chip became a Tinh trang tag, #1751)`() {
        val query = OrdersBoardLogic.rentQuery(RentOrdersFilter(state = OrderStateTag.RECEIVED))
        assertEquals("PICKUPED", query.status)
        assertEquals(true, query.itemsReceived)
        assertNull(OrdersBoardLogic.rentQuery(RentOrdersFilter(status = "PICKUPED")).itemsReceived)
    }

    // --- Return sheet ---

    @Test
    fun `later button needs the tick or a note`() {
        assertTrue(ItemsReceivedLogic.canReceive(true, ""))
        assertFalse(ItemsReceivedLogic.canReceive(false, ""))
        assertFalse(ItemsReceivedLogic.canReceive(false, "   "))
        assertTrue(ItemsReceivedLogic.canReceive(false, "Thiếu khăn"))
    }

    @Test
    fun `state and by lines`() {
        assertEquals("Đủ đồ", ItemsReceivedLogic.state(true, " ", "Đủ đồ", "Thiếu đồ"))
        assertEquals("Đủ đồ · Bẩn vạt váy", ItemsReceivedLogic.state(null, "Bẩn vạt váy ", "Đủ đồ", "Thiếu đồ"))
        assertEquals("Thiếu đồ · Thiếu khăn", ItemsReceivedLogic.state(false, "Thiếu khăn", "Đủ đồ", "Thiếu đồ"))
        val at = Instant.parse(receivedAt)
        assertEquals("Lan · 03/12/26 14:00", ItemsReceivedLogic.byLine(" Lan ", at, zone = vn))
        assertEquals("Lan · 03/12/26", ItemsReceivedLogic.byLine("Lan", at, withTime = false, zone = vn))
        assertEquals("03/12/26 14:00", ItemsReceivedLogic.byLine(null, at, zone = vn))
        assertNull(ItemsReceivedLogic.byLine("Lan", null, zone = vn))
    }

    @Test
    fun `receive body sends the surcharge only when it changed`() {
        val changed = ItemsReceivedLogic.receiveBody(false, " Thiếu khăn ", 50000.0, 0.0, 0.0)
        assertEquals(true, changed.getBoolean("itemsReceived"))
        assertEquals(false, changed.getBoolean("itemsComplete"))
        assertEquals("Thiếu khăn", changed.getString("returnNotes"))
        assertEquals(0.0, changed.getDouble("lateFee"), 0.0)
        assertEquals(50000.0, changed.getDouble("damageFee"), 0.0)
        val same = ItemsReceivedLogic.receiveBody(true, "", 30000.0, 10000.0, 20000.0)
        assertEquals(setOf("itemsReceived", "itemsComplete", "returnNotes"), same.keys().asSequence().toSet())
    }

    @Test
    fun `typed note is saved only when it changed`() {
        assertNull(ItemsReceivedLogic.noteToSave("  ", null))
        assertEquals("Bẩn", ItemsReceivedLogic.noteToSave(" Bẩn ", null))
        assertNull(ItemsReceivedLogic.noteToSave("Bẩn", "Bẩn "))
        assertEquals("Bẩn váy", ItemsReceivedLogic.noteToSave("Bẩn váy", "Bẩn"))
    }

    @Test
    fun `missing note error has its message`() {
        assertEquals(R.string.api_error_return_note_required, ApiErrorMessages.stringId("RETURN_NOTE_REQUIRED"))
    }

    // --- Detail ---

    @Test
    fun `received order cannot be cancelled and still settles`() {
        val received = OrderDetailLogic.actions("RENT", "PICKUPED", canManageOrders = true, canDeleteCancelled = true, itemsReceived = true)
        assertFalse(received.canCancel)
        assertEquals(DetailPrimary.TAKE_RETURN, received.primary)
        assertTrue(OrderDetailLogic.actions("RENT", "PICKUPED", canManageOrders = true, canDeleteCancelled = true).canCancel)
    }

    @Test
    fun `third step is Da nhan do and there is no return-today note`() {
        val steps = OrderDetailHeader.steps(summary(), zone = vn)
        assertEquals(OrderDetailHeader.StepTitle.ITEMS_RECEIVED, steps[2].title)
        assertTrue(steps[2].done)
        assertTrue(steps[2].itemsReceived)
        assertEquals(OrderDetailHeader.dayTimeLabel(receivedAt, vn), steps[2].day)
        val returnToday = summary().copy(returnPlanAt = "2026-12-09T05:00:00.000Z")
        assertNull(OrderDetailHeader.note(returnToday, now, vn).due)
        assertEquals(OrderDetailHeader.Due.ReturnToday, OrderDetailHeader.note(returnToday.copy(itemsReceivedAt = null), now, vn).due)
        assertEquals(OrderDetailHeader.StepTitle.RETURN, OrderDetailHeader.steps(summary(itemsReceivedAt = null), zone = vn)[2].title)
    }

    // --- View model (requests) ---

    @Test
    fun `receive items sends one update and keeps the order picked up`() = runTest(dispatcher) {
        val source = RecordingSource()
        val vm = OrderDetailV2ViewModel(7, source)
        advanceUntilIdle()
        var done: Boolean? = null
        vm.receiveItems(complete = false, note = "Thiếu khăn", surcharge = 50000.0) { done = it }
        advanceUntilIdle()
        assertEquals(true, done)
        assertEquals(1, source.writes.size)
        val body = JSONObject(source.writes.single().removePrefix("receive:"))
        assertEquals(true, body.getBoolean("itemsReceived"))
        assertEquals(false, body.getBoolean("itemsComplete"))
        assertEquals("Thiếu khăn", body.getString("returnNotes"))
        assertEquals(50000.0, body.getDouble("damageFee"), 0.0)
    }

    @Test
    fun `return saves a new note before RETURNED`() = runTest(dispatcher) {
        val source = RecordingSource(savedNote = "Bẩn")
        val vm = OrderDetailV2ViewModel(7, source)
        advanceUntilIdle()
        vm.takeReturn(lateFee = 0.0, damageFee = 0.0, note = "Bẩn vạt váy", onError = {}) {}
        advanceUntilIdle()
        assertEquals(listOf("note:Bẩn vạt váy", "status:RETURNED"), source.writes)
    }

    @Test
    fun `return with the same or no note sends only RETURNED`() = runTest(dispatcher) {
        val source = RecordingSource(savedNote = "Bẩn")
        val vm = OrderDetailV2ViewModel(7, source)
        advanceUntilIdle()
        vm.takeReturn(lateFee = 0.0, damageFee = 0.0, note = " Bẩn ", onError = {}) {}
        advanceUntilIdle()
        assertEquals(listOf("status:RETURNED"), source.writes)
    }

    private class RecordingSource(private val savedNote: String? = null) : OrderDetailSource {
        val writes = mutableListOf<String>()

        override suspend fun load(id: Int): Result<OrderDetail> = Result.success(
            OrderDetail(
                summary = OrderSummary(
                    id = id, orderNumber = "902311", orderType = "RENT", status = "PICKUPED",
                    totalAmount = 100.0, depositAmount = 0.0, customerName = null, customerPhone = null,
                    pickupPlanAt = null, returnPlanAt = null, createdAt = null, notes = null,
                ),
                items = emptyList(),
                customerId = null,
                payments = emptyList(),
                lateFee = 0.0,
                damageFee = 0.0,
                returnNotes = savedNote,
            ),
        )

        override suspend fun changeStatus(id: Int, status: String): Result<Unit> {
            writes += "status:$status"
            return Result.success(Unit)
        }

        override suspend fun handOver(id: Int, fields: HandOverFields): Result<Unit> = Result.success(Unit)

        override suspend fun saveFees(id: Int, lateFee: Double, damageFee: Double): Result<Unit> {
            writes += "fees:$lateFee:$damageFee"
            return Result.success(Unit)
        }

        override suspend fun saveReturnNote(id: Int, note: String): Result<Unit> {
            writes += "note:$note"
            return Result.success(Unit)
        }

        override suspend fun receiveItems(id: Int, body: JSONObject): Result<Unit> {
            writes += "receive:$body"
            return Result.success(Unit)
        }

        override suspend fun setReadyToDeliver(id: Int, ready: Boolean) = Result.success(Unit)

        override suspend fun saveNotes(
            id: Int,
            notes: String,
            original: List<String>,
            kept: List<String>,
            newImages: List<ByteArray>,
        ) = Result.success(Unit)
    }
}
