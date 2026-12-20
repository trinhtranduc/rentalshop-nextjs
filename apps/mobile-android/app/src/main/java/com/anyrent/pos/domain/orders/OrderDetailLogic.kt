package com.anyrent.pos.domain.orders

import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.domain.error.AppError
import org.json.JSONObject

/** The one primary action of the order detail (#372) */
enum class DetailPrimary { HAND_OVER, TAKE_RETURN, NONE }

data class DetailActions(
    val primary: DetailPrimary,
    val canEdit: Boolean,
    val canCancel: Boolean,
    val canDelete: Boolean,
    val canPrint: Boolean = true,
)

/** A payment row as the money rule needs it */
data class BalancePayment(val amount: Double, val status: String?, val notes: String?)

data class OrderBalance(val amountDue: Double, val refundDue: Double)

/** Hand-over money: max(0, total − deposit) + collateral money − paid at pickup (#1490) */
data class HandOverMoney(
    val total: Double,
    val deposit: Double,
    val collateralMoney: Double,
    val paidBefore: Double,
    val collectNow: Double,
)

/** #1368 "Tiền thuê còn lại, thu khi giao" + "Thế chân, thu khi giao" = "Khách đưa lúc nhận đồ" */
data class HandOverCashLines(val rentalLeft: Double, val collateral: Double, val cash: Double)

/**
 * #1435 a line of the money block of a rental (approved mockup, tab "odmoney"), in the order it is drawn. Which lines show, not
 * how much: every amount comes from [ShareMoneyRule] and the rules of [OrderDetailLogic].
 */
sealed interface OrderMoneyLine {
    data class Subtotal(val amount: Double) : OrderMoneyLine
    data class Discount(val amount: Double) : OrderMoneyLine
    data class RentalTotal(val amount: Double) : OrderMoneyLine

    /** "Đã cọc": a single deposit, not stages */
    data class DepositPaid(val amount: Double) : OrderMoneyLine

    /** [OrderMoneyBlock.plan] is drawn here */
    data object Stages : OrderMoneyLine
    data class CancelKept(val amount: Double) : OrderMoneyLine
    data class CancelRefund(val amount: Double) : OrderMoneyLine
    data class CollateralMoney(val amount: Double) : OrderMoneyLine
    data class AlreadyCollected(val amount: Double) : OrderMoneyLine
    data class LateFee(val amount: Double) : OrderMoneyLine
    data class DamageFee(val amount: Double) : OrderMoneyLine

    /** #1750 "Tiền thuê thay đổi" of a rented order: `totalAmount − pickupTotalAmount`, signed (iOS `.rentChange`) */
    data class RentChange(val amount: Double) : OrderMoneyLine

    /** "Trả lại thế chân" of a rented order */
    data class CollateralBack(val amount: Double) : OrderMoneyLine

    /** "Đã thanh toán trước" of a rented order */
    data class SettledBefore(val amount: Double) : OrderMoneyLine

    /** "Thu khi giao" */
    data class CollectAtHandOver(val amount: Double) : OrderMoneyLine

    /** "Khách đưa lúc nhận đồ" and "tiền thuê + thế chân" under it */
    data class CashAtHandOver(val lines: HandOverCashLines) : OrderMoneyLine
    data class GiveBackAtReturn(val amount: Double) : OrderMoneyLine
    data class CollectAtReturn(val amount: Double) : OrderMoneyLine

    /** The amount due now: label 15 bold, amount 20 bold */
    val isLarge: Boolean
        get() = this is CollectAtHandOver || this is CashAtHandOver || this is GiveBackAtReturn || (this is CollectAtReturn && amount > 0)
}

/** #1435 the stages inside the block */
data class OrderMoneyPlan(
    /** The stages drawn. The uncollected last stage of a booked order is not one of them: it is in the amount due */
    val shownKeys: List<String>,
    val percent: Double,
    val collected: Double,
    /** "Còn phải thu"; null when it equals the amount due */
    val remaining: Double?,
)

/** #1435 the money block of a rental */
data class OrderMoneyBlock(
    val lines: List<OrderMoneyLine>,
    /** "Khi nhận trả" when it closes the papers & collateral section instead of the block */
    val returnLine: OrderMoneyLine?,
    val plan: OrderMoneyPlan?,
) {
    /** Only the amount due now is large; a finished order has none (Android's "thu thêm 0" stays a plain line) */
    val hasLargeFigure: Boolean
        get() = (lines + listOfNotNull(returnLine)).any { it.isLarge }
}

/**
 * Return money: late + damage + the rent change since hand-over (#1750) − collateral money − already settled − excess deposit
 * (#1490); [net] < 0 is a refund. Same rule as the API's `computeOrderBalance` for a picked-up rental.
 */
data class ReturnMoney(
    val lateFee: Double,
    val damageFee: Double,
    val collateralMoney: Double,
    val settledBefore: Double,
    val net: Double,
    /** #1490 deposit above the rent at hand-over, held since booking; 0 for a deposit up to that rent */
    val excessDeposit: Double = 0.0,
    /** #1750 `totalAmount − pickupTotalAmount` (#505): a Gia hạn's extra rent (+) or a lowered total (−); 0 when not recorded */
    val rentChange: Double = 0.0,
) {
    val fees: Double get() = lateFee + damageFee
    val collect: Double get() = net.coerceAtLeast(0.0)
    val refund: Double get() = (-net).coerceAtLeast(0.0)
}

/** One request of a notes save (docs/API_ORDER_NOTES_IMAGES.md) */
sealed interface NotesStep {
    /** JSON PUT; [imageUrls] = the kept list when photos were removed, null to leave photos alone */
    data class Json(val notes: String?, val imageUrls: List<String>?) : NotesStep

    /** Multipart PUT: `data` (with [notes] when not sent yet) + [fileCount] files under `notesImages` */
    data class Upload(val notes: String?, val fileCount: Int) : NotesStep
}

/**
 * Papers and security deposit sent with the hand-over (#427). Null = leave the order's value alone.
 * Papers go as the old screens send them: `collateralType = ID_CARD` + `collateralDetails`.
 */
data class HandOverFields(
    val collateralType: String? = null,
    val collateralDetails: String? = null,
    val securityDeposit: Double? = null,
)

/** What the screen does with a failed status change */
data class StatusErrorOutcome(val code: String?, val message: String, val reload: Boolean)

object OrderDetailLogic {
    /** Note photos per order on the new detail (`MAX_ORDER_NOTE_IMAGES`) */
    /** #1425 note photos. The API keeps accepting 5 for installed apps; an order that already holds more stays as it is */
    const val MAX_NOTE_PHOTOS = 3

    /**
     * "Tạm tính" / "Tiền hàng" of a sale (#939): the item lines, as iOS, the web and the printed bill. The total is
     * the server's `totalAmount`; old data where lines − discount ≠ total still shows each number as stored.
     */
    fun saleSubtotal(items: List<OrderItem>): Double = items.sumOf { it.totalPrice }

    /** "Sẵn sàng giao" (#470): a rental not handed over yet, for users who may update orders */
    fun showsReadyToDeliver(orderType: String, status: String, canUpdateOrders: Boolean): Boolean =
        canUpdateOrders && orderType.equals("RENT", ignoreCase = true) && status.equals("RESERVED", ignoreCase = true)

    /** `PUT /api/orders/{id}` body of the ready switch; the old detail sends the same */
    fun readyToDeliverBody(ready: Boolean): JSONObject = JSONObject().put("isReadyToDeliver", ready)

    /** #1744: once the items came back ([itemsReceived]) the order is not cancelled any more (owner, 09/12) */
    fun actions(
        orderType: String,
        status: String,
        canManageOrders: Boolean,
        canDeleteCancelled: Boolean,
        itemsReceived: Boolean = false,
    ): DetailActions {
        val type = orderType.uppercase()
        val st = status.uppercase().let { if (it == "PICKED_UP") "PICKUPED" else it }
        val isRent = type == "RENT"
        val isSale = type == "SALE"
        val primary = when {
            isRent && st == "RESERVED" -> DetailPrimary.HAND_OVER
            isRent && st == "PICKUPED" -> DetailPrimary.TAKE_RETURN
            else -> DetailPrimary.NONE
        }
        // #1762: a rental that is out is edited like a booked one (Q1: orders.manage only; Gia hạn is gone)
        val canEdit = canManageOrders && ((isRent && (st == "RESERVED" || st == "PICKUPED")) || (isSale && st == "COMPLETED"))
        val canCancel = canManageOrders && !(itemsReceived && st == "PICKUPED") && (
            (isRent && (st == "RESERVED" || st == "PICKUPED" || st == "RETURNED")) || // #1688: a returned rental can be cancelled
                (isSale && (st == "RESERVED" || st == "COMPLETED"))
            )
        val canDelete = canDeleteCancelled && st == "CANCELLED"
        return DetailActions(primary, canEdit, canCancel, canDelete)
    }

    private fun paid(payments: List<BalancePayment>, notes: String): Double =
        payments.filter { it.status == "COMPLETED" && it.notes == notes }.sumOf { it.amount }

    /** Same rule as `computeOrderBalance` in apps/api/lib/order-balance.ts */
    fun balance(
        orderType: String,
        status: String,
        totalAmount: Double,
        depositAmount: Double,
        securityDeposit: Double,
        lateFee: Double,
        damageFee: Double,
        payments: List<BalancePayment>,
        /** #1750 the order's `pickupTotalAmount` (#505) */
        pickupTotal: Double? = null,
    ): OrderBalance {
        val type = orderType.uppercase()
        val st = status.uppercase()
        if (type == "SALE") {
            return OrderBalance((totalAmount - paid(payments, "SALE")).coerceAtLeast(0.0), 0.0)
        }
        if (type == "RENT" && st == "RESERVED") {
            return OrderBalance(handOver(totalAmount, depositAmount, securityDeposit, payments).collectNow, 0.0)
        }
        if (type == "RENT" && st == "PICKUPED") {
            val r = returnMoney(lateFee, damageFee, securityDeposit, payments, depositAmount, totalAmount, pickupTotal)
            return OrderBalance(r.collect, r.refund)
        }
        return OrderBalance(0.0, 0.0)
    }

    fun handOver(
        totalAmount: Double,
        depositAmount: Double,
        securityDeposit: Double,
        payments: List<BalancePayment>,
    ): HandOverMoney {
        val paidBefore = paid(payments, "PICKUP")
        // #1490: a deposit above the rent never eats into the collateral
        val due = (totalAmount - depositAmount).coerceAtLeast(0.0) + securityDeposit - paidBefore
        return HandOverMoney(totalAmount, depositAmount, securityDeposit, paidBefore, due.coerceAtLeast(0.0))
    }

    /**
     * #1350 "Thu khi giao" of the payment section for a rental waiting for pick-up (iOS `collectOnDeliveryShown`). While a
     * stage of the plan is still uncollected the API refuses the hand-over (`INSTALLMENT_UNPAID_AT_PICKUP`), so it is
     * collected first and what the customer adds when taking the items is the plan's rest: the number of the stage card
     * and the share image ([ShareMoneyRule.collectOnDelivery]). Otherwise it is `handOver(...).collectNow`. Display only:
     * the hand-over button, sheet and the edit sheet keep using `handOver(...).collectNow`.
     */
    fun collectOnDeliveryShown(
        totalAmount: Double,
        depositAmount: Double,
        securityDeposit: Double,
        payments: List<BalancePayment>,
        hasPlan: Boolean?,
        stages: List<com.anyrent.pos.domain.deposit.OrderInstallment>?,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
    ): Double {
        val due = handOver(totalAmount, depositAmount, securityDeposit, payments).collectNow
        val blocking = ShareMoneyRule.planStages(hasPlan, stages).any { it.amount > 0 && it.paidAmount <= 0 }
        return if (blocking) ShareMoneyRule.collectOnDelivery(totalAmount, depositAmount, hasPlan, stages, currency) else due
    }

    /**
     * #1368 the three lines of the payment section of a rental waiting for pick-up whose collateral is money (iOS
     * `handOverCash`): "Tiền thuê còn lại, thu khi giao" ([ShareMoneyRule.collectOnDelivery], as the image), "Thế chân, thu
     * khi giao" and their sum "Khách đưa lúc nhận đồ" ([ShareMoneyRule.cashAtHandover]). null, so that the old lines show,
     * for every other order: sale, other status, no money collateral, or a PICKUP payment already taken. Display only:
     * `handOver(...).collectNow` of the button, the sheet and the edit sheet is untouched.
     */
    fun handOverCash(
        orderType: String,
        status: String,
        totalAmount: Double,
        depositAmount: Double,
        securityDeposit: Double,
        payments: List<BalancePayment>,
        hasPlan: Boolean?,
        stages: List<com.anyrent.pos.domain.deposit.OrderInstallment>?,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
    ): HandOverCashLines? {
        if (!orderType.equals("RENT", ignoreCase = true) || !status.equals("RESERVED", ignoreCase = true)) return null
        if (paid(payments, "PICKUP") > 0) return null
        val rentalLeft = ShareMoneyRule.collectOnDelivery(totalAmount, depositAmount, hasPlan, stages, currency)
        val cash = ShareMoneyRule.cashAtHandover(rentalLeft, securityDeposit, currency) ?: return null
        return HandOverCashLines(rentalLeft, securityDeposit, cash)
    }

    /**
     * What the hand-over sheet sends besides `status` (#427). Both fields are optional: given papers
     * or deposit are sent, a cleared prefilled value is sent empty / 0, and nothing else is sent.
     */
    fun handOverFields(
        papers: String,
        securityDeposit: Double,
        currentPapers: String?,
        currentDeposit: Double,
    ): HandOverFields {
        val text = papers.trim()
        val hadPapers = !currentPapers.isNullOrBlank()
        return HandOverFields(
            collateralType = if (text.isNotEmpty()) "ID_CARD" else null,
            collateralDetails = when {
                text.isNotEmpty() -> text
                hadPapers -> ""
                else -> null
            },
            securityDeposit = securityDeposit.takeIf { it > 0.0 || currentDeposit > 0.0 }?.coerceAtLeast(0.0),
        )
    }

    /** #1279: papers and collateral can be edited after pick-up (rent, PICKUPED); the API checks `orders.update` and the outlet */
    fun canEditCollateral(orderType: String, status: String, canUpdateOrders: Boolean): Boolean {
        val st = status.uppercase().let { if (it == "PICKED_UP") "PICKUPED" else it }
        return canUpdateOrders && orderType.equals("RENT", ignoreCase = true) && st == "PICKUPED"
    }

    /** #1279 card line "CCCD · 500.000"; null when nothing is saved */
    fun collateralSummary(papers: String?, securityDeposit: Double, format: (Double) -> String): String? {
        val parts = listOfNotNull(papers?.trim()?.takeIf { it.isNotEmpty() }, securityDeposit.takeIf { it > 0 }?.let(format))
        return parts.takeIf { it.isNotEmpty() }?.joinToString(" · ")
    }

    /** #1279 body of `PUT /api/orders/{id}` from the edit sheet: the hand-over fields, no status */
    fun collateralEditFields(papers: String, securityDeposit: Double, currentPapers: String?, currentDeposit: Double) =
        handOverFields(papers, securityDeposit, currentPapers, currentDeposit)

    /**
     * #1435 which lines the money block of a rental shows, in order (approved mockup, tab "odmoney", iOS `moneyBlock`). Display
     * only: every amount comes from [handOver], [collectOnDeliveryShown], [handOverCash] and [returnMoney], and the hand-over
     * button, the sheets and the share image keep asking those rules themselves. Android keeps its own lines on a rented order:
     * no "Đã cọc", and "Trả lại thế chân", "Đã thanh toán trước".
     */
    fun moneyBlock(
        status: String,
        subtotal: Double,
        discount: Double,
        total: Double,
        deposit: Double,
        securityDeposit: Double,
        lateFee: Double,
        damageFee: Double,
        payments: List<BalancePayment>,
        info: com.anyrent.pos.domain.deposit.DepositPlanInfo?,
        collateralShown: Boolean,
        cancelKept: Double?,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
        /** #1750 the order's `pickupTotalAmount` (#505): the rent change is a line of a rented order */
        pickupTotal: Double? = null,
    ): OrderMoneyBlock {
        val st = status.uppercase().let { if (it == "PICKED_UP") "PICKUPED" else it }
        val pickedUp = st == "PICKUPED"
        val hasPlan = com.anyrent.pos.domain.deposit.DepositPlanLogic.hasPlan(info)
        val stages = info?.installments.orEmpty()
        val cash = handOverCash("RENT", st, total, deposit, securityDeposit, payments, info?.hasPlan, info?.installments, currency)
        val kept = if (st == "CANCELLED") cancelKept ?: 0.0 else 0.0
        val cancelRows = if (kept > 0) {
            // #1491: an order without a plan collected its single deposit
            val collected = if (hasPlan) info?.summary?.collected ?: 0.0 else deposit
            listOf(OrderMoneyLine.CancelKept(kept), OrderMoneyLine.CancelRefund(maxOf(0.0, collected - kept)))
        } else {
            emptyList()
        }

        val lines = mutableListOf<OrderMoneyLine>(OrderMoneyLine.Subtotal(subtotal))
        if (discount > 0) lines += OrderMoneyLine.Discount(discount)
        lines += OrderMoneyLine.RentalTotal(total)
        // Picked up: the return lines below already settle deposit and collateral (board CT-qua-han)
        // #1490: a deposit above the rent still shows after pick-up, so the refund at return can be read
        if ((!pickedUp || deposit > (pickupTotal ?: total)) && deposit > 0 && !hasPlan) lines += OrderMoneyLine.DepositPaid(deposit)
        if (hasPlan) {
            lines += OrderMoneyLine.Stages
            lines += cancelRows // the shop kept / gave back lines read under the stages
        }
        if (!pickedUp && securityDeposit > 0 && cash == null) lines += OrderMoneyLine.CollateralMoney(securityDeposit)

        var returnLine: OrderMoneyLine? = null
        var amountDue: Double? = null
        when (st) {
            "RESERVED" -> if (cash != null) {
                amountDue = cash.rentalLeft
                lines += OrderMoneyLine.CashAtHandOver(cash)
            } else {
                val money = handOver(total, deposit, securityDeposit, payments)
                if (money.paidBefore > 0) lines += OrderMoneyLine.AlreadyCollected(money.paidBefore)
                val collect = collectOnDeliveryShown(total, deposit, securityDeposit, payments, info?.hasPlan, info?.installments, currency)
                amountDue = collect
                lines += OrderMoneyLine.CollectAtHandOver(collect)
            }
            "RETURNED" -> {
                if (lateFee > 0) lines += OrderMoneyLine.LateFee(lateFee)
                if (damageFee > 0) lines += OrderMoneyLine.DamageFee(damageFee)
            }
            "CANCELLED" -> if (!hasPlan) lines += cancelRows
            "PICKUPED" -> {
                val money = returnMoney(lateFee, damageFee, securityDeposit, payments, deposit, total, pickupTotal)
                if (money.lateFee > 0) lines += OrderMoneyLine.LateFee(money.lateFee)
                if (money.damageFee > 0) lines += OrderMoneyLine.DamageFee(money.damageFee)
                if (money.rentChange != 0.0) lines += OrderMoneyLine.RentChange(money.rentChange)
                if (money.collateralMoney > 0) lines += OrderMoneyLine.CollateralBack(money.collateralMoney)
                if (money.settledBefore > 0) lines += OrderMoneyLine.SettledBefore(money.settledBefore)
                val line = if (money.refund > 0) OrderMoneyLine.GiveBackAtReturn(money.refund) else OrderMoneyLine.CollectAtReturn(money.collect)
                if (collateralShown) returnLine = line else lines += line
            }
        }

        val plan = if (hasPlan) {
            val collected = info?.summary?.collected ?: stages.sumOf { it.paidAmount }
            val remaining = maxOf(0.0, (info?.summary?.planned ?: stages.sumOf { it.amount }) - collected)
            OrderMoneyPlan(
                shownKeys = stages.filterNot { it.isRest && !it.isPaid && st == "RESERVED" }.map { it.key },
                percent = info?.summary?.percentCollected ?: 0.0,
                collected = collected,
                remaining = remaining.takeUnless { value -> amountDue?.let { kotlin.math.abs(value - it) < 0.005 } == true },
            )
        } else {
            null
        }
        return OrderMoneyBlock(lines, returnLine, plan)
    }

    fun returnMoney(
        lateFee: Double,
        damageFee: Double,
        securityDeposit: Double,
        payments: List<BalancePayment>,
        deposit: Double = 0.0,
        total: Double = 0.0,
        /** #1750 the order's `pickupTotalAmount` (#505); null (not recorded) keeps the rule as before */
        pickupTotal: Double? = null,
    ): ReturnMoney {
        val settled = paid(payments, "RETURN_ADJUSTMENT")
        // #1490 + #505: the excess deposit is measured against the rent at hand-over, as the API
        val excess = (deposit - (pickupTotal ?: total)).coerceAtLeast(0.0)
        val change = rentChange(total, pickupTotal)
        val net = damageFee + lateFee + change - securityDeposit - settled - excess
        return ReturnMoney(lateFee, damageFee, securityDeposit, settled, net, excess, change)
    }

    /** #1750 `totalAmount − pickupTotalAmount`, 0 when no hand-over total was recorded (API `computeOrderBalance`) */
    fun rentChange(total: Double, pickupTotal: Double?): Double = if (pickupTotal == null) 0.0 else total - pickupTotal

    /**
     * Requests for saving notes: removed photos → JSON with the kept URLs first, then new files as multipart
     * (the API appends uploads to what is stored). Text goes with the first request.
     * Null when new photos would take the order over [max] or [kept] holds a URL that was not on the order. An old order
     * already over [max] can still change its text and remove photos (#1425).
     */
    fun notesPlan(
        notes: String?,
        original: List<String>,
        kept: List<String>,
        newFileCount: Int,
        max: Int = MAX_NOTE_PHOTOS,
    ): List<NotesStep>? {
        if ((newFileCount > 0 && kept.size + newFileCount > max) || !original.containsAll(kept)) return null
        val photosRemoved = kept != original
        return when {
            photosRemoved && newFileCount > 0 -> listOf(NotesStep.Json(notes, kept), NotesStep.Upload(null, newFileCount))
            photosRemoved -> listOf(NotesStep.Json(notes, kept))
            newFileCount > 0 -> listOf(NotesStep.Upload(notes, newFileCount))
            else -> listOf(NotesStep.Json(notes, null))
        }
    }

    /** A 4xx (e.g. `INVALID_ORDER_STATUS`, the order moved on elsewhere) shows the message and reloads */
    fun statusError(error: Throwable): StatusErrorOutcome {
        val app = AppError.from(error)
        val reload = app.code.equals("INVALID_ORDER_STATUS", ignoreCase = true) ||
            (app is AppError.Http && app.statusCode in 400..499)
        return StatusErrorOutcome(app.code, app.message, reload)
    }

    /** Shop zone of the created stamp (timezone-dates skill) */
    private val shopZone: java.time.ZoneId get() = com.anyrent.pos.domain.ShopTime.zone

    /**
     * #482 step "Đã đặt": "14:32 28/09" in the shop zone; "14:32 28/12/25" when not the current year (iOS
     * `OrderDetailLogic.createdStamp`); "—" without a date.
     */
    fun createdStamp(
        createdAt: String?,
        now: java.time.Instant = java.time.Instant.now(),
        zone: java.time.ZoneId = shopZone,
    ): String {
        val instant = createdAt?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
            ?: createdAt?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() }
            ?: return "—"
        return com.anyrent.pos.domain.DayText.dmyTime(instant, zone) // #888 "28/09/26 14:32"
    }

    /**
     * Inclusive shop days from the planned pickup to the planned return (the cart's count, #425), whatever the
     * phone zone (#602, iOS `OrderDetailLogic.rentalDays`); null when a date is missing.
     */
    fun rentalDays(pickupPlanAt: String?, returnPlanAt: String?, zone: java.time.ZoneId = shopZone): Int? {
        val from = OrderPlanDays.dayOf(pickupPlanAt, zone) ?: return null
        val to = OrderPlanDays.dayOf(returnPlanAt, zone) ?: return null
        return com.anyrent.pos.domain.products.CartV2Logic.rentalDays(from, to)
    }

    /** Instants (ISO strings) under the three steps of the rent step bar: the actual day once it happened (#434, iOS) */
    fun progressDays(summary: OrderSummary): ProgressDays = ProgressDays(
        booked = summary.createdAt,
        handOver = summary.pickedUpAt ?: summary.pickupPlanAt,
        returned = summary.returnedAt ?: summary.returnPlanAt,
    )
}

/** Days shown under "Booked", "Hand over" and "Return" of the order detail step bar */
data class ProgressDays(val booked: String?, val handOver: String?, val returned: String?)

/** #1814: a tap on an item line of the order detail opens the product detail of that line's `productId` (iOS `OrderItemOpenLogic`) */
object OrderItemOpenLogic {
    sealed interface Decision {
        /** Read this product, then open its detail */
        data class Open(val productId: Int) : Decision

        /** An old line without a product id: one catalog sentence, the order stays */
        data object Unavailable : Decision
    }

    fun decide(productId: Int?): Decision = if (productId != null && productId > 0) Decision.Open(productId) else Decision.Unavailable

    /** While the product loads a second tap is ignored, so two screens are never opened */
    data class LoadGuard(val isLoading: Boolean = false) {
        /** The guard to keep when the caller may start loading; null when a load is already running */
        fun begin(): LoadGuard? = if (isLoading) null else LoadGuard(true)

        fun finish(): LoadGuard = LoadGuard(false)
    }
}
