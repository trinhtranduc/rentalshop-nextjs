package com.anyrent.pos.domain.products

import com.anyrent.pos.data.model.Product
import com.anyrent.pos.domain.outlet.CurrentOutletLogic
import org.json.JSONObject

/**
 * #1745 Vốn hàng: `GET /api/analytics/stock-value`. Products, units, cost total (cost × units) and the money earned
 * from rentals that were handed over, from the shop's start. Owner (whole shop or one branch) and branch manager
 * (own branch); staff never see it (same as the cost price). Same rules as iOS `StockValueLogic`.
 */
data class StockValueSummary(
    val productCount: Int = 0,
    val unitCount: Int = 0,
    /** Σ cost × units of the products that have a cost */
    val costTotal: Double = 0.0,
    val missingCostCount: Int = 0,
    val rentEarned: Double = 0.0,
)

data class StockValueItem(
    val id: Int,
    val name: String,
    val image: String?,
    val category: String?,
    val units: Int,
    /** null = no cost entered */
    val costPrice: Double?,
    val costTotal: Double?,
    val rentEarned: Double,
)

data class StockValuePage(
    val summary: StockValueSummary,
    val items: List<StockValueItem>,
    val page: Int = 1,
    val limit: Int = StockValueLogic.PAGE_SIZE,
    val total: Int = 0,
    val totalPages: Int = 1,
)

object StockValueLogic {
    const val PAGE_SIZE = 50

    /** The Cài đặt › Quản lý row and the product detail box: owner and branch manager only */
    fun isVisible(role: String?): Boolean = role == "MERCHANT" || role == "OUTLET_ADMIN"

    /** Branch picker on the screen: an owner with two or more active branches (same rule as the Home header) */
    fun canPickBranch(role: String?, activeCount: Int): Boolean = CurrentOutletLogic.canSwitch(role, activeCount)

    fun path(outletId: Int?, productId: Int? = null, page: Int = 1, limit: Int = PAGE_SIZE): String = buildString {
        append("/api/analytics/stock-value?page=").append(page).append("&limit=").append(limit)
        if (outletId != null) append("&outletIds=").append(outletId)
        if (productId != null) append("&productId=").append(productId)
    }

    /**
     * The product detail box uses the outlet of the stock line above it (`ProductStock.counts`): a merchant's working
     * branch when the product has a row there, else the whole shop. Outlet users are scoped by the API.
     */
    fun detailOutletId(role: String?, workingOutletId: Int?, product: Product): Int? =
        workingOutletId?.takeIf { id -> role == "MERCHANT" && product.outletStock.any { it.outletId == id } }

    /** Every listed product lacks a cost: the total is "—" and the screen shows how to enter one */
    fun lacksEveryCost(summary: StockValueSummary): Boolean =
        summary.productCount > 0 && summary.missingCostCount >= summary.productCount

    /** "n mẫu chưa nhập giá vốn, chưa cộng vào" when some (not all) products lack a cost; null otherwise */
    fun missingCount(summary: StockValueSummary): Int? =
        summary.missingCostCount.takeIf { it > 0 && !lacksEveryCost(summary) }

    /** Next page to ask for, or null when every row is loaded */
    fun nextPage(loaded: Int, page: StockValuePage): Int? =
        if (loaded < page.total && page.page < page.totalPages) page.page + 1 else null

    /** `data` of the answer; `optDouble` on a JSON null is NaN, so nulls are read by hand */
    fun parse(data: JSONObject): StockValuePage {
        val s = data.optJSONObject("summary") ?: JSONObject()
        val rows = data.optJSONArray("items")
        val items = buildList {
            if (rows != null) for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                val id = row.optInt("id")
                if (id <= 0) continue
                add(
                    StockValueItem(
                        id = id,
                        name = row.optString("name"),
                        image = row.stringOrNull("image"),
                        category = row.stringOrNull("category"),
                        units = row.optInt("units"),
                        costPrice = row.doubleOrNull("costPrice"),
                        costTotal = row.doubleOrNull("costTotal"),
                        rentEarned = row.doubleOrNull("rentEarned") ?: 0.0,
                    ),
                )
            }
        }
        return StockValuePage(
            summary = StockValueSummary(
                productCount = s.optInt("productCount"),
                unitCount = s.optInt("unitCount"),
                costTotal = s.doubleOrNull("costTotal") ?: 0.0,
                missingCostCount = s.optInt("missingCostCount"),
                rentEarned = s.doubleOrNull("rentEarned") ?: 0.0,
            ),
            items = items,
            page = data.optInt("page", 1),
            limit = data.optInt("limit", PAGE_SIZE),
            total = data.optInt("total", items.size),
            totalPages = data.optInt("totalPages", 1),
        )
    }

    private fun JSONObject.doubleOrNull(key: String): Double? =
        if (!has(key) || isNull(key)) null else optDouble(key).takeIf { !it.isNaN() }

    private fun JSONObject.stringOrNull(key: String): String? =
        if (!has(key) || isNull(key)) null else optString(key).takeIf { it.isNotBlank() }
}
