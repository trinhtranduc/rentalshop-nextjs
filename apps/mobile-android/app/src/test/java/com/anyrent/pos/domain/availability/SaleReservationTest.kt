package com.anyrent.pos.domain.availability

import com.anyrent.pos.R
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.orders.EditOrderSheet
import com.anyrent.pos.domain.products.CartV2Logic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1856 (spec rule 8): the sale cart takes only the units rentals booked from today on leave */
class SaleReservationTest {
    private fun availability(available: Int, saleAvailable: Int?, productId: Int = 7) = ProductAvailability(
        productId = productId, productName = "Áo dài đỏ", totalStock = 3, totalRenting = 0,
        effectivelyAvailable = available, requestedQuantity = 1, isAvailable = true,
        conflicts = emptyList(), orders = emptyList(), message = null,
        saleAvailable = saleAvailable,
    )

    private val saleNotice = "sale notice"
    private val rentalSentence = "rental sentence"
    private fun conflict409() = AppError.Http(409, rentalSentence, SaleReservation.SCHEDULE_CONFLICT_CODE)

    @Test fun `no saleAvailable (no rental holds it, or an older server) blocks nothing and keeps today's count`() {
        val a = availability(available = 3, saleAvailable = null)
        assertFalse(SaleReservation.isReserved(isSale = true, asked = 5, availability = a))
        assertEquals(3, SaleReservation.pillAvailable(isSale = true, availability = a))
        val ids = SaleReservation.reservedProductIds(true, mapOf(7 to 5), mapOf(7 to a))
        assertTrue(ids.isEmpty())
        assertFalse(SaleReservation.blocksCreate(isSale = true, reservedProductIds = ids))
    }

    @Test fun `asked 2 with 1 left for sale is blocked`() {
        val a = availability(available = 3, saleAvailable = 1)
        assertTrue(SaleReservation.isReserved(isSale = true, asked = 2, availability = a))
        val ids = SaleReservation.reservedProductIds(true, mapOf(7 to 2), mapOf(7 to a))
        assertEquals(setOf(7), ids)
        assertTrue(SaleReservation.blocksCreate(isSale = true, reservedProductIds = ids))
    }

    @Test fun `asked 1 with 1 left for sale is not blocked`() {
        val a = availability(available = 3, saleAvailable = 1)
        assertFalse(SaleReservation.isReserved(isSale = true, asked = 1, availability = a))
        assertFalse(SaleReservation.blocksCreate(true, SaleReservation.reservedProductIds(true, mapOf(7 to 1), mapOf(7 to a))))
    }

    @Test fun `nothing left for sale blocks one unit (case c)`() {
        val a = availability(available = 3, saleAvailable = 0)
        assertTrue(SaleReservation.isReserved(isSale = true, asked = 1, availability = a))
        assertEquals(0, SaleReservation.pillAvailable(isSale = true, availability = a))
    }

    @Test fun `a rental cart never reads saleAvailable`() {
        val a = availability(available = 3, saleAvailable = 0)
        assertFalse(SaleReservation.isReserved(isSale = false, asked = 3, availability = a))
        assertEquals(3, SaleReservation.pillAvailable(isSale = false, availability = a))
        val ids = SaleReservation.reservedProductIds(false, mapOf(7 to 3), mapOf(7 to a))
        assertTrue(ids.isEmpty())
        assertFalse(SaleReservation.blocksCreate(isSale = false, reservedProductIds = setOf(7)))
        assertEquals(mapOf(7 to 3), SaleReservation.pillAvailable(false, mapOf(7 to a)))
    }

    @Test fun `only the lines asking too much are tagged, per product over all its lines`() {
        val map = mapOf(
            7 to availability(available = 3, saleAvailable = 1, productId = 7),
            8 to availability(available = 2, saleAvailable = null, productId = 8),
            9 to availability(available = 5, saleAvailable = 4, productId = 9),
        )
        assertEquals(setOf(7), SaleReservation.reservedProductIds(true, mapOf(7 to 2, 8 to 9, 9 to 4), map))
        // a product not answered yet has no pill and no tag
        assertTrue(SaleReservation.reservedProductIds(true, mapOf(10 to 1), map).isEmpty())
        assertEquals(mapOf(7 to 1, 8 to 2, 9 to 4), SaleReservation.pillAvailable(true, map))
    }

    @Test fun `the sale pill follows the same rules with saleAvailable`() {
        val note = CartV2Logic::availabilityNote
        // 0 left: "Hết hàng"
        assertEquals(R.string.v2_cart_out_of_stock, note(SaleReservation.pillAvailable(true, availability(3, 0)), 1, false)?.textRes)
        // fewer than asked: "Chỉ còn 1"
        val short = note(SaleReservation.pillAvailable(true, availability(3, 1)), 2, false)
        assertEquals(R.string.v2_cart_only_left, short?.textRes)
        assertEquals(1, short?.count)
        // enough: "Còn 2"
        val enough = note(SaleReservation.pillAvailable(true, availability(3, 2)), 2, false)
        assertEquals(R.string.v2_cart_left, enough?.textRes)
        assertEquals(2, enough?.count)
    }

    @Test fun `a 409 schedule conflict on a sale shows the sale notice`() {
        assertTrue(SaleReservation.isScheduleConflict(conflict409()))
        assertEquals(saleNotice, SaleReservation.failureMessage(isSale = true, error = conflict409(), saleNotice = saleNotice) { rentalSentence })
        // the code as InvalidResponse (a success:false body) is the same refusal
        val asBody = AppError.InvalidResponse(rentalSentence, code = "ORDER_SCHEDULE_CONFLICT")
        assertEquals(saleNotice, SaleReservation.failureMessage(true, asBody, saleNotice) { rentalSentence })
    }

    @Test fun `a 409 schedule conflict on a rental keeps the rental sentence`() {
        assertEquals(rentalSentence, SaleReservation.failureMessage(isSale = false, error = conflict409(), saleNotice = saleNotice) { rentalSentence })
    }

    @Test fun `other failures of a sale keep their own text`() {
        val other = AppError.Http(400, "Validation", "VALIDATION_ERROR")
        assertFalse(SaleReservation.isScheduleConflict(other))
        assertEquals("usual", SaleReservation.failureMessage(true, other, saleNotice) { "usual" })
        assertEquals("usual", SaleReservation.failureMessage(true, RuntimeException("x"), saleNotice) { "usual" })
        assertEquals("usual", SaleReservation.failureMessage(true, null, saleNotice) { "usual" })
    }

    // Editing a sale (API `findEditSaleConflicts`): saleAvailable already counts the sale's own units as free

    private fun edit(asked: Map<Int, Int>, map: Map<Int, ProductAvailability>, saved: Map<Int, Int>, status: String = "COMPLETED") =
        SaleReservation.reservedProductIds(true, asked, map, savedUnits = saved, savedStatus = status)

    @Test fun `editing a sale that keeps 2 units is not blocked even with 1 left`() {
        assertTrue(edit(mapOf(7 to 2), mapOf(7 to availability(3, saleAvailable = 1)), saved = mapOf(7 to 2)).isEmpty())
        // lowering never blocks either
        assertTrue(edit(mapOf(7 to 1), mapOf(7 to availability(3, saleAvailable = 0)), saved = mapOf(7 to 2)).isEmpty())
    }

    @Test fun `editing a sale that raises 2 to 3 with 1 left is blocked`() {
        val ids = edit(mapOf(7 to 3), mapOf(7 to availability(3, saleAvailable = 1)), saved = mapOf(7 to 2))
        assertEquals(setOf(7), ids)
        assertTrue(SaleReservation.blocksCreate(true, ids))
        // raised, but within what is left: fine
        assertTrue(edit(mapOf(7 to 3), mapOf(7 to availability(3, saleAvailable = 3)), saved = mapOf(7 to 2)).isEmpty())
    }

    @Test fun `an old RESERVED sale is never checked`() {
        val map = mapOf(7 to availability(3, saleAvailable = 0), 8 to availability(3, saleAvailable = 0, productId = 8))
        assertTrue(edit(mapOf(7 to 5, 8 to 1), map, saved = mapOf(7 to 2), status = "RESERVED").isEmpty())
        // an unknown status (a draft saved before #677) is left to the API
        assertTrue(edit(mapOf(7 to 5), map, saved = mapOf(7 to 2), status = "").isEmpty())
        assertTrue(SaleReservation.reservedProductIds(true, mapOf(7 to 5), map, savedUnits = mapOf(7 to 2), savedStatus = null).isEmpty())
    }

    @Test fun `a product new to the edit counts from 0`() {
        val map = mapOf(7 to availability(3, saleAvailable = 1), 8 to availability(3, saleAvailable = 0, productId = 8))
        assertEquals(setOf(8), edit(mapOf(7 to 2, 8 to 1), map, saved = mapOf(7 to 2)))
    }

    @Test fun `the saved units add up all lines of a product`() {
        val lines = listOf(
            EditOrderSheet.Line(productId = 7, quantity = 1, unitPrice = 100.0, pricingType = ""),
            EditOrderSheet.Line(productId = 8, quantity = 1, unitPrice = 50.0, pricingType = ""),
            EditOrderSheet.Line(productId = 7, quantity = 2, unitPrice = 100.0, pricingType = ""),
        )
        val saved = SaleReservation.savedUnits(lines)
        assertEquals(mapOf(7 to 3, 8 to 1), saved)
        assertTrue(edit(mapOf(7 to 3), mapOf(7 to availability(3, saleAvailable = 1)), saved = saved).isEmpty())
    }

    @Test fun `a rental edit never uses the sale rule`() {
        val map = mapOf(7 to availability(3, saleAvailable = 0))
        assertTrue(SaleReservation.reservedProductIds(false, mapOf(7 to 3), map, savedUnits = mapOf(7 to 1), savedStatus = "COMPLETED").isEmpty())
    }

    @Test fun `cartState gives the pill counts, the tagged products and the lock in one value`() {
        val map = mapOf(7 to availability(available = 2, saleAvailable = 0))
        val sale = SaleReservation.cartState(true, mapOf(7 to 1), map, savedLines = null, savedStatus = null)
        assertEquals(mapOf(7 to 0), sale.pillAvailable)
        assertEquals(setOf(7), sale.reservedIds)
        assertTrue(sale.blocked)
        val rent = SaleReservation.cartState(false, mapOf(7 to 1), map, savedLines = null, savedStatus = null)
        assertEquals(mapOf(7 to 2), rent.pillAvailable)
        assertFalse(rent.blocked)
        // editing a COMPLETED sale that keeps its 1 unit
        val keep = listOf(EditOrderSheet.Line(productId = 7, quantity = 1, unitPrice = 100.0, pricingType = ""))
        assertFalse(SaleReservation.cartState(true, mapOf(7 to 1), map, savedLines = keep, savedStatus = "COMPLETED").blocked)
    }
}
