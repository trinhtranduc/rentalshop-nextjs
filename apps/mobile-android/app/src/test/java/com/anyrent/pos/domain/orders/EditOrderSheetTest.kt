package com.anyrent.pos.domain.orders

import com.anyrent.pos.data.model.CartLine
import com.anyrent.pos.data.model.Product
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** #676 — editing an order: "Lưu thay đổi" on the cart and a sheet that tags rows changed since the order loaded (iOS `EditOrderSheetLogic`) */
class EditOrderSheetTest {
    private fun product(id: Int, name: String, price: Double) = Product(
        id = id, name = name, barcode = null, rentPrice = price, salePrice = price, stock = 1, available = 1,
        renting = 0, categoryId = null, categoryName = null, imageUrl = null,
    )

    private val vest = CartLine(product(1, "Vest đen slim fit", 150_000.0), quantity = 1, unitPriceOverride = 150_000.0)
    private val aoDai = CartLine(product(2, "Áo dài lụa đỏ", 300_000.0), quantity = 2, unitPriceOverride = 300_000.0)
    private val pickup = LocalDate.of(2026, 10, 3)
    private val ret = LocalDate.of(2026, 10, 5)

    private fun original(paid: Double = 200_000.0, lines: List<CartLine> = listOf(vest, aoDai), isSale: Boolean = false) =
        EditOrderSheet.Original(
            orderNumber = "482913",
            pickup = if (isSale) null else pickup,
            returnDate = if (isSale) null else ret,
            lines = EditOrderSheet.lines(lines, isSale),
            paid = paid,
        )

    private fun confirm(
        lines: List<CartLine> = listOf(vest, aoDai),
        pickup: LocalDate = this.pickup,
        returnDate: LocalDate = ret,
        original: EditOrderSheet.Original? = original(),
        isSale: Boolean = false,
    ) = EditOrderSheet.confirm(
        isSale = isSale, customerName = "Trần Văn Minh", pickup = pickup, returnDate = returnDate,
        lines = lines, total = 750_000.0, original = original,
    )

    @Test
    fun `edit cart says save changes`() {
        assertEquals(EditOrderSheet.CtaLabel.SAVE_CHANGES, EditOrderSheet.ctaLabel(editing = true, isSale = false))
        assertEquals(EditOrderSheet.CtaLabel.SAVE_CHANGES, EditOrderSheet.ctaLabel(editing = true, isSale = true))
        assertEquals(EditOrderSheet.CtaLabel.CREATE, EditOrderSheet.ctaLabel(editing = false, isSale = false))
        assertEquals(EditOrderSheet.CtaLabel.SELL_AND_COLLECT, EditOrderSheet.ctaLabel(editing = false, isSale = true))
    }

    @Test
    fun `title number is the short order number`() {
        assertEquals("482913", EditOrderSheet.number(original()))
        assertEquals("0063", EditOrderSheet.number(original().copy(orderNumber = "ORD-17-0063")))
        assertNull("a draft saved before #676 has no snapshot", EditOrderSheet.number(null))
    }

    @Test
    fun `unchanged edit sheet has no tags`() {
        val confirm = confirm()
        assertEquals("482913", confirm.number)
        assertFalse(confirm.isSale)
        assertEquals("Trần Văn Minh", confirm.customer)
        assertEquals("same date format as the create sheet", "03/10/26 → 05/10/26", confirm.range)
        assertEquals(3, confirm.days)
        assertEquals(3, confirm.itemCount)
        assertEquals(750_000.0, confirm.total, 0.0)
        assertEquals(200_000.0, confirm.paid!!, 0.0)
        assertFalse(confirm.datesChanged)
        assertFalse(confirm.itemsChanged)
    }

    @Test
    fun `new dates tag the dates row only`() {
        val confirm = confirm(returnDate = LocalDate.of(2026, 10, 6))
        assertTrue(confirm.datesChanged)
        assertFalse(confirm.itemsChanged)
        assertEquals(4, confirm.days)
    }

    @Test
    fun `quantity price and line changes tag the items row`() {
        assertTrue(confirm(lines = listOf(vest.copy(quantity = 2), aoDai)).itemsChanged)
        assertFalse(confirm(lines = listOf(vest.copy(quantity = 2), aoDai)).datesChanged)
        assertTrue(confirm(lines = listOf(vest, aoDai.copy(unitPriceOverride = 280_000.0))).itemsChanged)
        assertTrue(confirm(lines = listOf(aoDai)).itemsChanged)
        assertTrue(confirm(lines = listOf(vest, aoDai.copy(pricingType = "DAILY"))).itemsChanged)
    }

    @Test
    fun `line order does not count`() {
        assertFalse(confirm(lines = listOf(aoDai, vest)).itemsChanged)
    }

    @Test
    fun `nothing collected hides the paid row`() {
        assertNull(confirm(original = original(paid = 0.0)).paid)
    }

    @Test
    fun `no snapshot means no tags`() {
        val confirm = confirm(lines = listOf(vest.copy(quantity = 5)), returnDate = LocalDate.of(2026, 10, 9), original = null)
        assertNull(confirm.number)
        assertNull(confirm.paid)
        assertFalse(confirm.datesChanged)
        assertFalse(confirm.itemsChanged)
    }

    @Test
    fun `sale edit has no dates row`() {
        val saleLines = listOf(vest.copy(isSale = true), aoDai.copy(isSale = true))
        val confirm = confirm(lines = saleLines, original = original(lines = saleLines, isSale = true), isSale = true)
        assertTrue(confirm.isSale)
        assertNull(confirm.range)
        assertNull(confirm.days)
        assertFalse(confirm.datesChanged)
        assertFalse(confirm.itemsChanged)
    }

    @Test
    fun `an edited order saves from its own sheet`() {
        assertEquals(CreateOrderSheet.CtaRoute.EDIT_SHEET, CreateOrderSheet.ctaRoute(editing = true))
    }

    // #677 — "Đã thu" and "Thu khi giao" on the save sheet (iOS ProductsV2Tests)

    private fun booked(payments: List<BalancePayment>, isSale: Boolean = false, lines: List<CartLine> = listOf(vest, aoDai)) =
        original(paid = payments.sumOf { it.amount }, lines = lines, isSale = isSale).copy(status = "RESERVED", payments = payments)

    private fun bookedConfirm(
        original: EditOrderSheet.Original,
        isSale: Boolean = false,
        total: Double = 900_000.0,
        deposit: Double = 300_000.0,
        securityDeposit: Double = 0.0,
    ) = EditOrderSheet.confirm(
        isSale = isSale, customerName = "Trần Văn Minh", pickup = pickup, returnDate = ret,
        lines = listOf(vest.copy(quantity = 2), aoDai), total = total, original = original,
        deposit = deposit, securityDeposit = securityDeposit,
    )

    @Test
    fun `a deposit-only order shows the deposit as collected`() {
        val confirm = bookedConfirm(booked(emptyList()))
        assertEquals("bug B: a booking deposit alone shows Đã thu", 300_000.0, confirm.paid!!, 0.0)
        assertEquals(600_000.0, confirm.collectAtHandOver!!, 0.0)
    }

    @Test
    fun `deposit and completed pickup payments are collected`() {
        val payments = listOf(
            BalancePayment(100_000.0, "COMPLETED", "PICKUP"),
            BalancePayment(50_000.0, "PENDING", "PICKUP"),
            BalancePayment(20_000.0, "COMPLETED", "RETURN_ADJUSTMENT"),
        )
        val confirm = bookedConfirm(booked(payments))
        assertEquals(400_000.0, confirm.paid!!, 0.0)
        // The hand-over formula with the new total
        assertEquals(OrderDetailLogic.handOver(900_000.0, 300_000.0, 0.0, payments).collectNow, confirm.collectAtHandOver!!, 0.0)
        assertEquals(500_000.0, confirm.collectAtHandOver!!, 0.0)
    }

    @Test
    fun `the chan is never collected but is asked at hand-over`() {
        val confirm = bookedConfirm(booked(listOf(BalancePayment(100_000.0, "COMPLETED", "PICKUP"))), securityDeposit = 500_000.0)
        assertEquals("thế chân is not in Đã thu", 400_000.0, confirm.paid!!, 0.0)
        assertEquals(1_000_000.0, confirm.collectAtHandOver!!, 0.0)
    }

    @Test
    fun `a sale counts its sale payments and has no hand-over row`() {
        val saleLines = listOf(vest.copy(isSale = true), aoDai.copy(isSale = true))
        val payments = listOf(BalancePayment(200_000.0, "COMPLETED", "SALE"), BalancePayment(70_000.0, "COMPLETED", "PICKUP"))
        val confirm = bookedConfirm(booked(payments, isSale = true, lines = saleLines), isSale = true)
        assertEquals(200_000.0, confirm.paid!!, 0.0)
        assertNull(confirm.collectAtHandOver)
    }

    @Test
    fun `a picked-up rental or an older draft has no hand-over row`() {
        assertNull(bookedConfirm(booked(emptyList()).copy(status = "PICKUPED")).collectAtHandOver)
        // A draft saved before #677: all its payments count, and no status
        val old = bookedConfirm(original(paid = 200_000.0))
        assertEquals(500_000.0, old.paid!!, 0.0)
        assertNull(old.collectAtHandOver)
    }

    // #1762 — "Thu thêm / Trả khách khi nhận trả" of a rented order (spec.md money examples; iOS `EditOrderSheetLogic.atReturn`)

    /** Order R: Váy A DAILY 100.000 × 1, 3 days, T = P = 300.000, D = 100.000 (booking deposit), handed over */
    private fun rented(
        total: Double = 300_000.0, pickupTotal: Double? = 300_000.0, deposit: Double = 100_000.0, security: Double = 0.0,
        late: Double = 0.0, damage: Double = 0.0, payments: List<BalancePayment> = emptyList(), status: String = "PICKUPED",
    ) = original().copy(
        status = status, payments = payments, totalAmount = total, pickupTotal = pickupTotal, depositAmount = deposit,
        securityDeposit = security, lateFee = late, damageFee = damage,
    )

    private fun net(newTotal: Double, original: EditOrderSheet.Original?, security: Double = original?.securityDeposit ?: 0.0) =
        EditOrderSheet.atReturn(false, newTotal, security, original)

    private fun assertAtReturn(kind: EditOrderSheet.AtReturn.Kind, amount: Double, row: EditOrderSheet.AtReturn?) {
        assertEquals(kind, row!!.kind)
        assertEquals(amount, row.amount, 0.0)
    }

    @Test
    fun `M1 to M7 the return row for an order that is out`() {
        val collect = EditOrderSheet.AtReturn.Kind.COLLECT
        val refund = EditOrderSheet.AtReturn.Kind.REFUND
        assertAtReturn(collect, 200_000.0, net(500_000.0, rented())) // M1 return +2 days
        assertAtReturn(refund, 800_000.0, net(500_000.0, rented(security = 1_000_000.0))) // M2 with thế chân
        assertAtReturn(refund, 100_000.0, net(200_000.0, rented())) // M3 return today
        assertAtReturn(collect, 90_000.0, net(390_000.0, rented())) // M4 add Khăn C
        assertAtReturn(refund, 150_000.0, net(300_000.0, rented(total = 450_000.0, pickupTotal = 450_000.0))) // M5 remove Vest B
        assertAtReturn(collect, 60_000.0, net(360_000.0, rented())) // M6 swap
        assertAtReturn(refund, 60_000.0, net(240_000.0, rented())) // M7 lower price
    }

    @Test
    fun `M8 after a discount the row is the rent change, and Nhan tra adds the surcharge`() {
        val saved = rented(total = 500_000.0)
        assertAtReturn(EditOrderSheet.AtReturn.Kind.COLLECT, 150_000.0, net(450_000.0, saved))
        assertEquals(180_000.0, OrderDetailLogic.returnMoney(0.0, 30_000.0, 0.0, emptyList(), 100_000.0, 450_000.0, 300_000.0).net, 0.0)
    }

    @Test
    fun `M9 a deposit above the rent at hand-over comes back at return and nets the rent change`() {
        val row = net(500_000.0, rented(deposit = 500_000.0))
        assertAtReturn(EditOrderSheet.AtReturn.Kind.NOTHING, 0.0, row)
        assertEquals(0.0, row!!.net, 0.0)
    }

    @Test
    fun `M10 and M11 an order without a hand-over total uses the total it was loaded with`() {
        assertAtReturn(EditOrderSheet.AtReturn.Kind.COLLECT, 200_000.0, net(500_000.0, rented(pickupTotal = null)))
        // the API stored P = 300.000 on the first save; the second edit reads it
        assertAtReturn(EditOrderSheet.AtReturn.Kind.COLLECT, 100_000.0, net(400_000.0, rented(total = 500_000.0, pickupTotal = 300_000.0)))
    }

    @Test
    fun `M12 the mockup order 482913`() {
        val order = rented(total = 900_000.0, pickupTotal = 900_000.0, deposit = 300_000.0, security = 1_000_000.0)
        assertAtReturn(EditOrderSheet.AtReturn.Kind.REFUND, 1_500_000.0, net(400_000.0, order))
    }

    @Test
    fun `stored late and damage fees and settled payments are part of the row`() {
        val settled = listOf(BalancePayment(50_000.0, "COMPLETED", "RETURN_ADJUSTMENT"), BalancePayment(70_000.0, "PENDING", "RETURN_ADJUSTMENT"))
        // 20.000 + 10.000 + 200.000 − 0 − 50.000 (completed RETURN_ADJUSTMENT only)
        assertAtReturn(EditOrderSheet.AtReturn.Kind.COLLECT, 180_000.0, net(500_000.0, rented(late = 20_000.0, damage = 10_000.0, payments = settled)))
    }

    @Test
    fun `the row is only for a rental that is out`() {
        assertNull(net(500_000.0, rented(status = "RESERVED")))
        assertNull(net(500_000.0, null))
        assertNull(EditOrderSheet.atReturn(true, 500_000.0, 0.0, rented()))
        assertNull(net(500_000.0, rented(status = "RETURNED")))
    }

    @Test
    fun `the confirm sheet carries the row instead of Thu khi giao`() {
        val confirm = EditOrderSheet.confirm(
            isSale = false, customerName = "Trần Văn Minh", pickup = pickup, returnDate = ret, lines = listOf(vest, aoDai),
            total = 500_000.0, original = rented(), deposit = 100_000.0, securityDeposit = 0.0,
        )
        assertAtReturn(EditOrderSheet.AtReturn.Kind.COLLECT, 200_000.0, confirm.atReturn)
        assertNull(confirm.collectAtHandOver)
        assertNull("a booked order has no return row", bookedConfirm(booked(emptyList())).atReturn)
    }

    // #677 — the Home cart bar

    @Test
    fun `the cart bar says edit order while editing`() {
        assertEquals(EditOrderSheet.CartBarAction.Create, EditOrderSheet.cartBarAction(editing = false, original = original()))
        assertEquals(EditOrderSheet.CartBarAction.Edit("482913"), EditOrderSheet.cartBarAction(editing = true, original = original()))
        assertEquals(EditOrderSheet.CartBarAction.Edit(null), EditOrderSheet.cartBarAction(editing = true, original = null))
    }

    // #677 — the cart's ⋯ menu (board gio-menu)

    @Test
    fun `the cart more menu is hidden while editing and disabled when empty`() {
        val logic = com.anyrent.pos.domain.products.CartV2Logic
        assertNull(logic.moreMenu(editing = true, itemCount = 3, isSale = false, datesReady = true))
        assertEquals(com.anyrent.pos.domain.products.CartV2Logic.MoreMenu(shareEnabled = false, clearEnabled = false), logic.moreMenu(false, 0, isSale = true, datesReady = true))
        assertEquals(com.anyrent.pos.domain.products.CartV2Logic.MoreMenu(shareEnabled = true, clearEnabled = true), logic.moreMenu(false, 2, isSale = false, datesReady = true))
        // A rental without dates cannot be quoted yet, but can be cleared
        assertEquals(com.anyrent.pos.domain.products.CartV2Logic.MoreMenu(shareEnabled = false, clearEnabled = true), logic.moreMenu(false, 2, isSale = false, datesReady = false))
        assertEquals(com.anyrent.pos.domain.products.CartV2Logic.MoreMenu(shareEnabled = true, clearEnabled = true), logic.moreMenu(false, 1, isSale = true, datesReady = false))
    }
}
