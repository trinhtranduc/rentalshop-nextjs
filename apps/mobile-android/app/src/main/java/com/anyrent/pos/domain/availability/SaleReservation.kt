package com.anyrent.pos.domain.availability

import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.orders.EditOrderSheet

/**
 * #1856 (spec rule 8): a sale may only take the units that rentals already booked for today or later do not need
 * (their busiest day, at the cart's outlet). The sale cart asks batch-availability with `forSale` and reads
 * `saleAvailable`:
 * - the stock pill counts `saleAvailable` when the API sent one, else today's stock as before;
 * - a line asking more than `saleAvailable` gets the red "Đã có khách đặt thuê" tag, and "Tạo đơn" / "Lưu" is locked with
 *   the notice, whatever the shop's overlap setting (#518 applies to rentals only);
 * - a 409 ORDER_SCHEDULE_CONFLICT on a sale shows that notice, not the rental sentence.
 *
 * `saleAvailable` null (no rental holds the product, or an older server) changes nothing. Rentals never read it.
 * Editing a sale follows the API (`findEditSaleConflicts`): only a COMPLETED sale is checked (an old RESERVED sale never
 * is), and only a product raised above the units the saved order has; `saleAvailable` already counts the sale's own
 * units as free (the API adds them back for `excludeOrderId`), so keeping or lowering units never locks the save.
 * Pure and unit tested; iOS `ScheduleConflictLogic` does the same.
 */
object SaleReservation {
    const val SCHEDULE_CONFLICT_CODE = "ORDER_SCHEDULE_CONFLICT"
    private const val COMPLETED = "COMPLETED"

    /** The count the cart's stock pill shows for [availability] (null = not loaded, no pill) */
    fun pillAvailable(isSale: Boolean, availability: ProductAvailability?): Int? {
        if (availability == null) return null
        if (isSale) availability.saleAvailable?.let { return it.coerceAtLeast(0) }
        return availability.effectivelyAvailable
    }

    /** [pillAvailable] per product */
    fun pillAvailable(isSale: Boolean, availability: Map<Int, ProductAvailability>): Map<Int, Int> =
        availability.mapNotNull { (productId, value) -> pillAvailable(isSale, value)?.let { productId to it } }.toMap()

    /** A sale line whose [asked] units (all its lines, #951) are more than the rentals booked from today on leave */
    fun isReserved(isSale: Boolean, asked: Int, availability: ProductAvailability?): Boolean {
        if (!isSale) return false
        val left = availability?.saleAvailable ?: return false
        return asked > left.coerceAtLeast(0)
    }

    /**
     * Products of a sale cart that get the tag: [asked] = units per product, [availability] = the batch answer.
     * Editing a sale: [savedUnits] = the saved order's units per product (see the other `savedUnits`), [savedStatus] =
     * its status as loaded; both null for a new sale. A product the saved order did not have counts from 0. iOS
     * `SaleReservationLogic.blockedProductIds(items:limits:isRent:saved:savedStatus:)`.
     */
    fun reservedProductIds(
        isSale: Boolean,
        asked: Map<Int, Int>,
        availability: Map<Int, ProductAvailability>,
        savedUnits: Map<Int, Int>? = null,
        savedStatus: String? = null,
    ): Set<Int> {
        if (!isSale) return emptySet()
        if (savedUnits != null && !savedStatus.equals(COMPLETED, ignoreCase = true)) return emptySet()
        return asked.filter { (productId, units) ->
            isReserved(true, units, availability[productId]) && (savedUnits == null || units > (savedUnits[productId] ?: 0))
        }.keys
    }

    /**
     * What the sale cart draws, as one value: the cart composable is near the ART verifier's register limit (a
     * VerifyError on CartV2Screen when it held each of these as its own local), so it keeps a single `sale` local.
     */
    data class CartState(val pillAvailable: Map<Int, Int>, val reservedIds: Set<Int>) {
        /** "Tạo đơn" / "Lưu" is locked with the notice (a rent cart never has reserved ids) */
        val blocked: Boolean get() = reservedIds.isNotEmpty()
    }

    /** [pillAvailable] and [reservedProductIds] for the cart; [savedLines] = the edited order's lines, null for a new one */
    fun cartState(
        isSale: Boolean,
        asked: Map<Int, Int>,
        availability: Map<Int, ProductAvailability>,
        savedLines: List<EditOrderSheet.Line>?,
        savedStatus: String?,
    ): CartState = CartState(
        pillAvailable = pillAvailable(isSale, availability),
        reservedIds = reservedProductIds(isSale, asked, availability, savedLines?.let(::savedUnits), savedStatus),
    )

    /** The saved order's units per product, over all its lines (#951: a product may be on several) */
    fun savedUnits(lines: List<EditOrderSheet.Line>): Map<Int, Int> =
        lines.groupBy { it.productId }.mapValues { (_, group) -> group.sumOf { it.quantity } }

    /** "Tạo đơn" / "Lưu" is locked with the notice (every shop, whatever `allowOverlappingOrders` is) */
    fun blocksCreate(isSale: Boolean, reservedProductIds: Set<Int>): Boolean = isSale && reservedProductIds.isNotEmpty()

    /** The API refused the order because rentals hold its units (409 ORDER_SCHEDULE_CONFLICT) */
    fun isScheduleConflict(error: Throwable?): Boolean =
        (error as? AppError)?.code?.equals(SCHEDULE_CONFLICT_CODE, ignoreCase = true) == true

    /**
     * The text a failed create / save shows: on a sale, the schedule conflict becomes [saleNotice]; everything else
     * (and every rental) keeps [usual], e.g. the rental sentence `api_error_order_schedule_conflict`.
     */
    fun failureMessage(isSale: Boolean, error: Throwable?, saleNotice: String, usual: () -> String): String =
        if (isSale && isScheduleConflict(error)) saleNotice else usual()
}
