package com.anyrent.pos.domain.availability

import java.time.LocalDate

data class AvailabilityProduct(
    val id: Int,
    val name: String,
    val barcode: String?,
    val stock: Int,
)

data class AvailabilityConflict(
    val orderId: Int?,
    val orderNumber: String?,
    val quantity: Int,
    val pickupAt: String?,
    val returnAt: String?,
    val status: String?,
    val message: String,
)

data class AvailabilityOrder(
    val id: Int,
    val orderNumber: String,
    val orderType: String?,
    val status: String,
    val customerName: String?,
    val quantity: Int,
    val createdAt: String?,
    val pickupAt: String?,
    val returnAt: String?,
    val isConflict: Boolean,
)

data class ProductAvailability(
    val productId: Int,
    val productName: String,
    val totalStock: Int,
    val totalRenting: Int,
    val effectivelyAvailable: Int,
    val requestedQuantity: Int,
    val isAvailable: Boolean,
    val conflicts: List<AvailabilityConflict>,
    val orders: List<AvailabilityOrder>,
    val message: String?,
    /**
     * #1856: units a sale may take without leaving a rental booked from today on short (`saleAvailable`, sent only
     * when the cart asks `forSale`). null = no rental holds the product, or an older server: the sale cart behaves as before.
     */
    val saleAvailable: Int? = null,
    /** #1856: what `POST /api/orders` would refuse for a sale of the asked units (`saleConflict`), or null */
    val saleConflict: SaleConflict? = null,
)

/** #1856: the 409 ORDER_SCHEDULE_CONFLICT shape of a sale, per product (the #518 `data.conflicts` entry) */
data class SaleConflict(
    val productId: Int,
    val productName: String?,
    val requested: Int,
    val available: Int,
    /** Vietnam civil days the rentals already fill */
    val days: List<LocalDate>,
    val orderNumbers: List<String>,
)

data class AvailabilityRequest(
    val productId: Int,
    val quantity: Int,
)

interface AvailabilityRepository {
    suspend fun searchProducts(query: String): List<AvailabilityProduct>

    suspend fun getProduct(productId: Int): AvailabilityProduct

    suspend fun checkAvailability(
        productId: Int,
        startDate: LocalDate,
        endDate: LocalDate,
        quantity: Int = 1,
    ): ProductAvailability

    /**
     * [excludeOrderId]: the order being edited, so its own lines do not count against it (#634, iOS `excludeOrderId`).
     * [forSale]: the sale cart also asks `saleAvailable` / `saleConflict` (#1856); the rest of the answer is unchanged.
     */
    suspend fun checkBatchAvailability(
        requests: List<AvailabilityRequest>,
        startDate: LocalDate,
        endDate: LocalDate,
        excludeOrderId: Int? = null,
        forSale: Boolean = false,
    ): Map<Int, ProductAvailability>

    suspend fun occupancyCalendar(
        productId: Int,
        from: LocalDate,
        to: LocalDate,
    ): Map<LocalDate, Int>
}
