package com.anyrent.pos.domain.orders

import com.anyrent.pos.R
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.domain.money.ShopCurrency
import com.anyrent.pos.print.ThermalPrinter
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant

/**
 * #1750 the rent change of a Gia hạn (`totalAmount − pickupTotalAmount`, #505) is settled at return and the excess deposit is
 * measured against the rent at hand-over: the same numbers as the API's `computeOrderBalance`, the web
 * (tests/return-rent-change.test.ts) and iOS (`ReturnRentChangeTests`, `BillReturnRentChangeTests`). Cases R1–R7 of
 * .agent/changes/1750-return-rent-change/spec.md: T 700.000 after +200.000, P 500.000, D 200.000 unless said.
 */
class ReturnRentChangeTest {
    private fun money(
        total: Double = 700_000.0, pickupTotal: Double? = 500_000.0, deposit: Double = 200_000.0, collateral: Double = 0.0,
        surcharge: Double = 0.0, payments: List<BalancePayment> = emptyList(),
    ) = OrderDetailLogic.returnMoney(0.0, surcharge, collateral, payments, deposit, total, pickupTotal)

    private fun pair(m: ReturnMoney) = listOf(m.collect + 0.0, m.refund + 0.0) // + 0.0: no -0.0

    @Test
    fun `the return money is the server balance`() {
        assertEquals("R1", listOf(200_000.0, 0.0), pair(money()))
        assertEquals(200_000.0, money().rentChange, 0.0)
        assertEquals("R2", listOf(0.0, 750_000.0), pair(money(collateral = 1_000_000.0, surcharge = 50_000.0)))
        assertEquals("R3", listOf(0.0, 100_000.0), pair(money(total = 400_000.0)))
        assertEquals(-100_000.0, money(total = 400_000.0).rentChange, 0.0)
        assertEquals("R4 as before", listOf(50_000.0, 0.0), pair(money(pickupTotal = null, surcharge = 50_000.0)))
        assertEquals(0.0, money(pickupTotal = null).rentChange, 0.0)
        assertEquals("R5", listOf(100_000.0, 0.0), pair(money(deposit = 600_000.0)))
        assertEquals(100_000.0, money(deposit = 600_000.0).excessDeposit, 0.0)
        val settled = BalancePayment(200_000.0, "COMPLETED", "RETURN_ADJUSTMENT")
        assertEquals("R6", listOf(0.0, 0.0), pair(money(payments = listOf(settled))))
    }

    @Test
    fun `balance counts the rent change`() {
        val b = OrderDetailLogic.balance("RENT", "PICKUPED", 700_000.0, 200_000.0, 0.0, 0.0, 0.0, emptyList(), 500_000.0)
        assertEquals(200_000.0, b.amountDue, 0.0)
        assertEquals(0.0, b.refundDue, 0.0)
    }

    @Test
    fun `R7 the settle button of a received order counts it`() {
        val giveBack = money(collateral = 1_000_000.0, surcharge = 50_000.0)
        assertEquals(SettleButton(SettleKind.REFUND, 750_000.0), ItemsReceivedLogic.settleButton(giveBack.refund, giveBack.collect))
        val collect = money()
        assertEquals(SettleButton(SettleKind.COLLECT, 200_000.0), ItemsReceivedLogic.settleButton(collect.refund, collect.collect))
    }

    private fun block(
        status: String = "PICKUPED", total: Double = 700_000.0, pickupTotal: Double?, deposit: Double = 200_000.0,
        collateral: Double = 0.0, damage: Double = 0.0, collateralShown: Boolean = true,
    ) = OrderDetailLogic.moneyBlock(
        status, total, 0.0, total, deposit, collateral, 0.0, damage, emptyList(), null, collateralShown, null, ShopCurrency.VND, pickupTotal,
    )

    @Test
    fun `the money block of a rented order shows the rent change`() {
        val r2 = block(pickupTotal = 500_000.0, collateral = 1_000_000.0, damage = 50_000.0)
        assertEquals(
            listOf(
                OrderMoneyLine.Subtotal(700_000.0), OrderMoneyLine.RentalTotal(700_000.0), OrderMoneyLine.DamageFee(50_000.0),
                OrderMoneyLine.RentChange(200_000.0), OrderMoneyLine.CollateralBack(1_000_000.0),
            ),
            r2.lines,
        )
        assertEquals(OrderMoneyLine.GiveBackAtReturn(750_000.0), r2.returnLine)
        assertEquals(
            listOf(OrderMoneyLine.RentChange(200_000.0), OrderMoneyLine.CollectAtReturn(200_000.0)),
            block(pickupTotal = 500_000.0, collateralShown = false).lines.takeLast(2),
        )
        assertEquals(
            listOf(OrderMoneyLine.RentChange(-100_000.0), OrderMoneyLine.GiveBackAtReturn(100_000.0)),
            block(total = 400_000.0, pickupTotal = 500_000.0, collateralShown = false).lines.takeLast(2),
        )
        // #1490: "Đã cọc" shows when the deposit is above the rent at hand-over, so the refund can be read
        assertTrue(block(pickupTotal = 500_000.0, deposit = 600_000.0).lines.contains(OrderMoneyLine.DepositPaid(600_000.0)))
        // no hand-over total, or no change: as before
        for (pickupTotal in listOf(null, 700_000.0)) {
            assertFalse(block(pickupTotal = pickupTotal, damage = 50_000.0).lines.any { it is OrderMoneyLine.RentChange })
            assertEquals(OrderMoneyLine.CollectAtReturn(50_000.0), block(pickupTotal = pickupTotal, damage = 50_000.0).returnLine)
        }
        assertFalse(block(status = "RETURNED", pickupTotal = 500_000.0).lines.any { it is OrderMoneyLine.RentChange })
    }

    // ---- bills ------------------------------------------------------------------------------------------------------------

    private val names: Map<Int, String> =
        R.string::class.java.fields.filter { it.type == Int::class.javaPrimitiveType }.associate { it.getInt(null) to it.name }

    private fun table(dir: String): Map<String, String> {
        val xml = File("src/main/res/$dir/strings.xml").readText()
        return Regex("""<string name="([^"]+)"[^>]*>(.*?)</string>""", RegexOption.DOT_MATCHES_ALL).findAll(xml)
            .associate { it.groupValues[1] to it.groupValues[2].replace("\\'", "'").replace("&amp;", "&") }
    }

    private val vi = table("values-vi")
    private fun word(id: Int) = vi.getValue(names.getValue(id))

    private fun bill(
        status: String = "RETURNED", total: Double = 700_000.0, pickupTotal: Double? = 500_000.0, deposit: Double = 200_000.0,
        collateral: Double = 0.0, surcharge: Double = 0.0,
    ) = BillReturnRule.block("RENT", false, status, total, deposit, collateral, 0.0, surcharge, null, false, null, pickupTotal)

    private fun rows(b: BillReturnRule.Block?): List<String> =
        if (b == null) emptyList()
        else listOf(word(b.title)) + b.rows.map { "${word(it.label)} ${it.amount.toLong()}" } + "${word(b.resultLabel)} ${b.result.toLong()}"

    @Test
    fun `bill R1 only the extra rent shows the block`() {
        assertEquals(listOf("Khi nhận trả", "Tiền thuê thay đổi 200000", "Thu thêm 200000"), rows(bill()))
        assertEquals(listOf("Khi nhận trả", "Tiền thuê thay đổi 200000", "Thu thêm 200000"), rows(bill(status = "PICKUPED")))
        assertTrue(bill()!!.rows.last().signed)
    }

    @Test
    fun `bill R2 R3 R5`() {
        val r2 = bill(collateral = 1_000_000.0, surcharge = 50_000.0)
        assertEquals(listOf("Khi nhận trả", "Thế chân 1000000", "Phụ thu 50000", "Tiền thuê thay đổi 200000", "Trả khách 750000"), rows(r2))
        assertTrue(r2!!.givesBack)
        assertEquals(listOf("Khi nhận trả", "Tiền thuê thay đổi -100000", "Trả khách 100000"), rows(bill(total = 400_000.0)))
        assertEquals(
            listOf("Khi nhận trả", "Cọc dư 100000", "Tiền thuê thay đổi 200000", "Thu thêm 100000"),
            rows(bill(deposit = 600_000.0)),
        )
    }

    @Test
    fun `bill without a hand-over total or a change keeps cases A to H`() {
        assertNull(bill(pickupTotal = null))
        assertNull(bill(pickupTotal = 700_000.0))
        assertNull(bill(pickupTotal = null, collateral = 1_000_000.0))
        assertEquals(listOf("Khi nhận trả", "Phụ thu 150000", "Thu thêm 150000"), rows(bill(pickupTotal = null, surcharge = 150_000.0)))
    }

    private fun order(total: Double = 700_000.0, pickupTotal: Double? = 500_000.0, collateral: Double = 0.0, surcharge: Double = 0.0) =
        OrderDetail(
            summary = OrderSummary(
                id = 7, orderNumber = "175001", orderType = "RENT", status = "PICKUPED", totalAmount = total, depositAmount = 200_000.0,
                customerName = "Chị Mai", customerPhone = null, pickupPlanAt = "2026-12-05T03:00:00.000Z",
                returnPlanAt = "2026-12-10T03:00:00.000Z", createdAt = "2026-12-01T07:30:00.000Z", notes = null,
            ),
            items = listOf(OrderItem(id = 1, productId = 7, productName = "Áo dài trắng thêu", quantity = 1, unitPrice = total, totalPrice = total)),
            customerId = 1, payments = emptyList(), securityDeposit = collateral, damageFee = surcharge, pickupTotalAmount = pickupTotal,
        )

    private val shop = ShareShop("Lan Anh Bridal", "Chi nhánh Quận 3", "0901 234 567", "45 Võ Văn Tần, Quận 3, TP.HCM")

    private fun flat(o: OrderDetail): List<String> =
        OrderShareModel.from(o, shop, vi = true, now = Instant.parse("2026-12-09T07:00:00Z"), currency = ShopCurrency.VND).money.mapNotNull { entry ->
            when (entry) {
                is ShareMoney.Row -> "${word((entry.row.label as ShareText.Res).id)}|${entry.row.value}"
                is ShareMoney.Heading -> "HEADING ${word((entry.title as ShareText.Res).id)}"
                is ShareMoney.GiveBack -> "GIVEBACK ${word((entry.label as ShareText.Res).id)}|${entry.value}"
                is ShareMoney.Collect -> "COLLECT ${word((entry.label as ShareText.Res).id)}|${entry.value}"
                else -> null
            }
        }

    @Test
    fun `the share image shows the signed row`() {
        assertEquals(listOf("HEADING Khi nhận trả", "Tiền thuê thay đổi|+ 200.000đ", "COLLECT Thu thêm|200.000đ"), flat(order()).takeLast(3))
        assertEquals(
            listOf("HEADING Khi nhận trả", "Tiền thuê thay đổi|− 100.000đ", "GIVEBACK Trả khách|100.000đ"),
            flat(order(total = 400_000.0)).takeLast(3),
        )
        assertFalse("no hand-over total: as before", flat(order(pickupTotal = null)).any { it.startsWith("HEADING") })
    }

    /**
     * #1750 (found in the e2e run): once handed over, "Thu khi giao" is the rent at hand-over minus the deposit, so the image
     * does not count the rent change twice (200.000 deposit + 300.000 at hand-over + 200.000 at return = the new 700.000)
     */
    @Test
    fun `Thu khi giao of a handed-over order is the rent at hand-over`() {
        val collects = { o: OrderDetail -> flat(o).filter { it.startsWith("COLLECT") } }
        assertEquals(listOf("COLLECT Thu khi giao|300.000đ", "COLLECT Thu thêm|200.000đ"), collects(order()))
        val returned = order().let { it.copy(summary = it.summary.copy(status = "RETURNED")) }
        assertEquals("COLLECT Thu khi giao|300.000đ", collects(returned).first())
        // booked: nothing went out yet, the total counts (as before)
        val booked = order().let { it.copy(summary = it.summary.copy(status = "RESERVED")) }
        assertEquals(listOf("COLLECT Thu khi giao|500.000đ"), collects(booked))
        // no hand-over total (handed over before #505): as before
        assertEquals(listOf("COLLECT Thu khi giao|500.000đ"), collects(order(pickupTotal = null)))
    }

    private val ids: (ShareText) -> String = { t -> if (t is ShareText.Res) "R${t.id}" else (t as? ShareText.Plain)?.text.orEmpty() }

    @Test
    fun `the printed bill shows the signed row`() {
        val config = ThermalPrinter.Config(ip = "")
        val bill = String(ThermalPrinter.buildOrderReceipt(config, order(collateral = 1_000_000.0, surcharge = 50_000.0), planText = ids), Charsets.UTF_8)
        assertTrue(bill, bill.contains("R${R.string.detail_rent_change}: +200.000"))
        assertTrue(bill, bill.contains("R${R.string.bill_return_give_back}: 750.000"))
        val lowered = String(ThermalPrinter.buildOrderReceipt(config, order(total = 400_000.0), planText = ids), Charsets.UTF_8)
        assertTrue(lowered, lowered.contains("R${R.string.detail_rent_change}: -100.000"))
    }

    // ---- GET /api/orders/{id} sends pickupTotalAmount (#505): a number, null, or nothing on an older API --------------

    private fun detail(extra: String): OrderDetail {
        val answer = """{"success":true,"data":{"id":7,"orderNumber":"175001","orderType":"RENT","status":"PICKUPED",
            "totalAmount":700000,"depositAmount":200000,"securityDeposit":0,"lateFee":0,"damageFee":0$extra,
            "pickupPlanAt":"2026-12-05T03:00:00.000Z","returnPlanAt":"2026-12-10T03:00:00.000Z","orderItems":[],"payments":[]}}"""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(answer.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api = ApiClient(baseUrl = "https://example.test", tokenProvider = { "token" }, onUnauthorized = {}, client = client, appVersion = "1.0.0")
        return api.getOrder(7).getOrThrow()
    }

    @Test
    fun `the detail reads the hand-over total`() {
        assertEquals(500_000.0, detail(""","pickupTotalAmount":500000""").pickupTotalAmount!!, 0.0)
        assertNull(detail(""","pickupTotalAmount":null""").pickupTotalAmount)
        assertNull(detail("").pickupTotalAmount)
    }

    @Test
    fun `every language has the word`() {
        assertEquals("Tiền thuê thay đổi", table("values-vi")["detail_rent_change"])
        assertEquals("Rent change", table("values")["detail_rent_change"])
        val dirs = File("src/main/res").listFiles { f -> f.isDirectory && f.name.startsWith("values") && File(f, "strings.xml").exists() }!!
            .map { it.name }.filter { it != "values-night" }
        assertEquals(12, dirs.size)
        for (dir in dirs) assertFalse(dir, table(dir)["detail_rent_change"].isNullOrBlank())
    }
}
