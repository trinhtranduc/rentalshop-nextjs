package com.anyrent.pos.data

import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.model.PaymentEntry
import com.anyrent.pos.domain.ShopTime
import com.anyrent.pos.ui.common.LockedStartRange
import com.anyrent.pos.domain.orders.EditOrderSheet
import com.anyrent.pos.domain.orders.OrderDetailLogic
import com.anyrent.pos.domain.orders.RentedOrderEdit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.util.TimeZone

/**
 * #1762 — Sửa đơn of a rented order (RENT, PICKUPED): locks, return-day floor, line days of an order extended by an old
 * Gia hạn (Q2), the request, and the day examples D1–D9 (spec.md). Runs with a phone zone that is not Vietnam.
 */
class EditRentedOrderTest {
    private val savedZone = TimeZone.getDefault()
    private val dec = { d: Int -> LocalDate.of(2026, 12, d) }

    @Before
    fun setUp() {
        TimeZone.setDefault(TimeZone.getTimeZone("America/Bogota")) // UTC-5, D9
        OrderSettingsStore.reset()
        CartStore.clear(persistToDisk = false)
    }

    @After
    fun tearDown() {
        TimeZone.setDefault(savedZone)
        OrderSettingsStore.reset()
        CartStore.clear(persistToDisk = false)
    }

    /** Order R of spec.md: Váy A DAILY 100.000 × 1, 10/12 → 12/12 (3 days), T = P = 300.000, D = 100.000 */
    private fun rented(
        status: String = "PICKUPED",
        orderType: String = "RENT",
        total: Double = 300_000.0,
        pickupTotal: Double? = 300_000.0,
        deposit: Double = 100_000.0,
        security: Double = 0.0,
        pickupAt: String = "2026-12-09T17:00:00.000Z", // 00:00 10/12 Vietnam
        returnAt: String = "2026-12-12T16:59:59.000Z", // 23:59:59 12/12 Vietnam
        lineDays: Int = 3,
        points: Int = 0,
        notes: String? = null,
        collateral: String? = null,
        payments: List<PaymentEntry> = emptyList(),
        items: List<OrderItem> = listOf(
            OrderItem(
                id = 1, productId = 7, productName = "Váy A", quantity = 1, unitPrice = 100_000.0, totalPrice = 300_000.0,
                rentalDays = lineDays, pricingType = "DAILY",
            ),
        ),
    ) = OrderDetail(
        summary = OrderSummary(
            id = 94, orderNumber = "482913", orderType = orderType, status = status, totalAmount = total, depositAmount = deposit,
            customerName = "Trần Văn Minh", customerPhone = null, pickupPlanAt = pickupAt, returnPlanAt = returnAt,
            createdAt = null, notes = notes,
        ),
        items = items,
        customerId = 5,
        payments = payments,
        securityDeposit = security,
        collateralDetails = collateral,
        pickupTotalAmount = pickupTotal,
        loyaltyPointsRedeemed = points,
    )

    private fun net(detail: OrderDetail = rented()): Double? {
        val original = CartStore.editOriginal.value
        return EditOrderSheet.atReturn(false, CartStore.totalAmount, CartStore.securityDeposit.value, original)?.net
            .also { assertNotNull(original) }
            .also { assertEquals(detail.summary.id, CartStore.editingOrderId.value) }
    }

    // --- locks

    @Test
    fun `only a rental that is out is a rented edit`() {
        CartStore.loadFromOrderDetail(rented())
        assertTrue(CartStore.isEditingRented)
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(status = "RESERVED"))
        assertFalse(CartStore.isEditingRented)
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(orderType = "SALE", status = "COMPLETED"))
        assertFalse(CartStore.isEditingRented)
        CartStore.clear(persistToDisk = false)
        assertFalse("a new cart", CartStore.isEditingRented)
        assertTrue(RentedOrderEdit.isRented("RENT", "PICKED_UP"))
        assertFalse(RentedOrderEdit.isRented("RENT", "RETURNED"))
        assertFalse(RentedOrderEdit.isRented("SALE", "PICKUPED"))
    }

    @Test
    fun `the pickup day does not move and goes back as loaded`() {
        CartStore.loadFromOrderDetail(rented(pickupAt = "2026-12-10T01:30:00.000Z")) // D8: 08:30 Vietnam
        CartStore.setPickup(dec(20))
        assertEquals(dec(10), CartStore.pickupDate.value)
        CartStore.setReturn(dec(14))
        assertEquals("2026-12-10T01:30:00.000Z", CartStore.isoPickup())
        assertEquals("2026-12-14T16:59:59.000Z", CartStore.isoReturn())
    }

    @Test
    fun `the deposit stays as loaded while lines change`() {
        CartStore.loadFromOrderDetail(rented())
        val line = CartStore.lines.value.single()
        CartStore.updateQuantity(line.lineId, 2)
        CartStore.setDeposit(999.0)
        assertEquals(100_000.0, CartStore.depositAmount.value, 0.0)
    }

    @Test
    fun `the customer is locked only on a rented order that used points`() {
        CartStore.loadFromOrderDetail(rented(points = 50))
        assertTrue(CartStore.customerLocked)
        assertTrue(RentedOrderEdit.customerLocked(true, 1))
        assertFalse(RentedOrderEdit.customerLocked(true, 0))
        assertFalse(RentedOrderEdit.customerLocked(false, 50))
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(points = 0))
        assertFalse(CartStore.customerLocked)
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(status = "RESERVED", points = 50))
        assertFalse("a booked order keeps today's rule", CartStore.customerLocked)
    }

    @Test
    fun `the Nhan tra link is for whoever may edit a rented order`() {
        assertTrue(RentedOrderEdit.showsReturnEditLink(canEdit = true, orderType = "RENT", status = "PICKUPED"))
        assertFalse(RentedOrderEdit.showsReturnEditLink(canEdit = false, orderType = "RENT", status = "PICKUPED"))
        assertFalse(RentedOrderEdit.showsReturnEditLink(canEdit = true, orderType = "RENT", status = "RESERVED"))
        assertFalse(RentedOrderEdit.showsReturnEditLink(canEdit = true, orderType = "SALE", status = "COMPLETED"))
    }

    // --- request

    @Test
    fun `saving twice leaves the notes as they are`() {
        assertEquals("Khách quen\nCollateral: CCCD", CartOrderSubmit.updateNotes("Khách quen\nCollateral: CCCD"))
        assertEquals("Khách quen", CartOrderSubmit.updateNotes("Khách quen"))
        assertNull(CartOrderSubmit.updateNotes(""))
    }

    // --- Q2 / X1: an order extended by an old Gia hạn

    @Test
    fun `X1 a rented order takes its current days on load, so an old Gia han is kept`() {
        // Gia hạn to 13/12 with extra rent 100.000: T = 400.000, P = 300.000, the line still says 3 days
        CartStore.loadFromOrderDetail(rented(total = 400_000.0, returnAt = "2026-12-13T16:59:59.000Z"))
        assertEquals(4, CartStore.lines.value.single().rentalDays)
        assertEquals(400_000.0, CartStore.totalAmount, 0.0)
        assertEquals(100_000.0, net()!!, 0.0)
    }

    @Test
    fun `a fixed line keeps its price and a booked order keeps the stored days`() {
        val vest = OrderItem(2, 8, "Vest B", 1, 150_000.0, 150_000.0, rentalDays = 3, pricingType = "FIXED")
        CartStore.loadFromOrderDetail(rented(total = 450_000.0, pickupTotal = 450_000.0, items = rented().items + vest))
        assertEquals(450_000.0, CartStore.totalAmount, 0.0)
        assertEquals(0.0, net()!!, 0.0)
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(status = "RESERVED", lineDays = 2))
        assertEquals("a booked order loads as before", 2, CartStore.lines.value.single().rentalDays)
    }

    @Test
    fun `an edit that changes nothing leaves the return money as the detail shows it`() {
        CartStore.loadFromOrderDetail(rented())
        assertEquals(0.0, net()!!, 0.0)
        // M9: the deposit above the rent at hand-over comes back at return
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(deposit = 500_000.0))
        assertEquals(-200_000.0, net()!!, 0.0)
    }

    // --- M examples through the cart (the lines compute the total)

    @Test
    fun `M1 return later by two days asks 200000 more`() {
        CartStore.loadFromOrderDetail(rented())
        CartStore.setReturn(dec(14))
        assertEquals(500_000.0, CartStore.totalAmount, 0.0)
        assertEquals(200_000.0, net()!!, 0.0)
    }

    @Test
    fun `M3 return today gives 100000 back`() {
        CartStore.loadFromOrderDetail(rented())
        CartStore.setReturn(dec(11))
        assertEquals(200_000.0, CartStore.totalAmount, 0.0)
        assertEquals(-100_000.0, net()!!, 0.0)
    }

    @Test
    fun `M7 a lower line price gives 60000 back`() {
        CartStore.loadFromOrderDetail(rented())
        CartStore.updateUnitPrice(CartStore.lines.value.single().lineId, 80_000.0)
        assertEquals(240_000.0, CartStore.totalAmount, 0.0)
        assertEquals(-60_000.0, net()!!, 0.0)
    }

    @Test
    fun `M10 an order without a hand-over total measures against the total it was loaded with`() {
        CartStore.loadFromOrderDetail(rented(pickupTotal = null, pickupAt = "2026-10-01T00:00:00.000Z", returnAt = "2026-10-03T16:59:59.000Z"))
        CartStore.setReturn(LocalDate.of(2026, 10, 5))
        assertEquals(500_000.0, CartStore.totalAmount, 0.0)
        assertEquals(200_000.0, net()!!, 0.0)
    }

    // --- D examples (Vietnam civil days, phone zone UTC-5)

    @Test
    fun `D1 the first return day is today or the pickup day, whichever is later`() {
        val today = dec(11)
        assertEquals(dec(11), RentedOrderEdit.floorDay(today, dec(10)))
        assertEquals(dec(15), RentedOrderEdit.floorDay(dec(12), dec(15))) // D7: handed over early, planned pickup 15/12
        assertFalse(RentedOrderEdit.canPickReturn(dec(9), today, dec(10)))
        assertFalse(RentedOrderEdit.canPickReturn(dec(10), today, dec(10)))
        assertTrue(RentedOrderEdit.canPickReturn(dec(11), today, dec(10)))
        assertTrue(RentedOrderEdit.canPickReturn(dec(12), today, dec(10)))
        CartStore.loadFromOrderDetail(rented())
        assertFalse(CartStore.canPickReturn(dec(10), dec(11)))
        assertTrue(CartStore.canPickReturn(dec(11), dec(11)))
    }

    @Test
    fun `D2 and D3 today is the Vietnam day whatever the phone zone`() {
        val before = ShopTime.today(Instant.parse("2026-12-11T16:59:59Z"))
        val after = ShopTime.today(Instant.parse("2026-12-11T17:00:00Z"))
        assertEquals(dec(11), before)
        assertEquals(dec(12), after)
        assertTrue(RentedOrderEdit.canPickReturn(dec(11), before, dec(10)))
        assertFalse(RentedOrderEdit.canPickReturn(dec(11), after, dec(10)))
        assertEquals(dec(12), RentedOrderEdit.floorDay(after, dec(10)))
    }

    @Test
    fun `D4 same day pickup and return is one day and still occupies the day`() {
        CartStore.loadFromOrderDetail(rented(pickupAt = "2026-12-10T17:00:00.000Z", returnAt = "2026-12-14T16:59:59.000Z")) // 11/12 → 14/12
        CartStore.setReturn(dec(11))
        assertEquals(1, CartStore.rentalDaysInclusive())
        assertEquals(100_000.0, CartStore.totalAmount, 0.0)
        assertEquals("2026-12-11T16:59:59.000Z", CartStore.isoReturn())
        assertEquals(dec(11) to dec(11), RentedOrderEdit.availabilityWindow(dec(11), dec(11), dec(11)))
    }

    @Test
    fun `D5 days across the new year`() {
        CartStore.loadFromOrderDetail(rented(pickupAt = "2026-12-29T17:00:00.000Z", returnAt = "2027-01-01T16:59:59.000Z")) // 30/12 → 01/01
        assertEquals(3, CartStore.rentalDaysInclusive())
        CartStore.setReturn(LocalDate.of(2027, 1, 3))
        assertEquals(5, CartStore.rentalDaysInclusive())
        assertEquals(5, CartStore.lines.value.single().rentalDays)
    }

    @Test
    fun `D6 a late order keeps its past return day when only a price changes`() {
        CartStore.loadFromOrderDetail(rented(returnAt = "2026-12-09T16:59:59.000Z", pickupAt = "2026-12-06T17:00:00.000Z")) // 07/12 → 09/12
        CartStore.updateUnitPrice(CartStore.lines.value.single().lineId, 90_000.0)
        assertEquals(LocalDate.of(2026, 12, 9), CartStore.returnDate.value)
        assertEquals("2026-12-09T16:59:59.000Z", CartStore.isoReturn())
        assertFalse("a newly picked day must be today or later", CartStore.canPickReturn(dec(9), dec(11)))
    }

    @Test
    fun `D7 and Q4 an item added while out is checked from today to the return day`() {
        assertEquals(dec(11) to dec(14), RentedOrderEdit.availabilityWindow(dec(11), dec(10), dec(14)))
        assertEquals("not before the pickup", dec(15) to dec(18), RentedOrderEdit.availabilityWindow(dec(12), dec(15), dec(18)))
        assertEquals("a late order is checked for today (as iOS)", dec(11) to dec(11), RentedOrderEdit.availabilityWindow(dec(11), dec(7), dec(9)))
        CartStore.loadFromOrderDetail(rented(returnAt = "2026-12-14T16:59:59.000Z"))
        assertEquals(dec(11) to dec(14), CartStore.rentedAvailabilityWindow(dec(11)))
    }

    @Test
    fun `Q4 the cart checks a rental that is out from today, any other order for its own days`() {
        CartStore.loadFromOrderDetail(rented(returnAt = "2026-12-14T16:59:59.000Z"))
        assertEquals(dec(11) to dec(14), CartStore.availabilityRange(dec(11)))
        CartStore.clear(persistToDisk = false)
        CartStore.loadFromOrderDetail(rented(status = "RESERVED"))
        assertEquals(dec(10) to dec(12), CartStore.availabilityRange(dec(11)))
    }

    @Test
    fun `a tap on the calendar of a rented order moves only the return day`() {
        val locked = dec(10)
        // nothing to do while the range is the locked pickup and an end
        assertNull(LockedStartRange.tapped(locked, dec(12), locked))
        // a tap after a full range starts a new range at the tapped day: it becomes the return day
        assertEquals(dec(14), LockedStartRange.tapped(dec(14), null, locked))
        // the locked day itself (selectable when the pickup is today or later): a one-day rental
        assertEquals(locked, LockedStartRange.tapped(locked, null, locked))
        // cleared: the next tap restores it
        assertNull(LockedStartRange.tapped(null, null, locked))
    }

    @Test
    fun `D9 the phone zone changes nothing`() {
        CartStore.loadFromOrderDetail(rented())
        assertEquals(dec(10), CartStore.pickupDate.value)
        assertEquals(dec(12), CartStore.returnDate.value)
        assertEquals(3, CartStore.rentalDaysInclusive())
        assertEquals("2026-12-09T17:00:00.000Z", CartStore.isoPickup())
        assertEquals("2026-12-12T16:59:59.000Z", CartStore.isoReturn())
    }

    @Test
    fun `the return money matches Nhan tra after saving (M8)`() {
        // M1 saved (T = 500.000, P = 300.000, D = 100.000); at Nhận trả the discount 50.000 comes first, then phụ thu 30.000
        CartStore.loadFromOrderDetail(rented(total = 500_000.0, returnAt = "2026-12-14T16:59:59.000Z"))
        CartStore.setDiscount(50_000.0)
        assertEquals(450_000.0, CartStore.totalAmount, 0.0)
        assertEquals(150_000.0, net()!!, 0.0)
        assertEquals(180_000.0, OrderDetailLogic.returnMoney(0.0, 30_000.0, 0.0, emptyList(), 100_000.0, 450_000.0, 300_000.0).net, 0.0)
    }
}
