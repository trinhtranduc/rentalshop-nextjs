package com.anyrent.pos.domain.products

import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.data.model.ProductGroup
import com.anyrent.pos.data.model.ProductOutletStock
import com.anyrent.pos.domain.products.ProductVariants.NameIssue
import com.anyrent.pos.domain.products.ProductVariants.VariantDraft
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1305 sản phẩm con (loại): grouping, sums, picker rules, names, the form's rows and what a save sends */
class ProductVariantsTest {

    /** #1840: the form's loại rows show the branch in use, not every branch (Main Branch 23, Outlet 2 6) */
    @Test
    fun formRowsShowTheBranchInUse() {
        val first = VariantDraft(key = "p30", id = 30, stock = mapOf(1 to 23, 3 to 6))
        val added = VariantDraft(key = "n1", stock = mapOf(1 to 1))
        assertEquals(23, ProductVariants.quantityAt(first, 1))
        assertEquals(24, ProductVariants.mainQuantity(listOf(first, added), 1))
        // + on the first row edits only Main Branch; Outlet 2 keeps its 6
        val more = ProductVariants.withQuantity(first, 1, 24)
        assertEquals(24, ProductVariants.quantityAt(more, 1))
        assertEquals(6, more.stock[3])
    }
    private fun variant(
        id: Int,
        label: String?,
        stock: Int = 3,
        renting: Int = 0,
        today: Int? = null,
        barcode: String? = "B$id",
        ownPrice: Boolean = false,
        outletId: Int = 7,
        group: ProductGroup? = null,
    ) = Product(
        id = id, name = "Áo dài · ${label ?: id}", barcode = barcode, rentPrice = 300_000.0, salePrice = null,
        stock = stock, available = stock - renting, renting = renting, categoryId = null, categoryName = null, imageUrl = null,
        outletStock = listOf(ProductOutletStock(outletId, stock, renting, stock - renting)),
        effectiveAvailableToday = today, groupId = if (label != null) 1 else null, variantName = label, ownPrice = ownPrice, group = group,
    )

    private val s = variant(10, "S", stock = 2, today = 2)
    private val m = variant(11, "M", stock = 3, renting = 1, today = 2)
    private val l = variant(12, "L", stock = 1, renting = 1, today = 0)
    private val group = ProductGroup(1, "Áo dài", listOf(s, m, l))
    private val main = s.copy(group = group)

    // List row (rule 17)

    @Test
    fun `a grouped row is one main product named without its loại`() {
        assertTrue(ProductVariants.isMain(main))
        assertEquals("Áo dài", ProductVariants.displayName(main))
        assertEquals(listOf(10, 11, 12), ProductVariants.variantsOf(main).map { it.id })
        assertEquals("S", ProductVariants.variantLabel(s))
    }

    @Test
    fun `a plain product is its own single loại and keeps its name`() {
        val plain = variant(5, null)
        assertFalse(ProductVariants.isMain(plain))
        assertEquals(plain.name, ProductVariants.displayName(plain))
        assertEquals(listOf(5), ProductVariants.variantsOf(plain).map { it.id })
        assertNull(ProductVariants.rowSummary(plain, 7))
    }

    @Test
    fun `N loại and Còn x over y add up the loại`() {
        val summary = ProductVariants.rowSummary(main, 7)!!
        assertEquals(3, summary.count)
        assertEquals(4, summary.free) // 2 + 2 + 0 today
        assertEquals(6, summary.total) // 2 + 3 + 1 units at the branch
    }

    @Test
    fun `the cart count of a main product adds every loại and no other product`() {
        assertEquals(3, ProductVariants.cartCount(main, mapOf(10 to 1, 12 to 2, 99 to 5)))
        assertEquals(0, ProductVariants.cartCount(main, emptyMap()))
    }

    // Chọn loại (rules 18, 19)

    @Test
    fun `plus stops at the free count unless the shop lets orders overlap`() {
        assertTrue(ProductVariants.canRaise(free = 2, picked = 1, allowOverlap = false))
        assertFalse(ProductVariants.canRaise(free = 2, picked = 2, allowOverlap = false))
        assertTrue(ProductVariants.canRaise(free = 2, picked = 2, allowOverlap = true))
        assertTrue(ProductVariants.canRaise(free = null, picked = 9, allowOverlap = false)) // not read yet
    }

    @Test
    fun `a loại with nothing free is dimmed unless the shop lets orders overlap`() {
        assertTrue(ProductVariants.isDimmed(0, allowOverlap = false))
        assertFalse(ProductVariants.isDimmed(0, allowOverlap = true))
        assertFalse(ProductVariants.isDimmed(1, allowOverlap = false))
        assertFalse(ProductVariants.isDimmed(null, allowOverlap = false))
    }

    @Test
    fun `the button counts the picked units and adds only loại above zero, in the sheet's order`() {
        val picked = mapOf(12 to 2, 10 to 1, 11 to 0)
        assertEquals(3, ProductVariants.pickedUnits(picked))
        assertEquals(listOf(10 to 1, 12 to 2), ProductVariants.picks(listOf(s, m, l), picked).map { it.first.id to it.second })
        assertEquals(0, ProductVariants.pickedUnits(emptyMap()))
    }

    @Test
    fun `a scanned barcode finds the loại inside a grouped row, ignoring case and spaces`() {
        assertEquals(11, ProductVariants.scanned(listOf(main), " b11 ")?.id)
        assertEquals(10, ProductVariants.scanned(listOf(main), "B10")?.id) // the first loại too
        assertNull(ProductVariants.scanned(listOf(main), "nope"))
        assertNull(ProductVariants.scanned(listOf(main), "  "))
        // a plain row has no group: the plain barcode match handles it
        assertNull(ProductVariants.scanned(listOf(variant(5, null, barcode = "P5")), "P5"))
    }

    // Names (rule 6)

    @Test
    fun `a loại name is not blank, at most 40 characters and not a repeat of another, ignoring case`() {
        assertEquals(NameIssue.REQUIRED, ProductVariants.nameIssue("   ", emptyList()))
        assertEquals(NameIssue.TOO_LONG, ProductVariants.nameIssue("x".repeat(41), emptyList()))
        assertNull(ProductVariants.nameIssue("x".repeat(40), emptyList()))
        assertEquals(NameIssue.DUPLICATE, ProductVariants.nameIssue(" s ", listOf("S", "M")))
        assertNull(ProductVariants.nameIssue("XL", listOf("S", "M")))
    }

    @Test
    fun `the first problem of the rows is found with its index`() {
        val rows = listOf(
            VariantDraft("a", name = "S"), VariantDraft("b", name = "M"), VariantDraft("c", name = "m"), VariantDraft("d", name = ""),
        )
        assertEquals(1 to NameIssue.DUPLICATE, ProductVariants.firstIssue(rows)) // M is repeated by the row after it: the first row of the pair
        assertNull(ProductVariants.firstIssue(rows.take(2)))
    }

    // Form block (rule 21)

    @Test
    fun `the main quantity is the sum of the loại`() {
        val rows = listOf(
            VariantDraft("a", name = "S", stock = mapOf(7 to 2, 8 to 1)),
            VariantDraft("b", name = "M", stock = mapOf(7 to 3)),
        )
        assertEquals(6, ProductVariants.mainQuantity(rows))
        assertEquals(5, ProductVariants.mainQuantity(rows, outletId = 7))
        assertEquals(0, ProductVariants.mainQuantity(emptyList()))
    }

    @Test
    fun `the stepper writes one branch and never goes below zero`() {
        val row = VariantDraft("a", name = "S", stock = mapOf(7 to 2, 8 to 1))
        assertEquals(mapOf(7 to 5, 8 to 1), ProductVariants.withQuantity(row, 7, 5).stock)
        assertEquals(0, ProductVariants.quantityAt(ProductVariants.withQuantity(row, 7, -3), 7))
    }

    @Test
    fun `the first loại note shows only for a saved plain product that got its first new row`() {
        val first = VariantDraft("p1", id = 1, name = "", stock = mapOf(7 to 4))
        val added = VariantDraft("n1", name = "")
        assertTrue(ProductVariants.showsFirstVariantNote(true, listOf(first, added)))
        assertFalse(ProductVariants.showsFirstVariantNote(false, listOf(first, added))) // a new product, or one with no units
        assertFalse(ProductVariants.showsFirstVariantNote(true, emptyList()))
        // a main product that already has two saved loại does not say it
        assertFalse(ProductVariants.showsFirstVariantNote(true, listOf(first, VariantDraft("p2", id = 2, name = "M"), added)))
    }

    @Test
    fun `at most 50 loại`() {
        assertTrue(ProductVariants.canAddMore(List(49) { VariantDraft("k$it", name = "v$it") }))
        assertFalse(ProductVariants.canAddMore(List(50) { VariantDraft("k$it", name = "v$it") }))
    }

    @Test
    fun `a saved loại becomes a draft with its stock per branch, barcode and own price`() {
        val own = variant(20, "XL", stock = 4, renting = 2, ownPrice = true).copy(rentPrice = 450_000.0)
        val draft = ProductVariants.draftOf(own)
        assertEquals(20, draft.id)
        assertEquals("XL", draft.name)
        assertEquals(mapOf(7 to 4), draft.stock)
        assertEquals("B20", draft.barcode)
        assertTrue(draft.ownPrice)
        assertEquals(450_000.0, draft.price!!, 0.0)
        assertEquals(2, draft.renting)
        assertTrue(draft.isSaved)
        // a loại on the group price shows no price of its own
        assertNull(ProductVariants.draftOf(s).price)
    }

    @Test
    fun `a row below its units on rent is refused only when it lowers the saved quantity`() {
        val row = VariantDraft("a", id = 1, name = "S", stock = mapOf(7 to 1), renting = 2)
        assertTrue(ProductVariants.belowRented(row, 7, savedQuantity = 3))
        assertFalse(ProductVariants.belowRented(row, 7, savedQuantity = 1)) // #1788: the shop was already below, saving a rename is fine
        assertFalse(ProductVariants.belowRented(row.copy(renting = 0), 7, savedQuantity = 3))
    }

    @Test
    fun `a draft made before the branch was known moves to that branch`() {
        val row = VariantDraft("a", name = "S", stock = mapOf(ProductVariants.UNSET_OUTLET to 2))
        assertEquals(mapOf(7 to 2), ProductVariants.resolveOutlet(row, 7).stock)
        assertEquals(row, ProductVariants.resolveOutlet(row, null))
    }

    // What a save sends

    @Test
    fun `the new loại go out with their stock, barcode and own price only for a role that sets prices`() {
        val rows = listOf(
            VariantDraft("a", id = 1, name = "S", stock = mapOf(7 to 2)), // saved: not sent as new
            VariantDraft("b", name = " M ", stock = mapOf(7 to 3, 8 to 1), barcode = " 123 ", ownPrice = true, price = 350_000.0),
            VariantDraft("c", name = "L"),
        )
        val sent = ProductVariants.newVariantsJson(rows, fallbackOutletId = 7, canSetPrice = true)
        assertEquals(2, sent.length())
        val m = sent.getJSONObject(0)
        assertEquals("M", m.getString("variantName"))
        assertEquals("123", m.getString("barcode"))
        assertTrue(m.getBoolean("ownPrice"))
        assertEquals(350_000.0, m.getDouble("rentPrice"), 0.0)
        assertEquals(2, m.getJSONArray("outletStock").length())
        // no stock typed: a 0 row at the branch, so a branch role still sends one
        val l = sent.getJSONObject(1)
        assertEquals(7, l.getJSONArray("outletStock").getJSONObject(0).getInt("outletId"))
        assertEquals(0, l.getJSONArray("outletStock").getJSONObject(0).getInt("stock"))
        assertFalse(l.has("ownPrice"))
        assertFalse(l.has("barcode"))
        // OUTLET roles without prices never send "Giá riêng"
        val noPrice = ProductVariants.newVariantsJson(rows, 7, canSetPrice = false).getJSONObject(0)
        assertFalse(noPrice.has("ownPrice"))
        assertFalse(noPrice.has("rentPrice"))
    }

    @Test
    fun `a saved loại sends only what changed`() {
        val was = VariantDraft("a", id = 1, name = "S", stock = mapOf(7 to 2, 8 to 1), barcode = "B1")
        assertEquals(0, ProductVariants.changesJson(was, was, "FIXED", true).length())
        val stockOnly = ProductVariants.changesJson(was, was.copy(stock = mapOf(7 to 5, 8 to 1)), "FIXED", true)
        assertEquals(1, stockOnly.length())
        val rows = stockOnly.getJSONArray("outletStock")
        assertEquals(1, rows.length()) // only the branch that moved
        assertEquals(7, rows.getJSONObject(0).getInt("outletId"))
        assertEquals(5, rows.getJSONObject(0).getInt("stock"))
        val barcode = ProductVariants.changesJson(was, was.copy(barcode = " B9 "), "FIXED", true)
        assertEquals("B9", barcode.getString("barcode"))
        assertFalse(barcode.has("outletStock"))
    }

    @Test
    fun `Giá riêng on sends the price with its option, off sends only the switch, and a role without prices sends neither`() {
        val was = VariantDraft("a", id = 1, name = "S", stock = mapOf(7 to 2))
        val on = ProductVariants.changesJson(was, was.copy(ownPrice = true, price = 400_000.0), "DAILY", true)
        assertTrue(on.getBoolean("ownPrice"))
        assertEquals(400_000.0, on.getDouble("rentPrice"), 0.0)
        val option = on.getJSONArray("pricingOptions").getJSONObject(0)
        assertEquals("DAILY", option.getString("type"))
        assertTrue(option.getBoolean("isDefault"))
        val ownWas = was.copy(ownPrice = true, price = 400_000.0)
        val off = ProductVariants.changesJson(ownWas, ownWas.copy(ownPrice = false), "FIXED", true)
        assertFalse(off.getBoolean("ownPrice"))
        assertFalse(off.has("rentPrice"))
        assertEquals(0, ProductVariants.changesJson(was, was.copy(ownPrice = true, price = 1.0), "FIXED", canSetPrice = false).length())
        // the same own price again is no change
        assertEquals(0, ProductVariants.changesJson(ownWas, ownWas.copy(), "FIXED", true).length())
    }

    // Detail (rule 23)

    @Test
    fun `Tất cả adds the free days of every loại`() {
        val all = ProductVariants.sumFree(
            listOf(mapOf("2026-12-18" to 2, "2026-12-19" to 1), mapOf("2026-12-18" to 3), mapOf("2026-12-19" to 4, "2026-12-20" to 1)),
        )
        assertEquals(mapOf("2026-12-18" to 5, "2026-12-19" to 5, "2026-12-20" to 1), all)
        assertTrue(ProductVariants.sumFree(emptyList()).isEmpty())
    }

    @Test
    fun `a main product shows the price of its first loại without Giá riêng`() {
        val own = variant(10, "S", ownPrice = true).copy(rentPrice = 999.0)
        val shared = variant(11, "M")
        assertEquals(11, ProductVariants.sharedPriceSource(ProductGroup(1, "x", listOf(own, shared))).id)
        assertEquals(10, ProductVariants.sharedPriceSource(ProductGroup(1, "x", listOf(own, own.copy(id = 12)))).id)
    }

    @Test
    fun `the list price says from when every loại has its own price, and reads the lowest`() {
        val a = variant(10, "S", ownPrice = true).copy(rentPrice = 500.0)
        val b = variant(11, "M", ownPrice = true).copy(rentPrice = 300.0)
        val (low, from) = ProductVariants.priceSource(ProductGroup(1, "x", listOf(a, b)))
        assertEquals(11, low.id)
        assertTrue(from)
        val (shared, notFrom) = ProductVariants.priceSource(ProductGroup(1, "x", listOf(a, variant(12, "L"))))
        assertEquals(12, shared.id)
        assertFalse(notFrom)
    }

    @Test
    fun `orders of several loại are listed once each, newest first, at most the limit`() {
        fun order(id: Int, pickup: String) = OrderSummary(
            id = id, orderNumber = "$id", orderType = "RENT", status = "RESERVED", totalAmount = 0.0, depositAmount = 0.0,
            customerName = null, customerPhone = null, pickupPlanAt = pickup, returnPlanAt = null, createdAt = null, notes = null,
        )
        val a = listOf(order(1, "2026-12-20T00:00:00Z"), order(2, "2026-12-25T00:00:00Z"))
        val b = listOf(order(2, "2026-12-25T00:00:00Z"), order(3, "2026-12-22T00:00:00Z"))
        val merged = ProductVariants.mergeOrders(listOf(a, b), { it.pickupPlanAt })
        assertEquals(listOf(2, 3, 1), merged.map { it.id })
        assertEquals(listOf(2), ProductVariants.mergeOrders(listOf(a, b), { it.pickupPlanAt }, limit = 1).map { it.id })
    }
}
