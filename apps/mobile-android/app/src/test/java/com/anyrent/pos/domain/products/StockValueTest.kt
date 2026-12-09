package com.anyrent.pos.domain.products

import com.anyrent.pos.data.model.Product
import com.anyrent.pos.data.model.ProductOutletStock
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #1745 Vốn hàng, iOS `StockValueLogicTests`: who sees it, the query, the summary rules, paging and the parser.
 * Example shop (mockup): 3 products · 17 units · cost 38.000.000 (1 missing) · earned 34.000.000.
 */
class StockValueTest {
    private val summary = StockValueSummary(productCount = 3, unitCount = 17, costTotal = 38_000_000.0, missingCostCount = 1, rentEarned = 34_000_000.0)

    @Test
    fun ownerAndBranchManagerOnly() {
        assertTrue(StockValueLogic.isVisible("MERCHANT"))
        assertTrue(StockValueLogic.isVisible("OUTLET_ADMIN"))
        for (role in listOf("OUTLET_STAFF", "OUTLET_INVENTORY", "ADMIN", null)) assertFalse(role, StockValueLogic.isVisible(role))
        assertTrue(StockValueLogic.canPickBranch("MERCHANT", 2))
        assertFalse(StockValueLogic.canPickBranch("MERCHANT", 1))
        assertFalse(StockValueLogic.canPickBranch("OUTLET_ADMIN", 3))
    }

    @Test
    fun path() {
        assertEquals("/api/analytics/stock-value?page=1&limit=50", StockValueLogic.path(null))
        assertEquals("/api/analytics/stock-value?page=1&limit=1&outletIds=2&productId=11", StockValueLogic.path(2, productId = 11, limit = 1))
        assertEquals("/api/analytics/stock-value?page=3&limit=50&outletIds=4", StockValueLogic.path(4, page = 3))
    }

    @Test
    fun detailBoxFollowsTheStockLine() {
        val product = Product(
            id = 11, name = "Váy cưới", barcode = null, rentPrice = 0.0, salePrice = null, stock = 2, available = 1, renting = 1,
            categoryId = null, categoryName = null, imageUrl = null, outletStock = listOf(ProductOutletStock(2, 2, 1, 1)),
        )
        // Merchant: its working branch when the product has a row there (as ProductStock.counts), else the whole shop
        assertEquals(2, StockValueLogic.detailOutletId("MERCHANT", 2, product))
        assertNull(StockValueLogic.detailOutletId("MERCHANT", 4, product))
        assertNull(StockValueLogic.detailOutletId("MERCHANT", null, product))
        // Outlet users: the API scopes them
        assertNull(StockValueLogic.detailOutletId("OUTLET_ADMIN", 2, product))
    }

    @Test
    fun summaryRules() {
        assertFalse(StockValueLogic.lacksEveryCost(summary))
        assertEquals(1, StockValueLogic.missingCount(summary))
        assertNull(StockValueLogic.missingCount(summary.copy(missingCostCount = 0)))
        // No product has a cost: "—", no missing line, the box that says how to enter one
        val none = StockValueSummary(productCount = 2, unitCount = 7, costTotal = 0.0, missingCostCount = 2, rentEarned = 7_500_000.0)
        assertTrue(StockValueLogic.lacksEveryCost(none))
        assertNull(StockValueLogic.missingCount(none))
        // An empty shop is not "every cost missing"
        assertFalse(StockValueLogic.lacksEveryCost(StockValueSummary()))
    }

    @Test
    fun paging() {
        val first = StockValuePage(summary, emptyList(), page = 1, limit = 50, total = 120, totalPages = 3)
        assertEquals(2, StockValueLogic.nextPage(50, first))
        val last = StockValuePage(summary, emptyList(), page = 3, limit = 50, total = 120, totalPages = 3)
        assertNull(StockValueLogic.nextPage(120, last))
    }

    @Test
    fun parsesTheApiAnswerWithNulls() {
        val data = JSONObject(
            """
            {"summary":{"productCount":3,"unitCount":17,"costTotal":38000000,"missingCostCount":1,"rentEarned":34000000},
             "items":[
               {"id":11,"name":"Váy cưới trắng đuôi dài","image":"https://img/a.jpg","category":"Váy cưới","units":2,
                "costPrice":15000000,"costTotal":30000000,"rentEarned":18000000},
               {"id":13,"name":"Vest nam xanh than","image":null,"category":null,"units":5,"costPrice":null,"costTotal":null,"rentEarned":4000000}
             ],
             "page":1,"limit":50,"total":3,"totalPages":1}
            """.trimIndent(),
        )
        val page = StockValueLogic.parse(data)
        assertEquals(summary, page.summary)
        assertEquals(
            StockValueItem(11, "Váy cưới trắng đuôi dài", "https://img/a.jpg", "Váy cưới", 2, 15_000_000.0, 30_000_000.0, 18_000_000.0),
            page.items[0],
        )
        // JSON null stays null (not NaN, not "null")
        assertEquals(StockValueItem(13, "Vest nam xanh than", null, null, 5, null, null, 4_000_000.0), page.items[1])
        assertEquals(3, page.total)
        assertEquals(1, page.totalPages)
    }
}
