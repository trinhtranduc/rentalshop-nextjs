package com.anyrent.pos.print

import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1738 the paper bill prints "x{quantity}" and the line total, never how the price was reached (iOS `BillItemLine`) */
class BillItemLineTest {
    @Test
    fun keepsTheXInOneColumn() {
        assertEquals("x1      650,000", BillItemLine.text(1, "650,000"))
        assertEquals("x2      150,000", BillItemLine.text(2, "150,000"))
        assertEquals("x1  125,000,000", BillItemLine.text(1, "125,000,000"))
        assertEquals("at least 2 spaces", "x10  1,250,000,000", BillItemLine.text(10, "1,250,000,000"))
    }

    @Test
    fun aDailyLinePrintsQuantityAndTotalNotTheDayPrice() {
        // 5 days at 70.000/day: the bill used to print "1 x 70,000 = 350,000"
        val order = OrderDetail(
            summary = OrderSummary(
                id = 7, orderNumber = "123456", orderType = "RENT", status = "RESERVED", totalAmount = 350_000.0, depositAmount = 0.0,
                customerName = "Lan", customerPhone = null, pickupPlanAt = "2026-12-12T03:00:00.000Z", returnPlanAt = "2026-12-16T03:00:00.000Z",
                createdAt = "2026-12-08T03:00:00.000Z", notes = null,
            ),
            items = listOf(OrderItem(id = 1, productId = 7, productName = "Áo dài", quantity = 1, unitPrice = 70_000.0, totalPrice = 350_000.0)),
            customerId = 1,
            payments = emptyList(),
        )
        val bill = String(ThermalPrinter.buildOrderReceipt(ThermalPrinter.Config(ip = ""), order), Charsets.UTF_8)
        assertTrue(bill, Regex("""x1 {6}350[.,]000\n""").containsMatchIn(bill))
        assertFalse(bill, bill.contains("1 x "))
        assertFalse(bill, Regex("""70[.,]000""").containsMatchIn(bill))
    }
}
