package com.anyrent.pos.data

import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.LocalDate

/** #1685 — a new rental cannot keep a pickup day before today; an edited order and a sale are left alone */
class CartPastPickupTest {
    private val today = LocalDate.of(2026, 11, 27)

    @Before
    fun setUp() {
        OrderSettingsStore.reset()
        CartStore.clear(persistToDisk = false)
    }

    @After
    fun tearDown() {
        OrderSettingsStore.reset()
        CartStore.clear(persistToDisk = false)
    }

    @Test
    fun `a new rental with a pickup day before today asks for the days again`() {
        CartStore.setPickup(LocalDate.of(2026, 11, 26))
        CartStore.setReturn(LocalDate.of(2026, 11, 28))
        assertTrue(CartStore.dropPastPickupDays(today))
        assertFalse(CartStore.datesChosen.value)
        assertEquals(today, CartStore.pickupDate.value)
        assertEquals(today.plusDays(1), CartStore.returnDate.value)
        assertFalse("nothing left to drop", CartStore.dropPastPickupDays(today))
    }

    @Test
    fun `today and later stay chosen`() {
        CartStore.setPickup(today)
        CartStore.setReturn(today.plusDays(2))
        assertFalse(CartStore.dropPastPickupDays(today))
        assertTrue(CartStore.datesChosen.value)
        assertEquals(today.plusDays(2), CartStore.returnDate.value)
    }

    @Test
    fun `a sale has no pickup day to drop`() {
        CartStore.setOrderType("SALE")
        CartStore.setPickup(LocalDate.of(2026, 11, 20))
        assertFalse(CartStore.dropPastPickupDays(today))
        assertTrue(CartStore.datesChosen.value)
    }

    @Test
    fun `an edited order keeps its past days, offers today onward and its own pickup day (1767)`() {
        CartStore.loadFromOrderDetail(order())
        assertTrue(CartStore.isEditing)
        assertFalse(CartStore.dropPastPickupDays(today))
        assertEquals(LocalDate.of(2026, 10, 3), CartStore.pickupDate.value)
        assertEquals(com.anyrent.pos.domain.ShopTime.today(), CartStore.minPickupDay())
        assertEquals(LocalDate.of(2026, 10, 3), CartStore.keptPickupDay())
        // the kept day is the order's, not the cart's current pick
        CartStore.setPickup(LocalDate.of(2026, 12, 20))
        assertEquals(LocalDate.of(2026, 10, 3), CartStore.keptPickupDay())
    }

    @Test
    fun `an edited order of a shop that allows past days has no minimum (1767)`() {
        OrderSettingsStore.didRead(true)
        CartStore.loadFromOrderDetail(order())
        assertNull(CartStore.minPickupDay())
    }

    @Test
    fun `a new order offers no day before today and keeps no day`() {
        assertEquals(com.anyrent.pos.domain.ShopTime.today(), CartStore.minPickupDay())
        assertNull(CartStore.keptPickupDay())
    }

    // #1698: the shop allows past days → the calendar has no minimum and a past pickup stays chosen

    @Test
    fun `a shop that allows past days has no minimum and keeps a past pickup`() {
        OrderSettingsStore.didRead(true)
        assertNull(CartStore.minPickupDay())
        CartStore.setPickup(LocalDate.of(2026, 11, 20))
        CartStore.setReturn(LocalDate.of(2026, 11, 22))
        assertFalse(CartStore.dropPastPickupDays(today))
        assertTrue(CartStore.datesChosen.value)
        assertEquals(LocalDate.of(2026, 11, 20), CartStore.pickupDate.value)
    }

    @Test
    fun `the switch turned off again (or never read) brings back the rule of 1685`() {
        OrderSettingsStore.didRead(true)
        OrderSettingsStore.didRead(false)
        assertEquals(com.anyrent.pos.domain.ShopTime.today(), CartStore.minPickupDay())
        CartStore.setPickup(LocalDate.of(2026, 11, 20))
        CartStore.setReturn(LocalDate.of(2026, 11, 22))
        assertTrue(CartStore.dropPastPickupDays(today))
        assertFalse(CartStore.datesChosen.value)
    }

    private fun order() = OrderDetail(
        summary = OrderSummary(
            id = 94, orderNumber = "948372", orderType = "RENT", status = "RESERVED", totalAmount = 900_000.0,
            depositAmount = 300_000.0, customerName = "Trần Văn Minh", customerPhone = null,
            pickupPlanAt = "2026-10-03T03:00:00Z", returnPlanAt = "2026-10-05T03:00:00Z", createdAt = null, notes = null,
        ),
        items = listOf(OrderItem(id = 1, productId = 7, productName = "Vest", quantity = 5, unitPrice = 180_000.0, totalPrice = 900_000.0)),
        customerId = 5,
        payments = emptyList(),
    )
}
