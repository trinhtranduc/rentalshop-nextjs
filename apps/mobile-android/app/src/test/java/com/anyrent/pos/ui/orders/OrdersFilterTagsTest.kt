package com.anyrent.pos.ui.orders

import com.anyrent.pos.R
import com.anyrent.pos.data.ApiClient.PageResult
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.domain.orders.TodayWork
import com.anyrent.pos.domain.orders.TodayWorkRepository
import com.anyrent.pos.ui.orders.v2.ChipStatuses
import com.anyrent.pos.ui.orders.v2.DateRangeChoice
import com.anyrent.pos.ui.orders.v2.OrderStateTag
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic
import com.anyrent.pos.ui.orders.v2.OrdersHomeViewModel
import com.anyrent.pos.ui.orders.v2.OrdersPageLoader
import com.anyrent.pos.ui.orders.v2.OrdersQuery
import com.anyrent.pos.ui.orders.v2.OrdersSegment
import com.anyrent.pos.ui.orders.v2.RentOrdersFilter
import com.anyrent.pos.ui.orders.v2.StateQuery
import com.anyrent.pos.ui.orders.v2.stateLabel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** #1751 Lọc & sắp xếp: Tình trạng tags (spec 4–7, 9–11, 14–16 of .agent/changes/1751-orders-filter-tags/spec.md; iOS OrdersFilterTagsTests) */
@OptIn(ExperimentalCoroutinesApi::class)
class OrdersFilterTagsTest {
    private val dispatcher = StandardTestDispatcher()
    private val vietnam = ZoneId.of("Asia/Ho_Chi_Minh")
    private val utc = ZoneId.of("UTC")
    private val now = Instant.parse("2026-12-09T03:00:00Z")

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private fun filter(status: String? = null, state: OrderStateTag) = RentOrdersFilter(status = status, state = state)

    @Test
    fun `tags in mockup order, default all, chip row without Da nhan do`() {
        assertEquals(listOf(OrderStateTag.ALL, OrderStateTag.READY, OrderStateTag.RECEIVED), OrderStateTag.entries)
        assertEquals(OrderStateTag.ALL, RentOrdersFilter().state)
        assertEquals(listOf(null, "RESERVED", "PICKUPED", "RETURNED", "CANCELLED"), ChipStatuses)
        assertNull(stateLabel(OrderStateTag.ALL))
        assertEquals(R.string.orders_v2_state_ready, stateLabel(OrderStateTag.READY))
        assertEquals(R.string.orders_v2_state_received, stateLabel(OrderStateTag.RECEIVED))
    }

    @Test
    fun `4 Da soan do asks for RESERVED and isReadyToDeliver`() {
        for (status in listOf(null, "RESERVED")) {
            val query = OrdersBoardLogic.rentQuery(filter(status, OrderStateTag.READY), 1, now, vietnam)
            assertEquals("RESERVED", query.status)
            assertEquals(true, query.isReadyToDeliver)
            assertNull(query.itemsReceived)
            assertFalse(query.matchesNothing)
            assertEquals("RENT", query.orderType)
        }
    }

    @Test
    fun `5 Da nhan do chua hoan tien asks for PICKUPED and itemsReceived`() {
        for (status in listOf(null, "PICKUPED")) {
            val query = OrdersBoardLogic.rentQuery(filter(status, OrderStateTag.RECEIVED), 1, now, vietnam)
            assertEquals("PICKUPED", query.status)
            assertEquals(true, query.itemsReceived)
            assertNull(query.isReadyToDeliver)
            assertFalse(query.matchesNothing)
        }
    }

    @Test
    fun `6 a chip the tag cannot match gives nothing, Tat ca adds nothing`() {
        for (status in listOf("PICKUPED", "RETURNED", "CANCELLED")) {
            assertNull(OrdersBoardLogic.stateQuery(status, OrderStateTag.READY))
            assertTrue(OrdersBoardLogic.rentQuery(filter(status, OrderStateTag.READY), 1, now, vietnam).matchesNothing)
        }
        for (status in listOf("RESERVED", "RETURNED", "CANCELLED")) {
            assertNull(OrdersBoardLogic.stateQuery(status, OrderStateTag.RECEIVED))
        }
        for (status in listOf(null, "RESERVED", "PICKUPED", "RETURNED", "CANCELLED")) {
            assertEquals(StateQuery(status), OrdersBoardLogic.stateQuery(status, OrderStateTag.ALL))
            val query = OrdersBoardLogic.rentQuery(filter(status, OrderStateTag.ALL), 1, now, vietnam)
            assertEquals(status, query.status)
            assertNull(query.isReadyToDeliver)
            assertNull(query.itemsReceived)
            assertFalse(query.matchesNothing)
        }
    }

    @Test
    fun `7 the tag keeps the Vietnam day range`() {
        val today = filter(null, OrderStateTag.READY).copy(range = DateRangeChoice.Today)
        val vn = OrdersBoardLogic.rentQuery(today, 1, now, vietnam)
        assertEquals("2026-12-09", vn.startDate)
        assertEquals("2026-12-09", vn.endDate)
        assertEquals("pickupPlanAt", vn.dateField)
        // 16:59:59Z is still 09/12 in Vietnam, 17:00:00Z is 10/12
        assertEquals("2026-12-09", OrdersBoardLogic.rentQuery(today, 1, Instant.parse("2026-12-09T16:59:59Z"), vietnam).startDate)
        assertEquals("2026-12-10", OrdersBoardLogic.rentQuery(today, 1, Instant.parse("2026-12-09T17:00:00Z"), vietnam).startDate)
        assertEquals("2026-12-09", OrdersBoardLogic.rentQuery(today, 1, Instant.parse("2026-12-09T16:59:59Z"), utc).startDate)
        // Chọn ngày: a custom range across a month end
        val custom = today.copy(range = DateRangeChoice.Custom(java.time.LocalDate.of(2027, 1, 2), java.time.LocalDate.of(2026, 12, 28)))
        val query = OrdersBoardLogic.rentQuery(custom, 1, now, vietnam)
        assertEquals("2026-12-28" to "2027-01-02", query.startDate to query.endDate)
    }

    private class FakeOrders : OrdersPageLoader {
        val calls = mutableListOf<Pair<OrdersQuery, CompletableDeferred<Result<PageResult<OrderSummary>>>>>()
        override suspend fun load(query: OrdersQuery): Result<PageResult<OrderSummary>> {
            val answer = CompletableDeferred<Result<PageResult<OrderSummary>>>()
            calls += query to answer
            return answer.await()
        }
    }

    private fun repo() = object : TodayWorkRepository {
        override suspend fun load() = Result.success(TodayWork())
    }

    @Test
    fun `10 Xem N don of a conflicting pair is 0 without a request`() = runTest(dispatcher) {
        val orders = FakeOrders()
        val vm = OrdersHomeViewModel(repo(), orders)
        assertEquals(0, vm.count(filter("PICKUPED", OrderStateTag.READY)))
        assertTrue(orders.calls.isEmpty())
    }

    @Test
    fun `15 16 a chip keeps the tag, the pill clears it`() = runTest(dispatcher) {
        val orders = FakeOrders()
        val vm = OrdersHomeViewModel(repo(), orders)
        vm.select(OrdersSegment.RENT); advanceUntilIdle()
        vm.applyFilter(filter(null, OrderStateTag.RECEIVED)); advanceUntilIdle()
        assertEquals("PICKUPED", orders.calls.last().first.status)
        assertEquals(true, orders.calls.last().first.itemsReceived)
        val calls = orders.calls.size
        vm.selectStatus("RESERVED"); advanceUntilIdle()
        assertEquals(OrderStateTag.RECEIVED, vm.state.value.filter.state)
        assertEquals("Đã đặt + Đã nhận đồ cannot match: no request", calls, orders.calls.size)
        assertEquals(0, vm.state.value.total)
        assertFalse(vm.state.value.loading)
        vm.clearState(); advanceUntilIdle()
        assertEquals(OrderStateTag.ALL, vm.state.value.filter.state)
        assertEquals("RESERVED", vm.state.value.filter.status)
        assertEquals("RESERVED", orders.calls.last().first.status)
        assertNull(orders.calls.last().first.itemsReceived)
        assertNull(orders.calls.last().first.isReadyToDeliver)
    }
}
