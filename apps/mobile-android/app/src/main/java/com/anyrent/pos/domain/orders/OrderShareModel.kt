package com.anyrent.pos.domain.orders

import com.anyrent.pos.R
import com.anyrent.pos.data.model.CartLine
import com.anyrent.pos.data.model.Customer
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.domain.ShopTime
import com.anyrent.pos.domain.bank.OutletBankAccount
import com.anyrent.pos.domain.bank.VietQr
import com.anyrent.pos.domain.products.CartV2Logic
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** A label of the share image: a string resource (app language) or text from the data */
sealed interface ShareText {
    data class Res(val id: Int, val args: List<Any> = emptyList()) : ShareText
    data class Plural(val id: Int, val count: Int) : ShareText
    data class Plain(val text: String) : ShareText
}

/** Colours of the status pill and the highlighted total (spec #640) */
enum class ShareTone { ACCENT, GREEN, ORANGE, RED }

data class ShareShop(
    /** Merchant name, the big line and the initials */
    val name: String,
    val outletName: String?,
    val outletPhone: String?,
    val address: String?,
)

/** [days] only on a draft; an order shows a light arrow instead (#930) */
data class ShareDayStrip(val pickup: String, val returnDay: String, val days: Int?)

/** [note]: the item's own note under its price line (#930); the order's general note is [OrderShareModel.orderNote] (#1354) */
/** [quantity] (#1738): "x2" only, never the unit price, the days or the day-block formula */
data class ShareLine(val name: String, val quantity: String, val total: String, val note: String? = null)

data class ShareRow(val label: ShareText, val value: String)

/** #1345: one stage of the deposit block: name, amount, "20% đơn · 05/10" and "Đã thu" / "Chưa thu" */
data class ShareStage(val title: ShareText, val amount: String, val detail: ShareText, val status: ShareText)

/** #1345: the money part of the image, top to bottom */
sealed interface ShareMoney {
    data class Row(val row: ShareRow) : ShareMoney

    /** A grey row whose value is a label too: "Cọc: Chưa cọc" */
    data class Muted(val label: ShareText, val value: ShareText) : ShareMoney
    data class Total(val highlight: ShareHighlight) : ShareMoney
    data class Stages(val title: ShareText, val stages: List<ShareStage>) : ShareMoney
    data class Collect(val label: ShareText, val value: String) : ShareMoney

    /** #1368: "Khách đưa lúc nhận đồ", the last box when the collateral is money */
    data class Cash(val label: ShareText, val value: String) : ShareMoney

    /** #1633: "KHI NHẬN TRẢ" / "ĐÃ HUỶ", the title of the return block */
    data class Heading(val title: ShareText) : ShareMoney

    /** #1633: "Trả khách" / "Hoàn cho khách", the green box closing the return block ("Thu thêm" is a [Collect] box) */
    data class GiveBack(val label: ShareText, val value: String) : ShareMoney
}

/**
 * #1633 the "Khi nhận trả" / "Đã huỷ" block of every bill: the share image and the printed bill (iOS `BillReturnRule`,
 * web `billReturnBlock`; cases A–H of `.agent/changes/1633-bill-return-fees/spec.md`). Pure.
 * A rental with a late fee, a surcharge or a rent change since hand-over (#1750): Thế chân, Cọc dư, Phí trễ, Phụ thu (each only
 * above 0), Tiền thuê thay đổi (signed, only when not 0), then "Thu thêm" or "Trả khách" = fees + rent change − collateral money
 * − excess deposit, the whole return (RETURN_ADJUSTMENT payments are not taken off: after the return they are this
 * settlement). The rent change is `total − pickupTotal` (#505) and the excess deposit is measured against the rent at hand-over,
 * as the API's `computeOrderBalance`. A cancelled rental that kept a surcharge: "Phụ thu" and "Hoàn cho khách"
 * = collected − kept, as the order detail (#1491). null (no block, the bill as before): a sale, a draft, a rental without
 * fees even with a collateral, a cancelled order that kept nothing.
 */
object BillReturnRule {
    /** [signed]: #1750 "Tiền thuê thay đổi" keeps its sign (+200.000 / −100.000) */
    data class Row(val label: Int, val amount: Double, val signed: Boolean = false)

    /** [givesBack]: "Trả khách" / "Hoàn cho khách" (green on the image); false: "Thu thêm" */
    data class Block(val title: Int, val rows: List<Row>, val resultLabel: Int, val result: Double, val givesBack: Boolean)

    fun block(
        orderType: String, isDraft: Boolean, status: String, total: Double, deposit: Double, collateralMoney: Double,
        lateFee: Double, damageFee: Double, cancelKept: Double?, hasPlan: Boolean, collected: Double?,
        /** #1750 the order's `pickupTotalAmount` (#505); null = not recorded, the block as before */
        pickupTotal: Double? = null,
    ): Block? {
        if (!orderType.equals("RENT", ignoreCase = true) || isDraft) return null
        if (status.equals("CANCELLED", ignoreCase = true)) {
            val kept = maxOf(0.0, cancelKept ?: 0.0)
            if (kept <= 0.0) return null
            // #1491: an order without a plan collected its single deposit
            val paid = if (hasPlan) collected ?: 0.0 else deposit
            return Block(
                R.string.share_status_cancelled, listOf(Row(R.string.deposit_cancel_kept, kept)),
                R.string.deposit_cancel_refund, maxOf(0.0, paid - kept), givesBack = true,
            )
        }
        val late = maxOf(0.0, lateFee)
        val surcharge = maxOf(0.0, damageFee)
        val atHandOver = handOverTotal(status, pickupTotal)
        val rentChange = OrderDetailLogic.rentChange(total, atHandOver)
        if (late + surcharge <= 0.0 && rentChange == 0.0) return null
        val collateral = maxOf(0.0, collateralMoney)
        val excess = maxOf(0.0, deposit - (atHandOver ?: total))
        val rows = buildList {
            if (collateral > 0) add(Row(R.string.detail_collateral_money_row, collateral))
            if (excess > 0) add(Row(R.string.bill_return_excess_deposit, excess))
            if (late > 0) add(Row(R.string.detail_late_fee, late))
            if (surcharge > 0) add(Row(R.string.surcharge, surcharge))
            if (rentChange != 0.0) add(Row(R.string.detail_rent_change, rentChange, signed = true))
        }
        val net = late + surcharge + rentChange - collateral - excess
        val givesBack = net <= 0.0
        return Block(
            R.string.bill_return_title, rows,
            if (givesBack) R.string.bill_return_give_back else R.string.detail_collect_more,
            kotlin.math.abs(net), givesBack,
        )
    }

    /**
     * #1750 the rent at hand-over (#505 `pickupTotalAmount`) once the items went out (the API's rule); null while booked or
     * when it was not recorded (handed over before #505): then the total counts, as before (iOS `handOverTotal`)
     */
    fun handOverTotal(status: String, pickupTotal: Double?): Double? =
        if (status.uppercase().let { it == "PICKUPED" || it == "PICKED_UP" || it == "RETURNED" }) pickupTotal else null

    /** The block of an order from GET /api/orders/{id} */
    fun of(order: OrderDetail): Block? = block(
        orderType = order.summary.orderType, isDraft = false, status = order.summary.status,
        total = order.summary.totalAmount, deposit = order.summary.depositAmount, collateralMoney = order.securityDeposit,
        lateFee = order.lateFee, damageFee = order.damageFee, cancelKept = order.summary.cancelKeptAmount,
        hasPlan = com.anyrent.pos.domain.deposit.DepositPlanLogic.hasPlan(order.deposit),
        collected = order.deposit?.summary?.collected,
        pickupTotal = order.pickupTotalAmount,
    )
}

/**
 * #1345 "Thu khi giao" of the image, fixed by the plan so it reads the same before and after hand-over (iOS
 * `ShareMoneyRule`): the total minus the stages of the plan (void and the "rest" stage left out), or minus the single
 * deposit when the order has no plan. Never below zero, rounded to the currency's smallest unit. It does not add the
 * collateral (its own row) and, unlike the order detail's `HandOverMoney`, does not drop to what is unpaid. #1750: once
 * handed over, the total is the rent at hand-over ([BillReturnRule.handOverTotal]); a later change is in the return block.
 */
object ShareMoneyRule {
    /** The stages shown and counted: not void, not the "rest"; empty when the order has no plan */
    fun planStages(
        hasPlan: Boolean?,
        stages: List<com.anyrent.pos.domain.deposit.OrderInstallment>?,
    ): List<com.anyrent.pos.domain.deposit.OrderInstallment> =
        if (hasPlan == true) stages.orEmpty().filter { it.status != "VOID" && !it.isRest } else emptyList()

    fun collectOnDelivery(
        total: Double,
        deposit: Double,
        hasPlan: Boolean?,
        stages: List<com.anyrent.pos.domain.deposit.OrderInstallment>?,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
    ): Double {
        val explicit = planStages(hasPlan, stages)
        val taken = if (explicit.isEmpty()) deposit else explicit.sumOf { it.amount }
        return com.anyrent.pos.domain.deposit.DepositPlanMath.roundMoney(maxOf(0.0, total - taken), currency)
    }

    /**
     * #1368 "Khách đưa lúc nhận đồ": what the customer hands over when taking the items = "Thu khi giao" of the plan plus
     * the collateral in money. null when the collateral is not money (nothing, or papers only): then there is no such line.
     */
    fun cashAtHandover(
        collectOnDelivery: Double,
        collateralMoney: Double,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
    ): Double? = if (collateralMoney > 0) {
        com.anyrent.pos.domain.deposit.DepositPlanMath.roundMoney(collectOnDelivery + collateralMoney, currency)
    } else {
        null
    }

    /** "Thu cọc theo giai đoạn": each stage with Đã thu / Chưa thu (never "Trễ", "Hôm nay"); null without stages */
    fun stages(
        hasPlan: Boolean?,
        stages: List<com.anyrent.pos.domain.deposit.OrderInstallment>?,
        currency: com.anyrent.pos.domain.money.ShopCurrency,
        zone: ZoneId,
    ): ShareMoney.Stages? {
        if (planStages(hasPlan, stages).isEmpty()) return null
        val rows = stages.orEmpty().filter { it.status != "VOID" }.mapIndexedNotNull { index, stage ->
            if (stage.isRest) return@mapIndexedNotNull null
            val percent = com.anyrent.pos.domain.deposit.DepositPlanMath.percentText(stage.percent)
            val detail = if (stage.isPaid) {
                ShareText.Res(
                    R.string.deposit_card_paid_detail,
                    listOf(percent, com.anyrent.pos.domain.deposit.DepositReceipt.paidDay(stage.collectedAt, zone)),
                )
            } else {
                ShareText.Res(
                    R.string.deposit_card_due_detail,
                    listOf(percent, com.anyrent.pos.domain.deposit.DepositPlanMath.dayText(stage.dueDateKey)),
                )
            }
            val status = when {
                stage.status == "PARTIAL" -> R.string.share_stage_partial
                stage.isPaid -> R.string.share_stage_paid
                else -> R.string.share_stage_unpaid
            }
            ShareStage(
                ShareText.Plain("${index + 1}. ${stage.label}"), OrderShareModel.money(stage.amount, currency), detail, ShareText.Res(status),
            )
        }
        return ShareMoney.Stages(ShareText.Res(R.string.deposit_card_title), rows)
    }
}

/** #1354 the order's own note under the money part: "GHI CHÚ" and the text (cut to 4 lines by the renderer) */
data class ShareOrderNote(val title: ShareText, val text: String)

data class ShareHighlight(val label: ShareText, val value: String, val tone: ShareTone)

data class ShareQr(
    val payload: String,
    val bankName: String,
    val accountNumber: String,
    val holder: String,
    /** "DH<orderNumber>" */
    val content: String,
)

/**
 * #640 share image of an order or a cart draft (spec behaviors 1–9), without drawing: what [OrderShareRenderer]
 * paints. Labels are string ids so the image follows the app language; days and money are already formatted.
 */
data class OrderShareModel(
    val initials: String,
    val shopName: String,
    /** "<outlet name> · <outlet phone>", null when both are missing */
    val outletLine: String?,
    val kind: ShareText,
    val title: ShareText,
    /** "Chưa chốt" on a draft only (#930: no status on an order) */
    val pill: ShareText?,
    val pillTone: ShareTone,
    val customerName: ShareText,
    val customerPhone: String?,
    val dayStrip: ShareDayStrip?,
    val itemsTitle: ShareText,
    val lines: List<ShareLine>,
    /** The money part, top to bottom (#1345): Tạm tính, Giảm giá, Tổng tiền thuê, Cọc, Thu khi giao, Thế chân */
    val money: List<ShareMoney>,
    val note: ShareText?,
    /** #1354 the order's note when the shop turned "Hiện ghi chú đơn trên ảnh chia sẻ" on; null otherwise (and on a draft) */
    val orderNote: ShareOrderNote? = null,
    val qr: ShareQr?,
    val thanks: ShareText,
    val address: String?,
    val fileName: String,
) {
    val isDraft: Boolean get() = note != null

    companion object {
        /**
         * The image of an order. [bankAccount] is the bill's account (`BankAccountRules.pick`) or null; the QR shows
         * only when [printBankQr] (the "QR chuyển khoản trên hoá đơn" switch) is on and the account has a VietQR.
         */
        fun from(
            order: OrderDetail,
            shop: ShareShop,
            vi: Boolean,
            printBankQr: Boolean = false,
            bankAccount: OutletBankAccount? = null,
            zone: ZoneId = ShopTime.zone,
            now: Instant = Instant.now(),
            currency: com.anyrent.pos.domain.money.ShopCurrency = com.anyrent.pos.domain.money.ShopMoney.current,
            /** #1354 the shop's "Hiện ghi chú đơn trên ảnh chia sẻ"; missing = off */
            showOrderNote: Boolean = false,
        ): OrderShareModel {
            val summary = order.summary
            val isRent = summary.orderType.equals("RENT", ignoreCase = true)
            val number = summary.orderNumber.trim().removePrefix("#")
            val entries = mutableListOf<ShareMoney>()
            fun row(label: Int, value: String) {
                entries += ShareMoney.Row(ShareRow(ShareText.Res(label), value))
            }
            if (isRent) {
                // #1345: Tạm tính / Giảm giá, Tổng tiền thuê, Cọc, Thu khi giao, Thế chân (the order detail's order)
                if (order.discountAmount > 0) {
                    row(R.string.share_subtotal, money(OrderDetailLogic.saleSubtotal(order.items), currency))
                    row(R.string.share_discount, minus(order.discountAmount, currency))
                }
                entries += ShareMoney.Total(
                    ShareHighlight(ShareText.Res(R.string.share_rent_total), money(summary.totalAmount, currency), ShareTone.ACCENT),
                )
                val stages = ShareMoneyRule.stages(order.deposit?.hasPlan, order.deposit?.installments, currency, zone)
                when {
                    stages != null -> entries += stages
                    summary.depositAmount > 0 -> row(R.string.share_deposit_paid, money(summary.depositAmount, currency))
                    else -> entries += ShareMoney.Muted(ShareText.Res(R.string.share_deposit_label), ShareText.Res(R.string.share_deposit_none))
                }
                // #1750: a handed-over order counts the rent at hand-over; the change since is in the return block below
                val rentAtHandOver = BillReturnRule.handOverTotal(summary.status, order.pickupTotalAmount) ?: summary.totalAmount
                val collect = ShareMoneyRule.collectOnDelivery(
                    rentAtHandOver, summary.depositAmount, order.deposit?.hasPlan, order.deposit?.installments, currency,
                )
                // #1368: with a collateral in money the box says what is left of the rental, and the collateral and the cash follow
                val cash = ShareMoneyRule.cashAtHandover(collect, order.securityDeposit, currency)
                entries += ShareMoney.Collect(
                    ShareText.Res(if (cash == null) R.string.share_collect else R.string.share_collect_rental_left), money(collect, currency),
                )
                collateral(order.collateralDetails, order.securityDeposit, currency)?.let {
                    if (cash != null) {
                        row(R.string.share_collateral_collect, it)
                        entries += ShareMoney.Cash(ShareText.Res(R.string.share_cash_at_handover), money(cash, currency))
                    } else {
                        row(R.string.share_collateral, it)
                    }
                }
            } else {
                row(R.string.share_subtotal, money(OrderDetailLogic.saleSubtotal(order.items), currency))
                if (order.discountAmount > 0) row(R.string.share_discount, minus(order.discountAmount, currency))
                entries += ShareMoney.Total(
                    ShareHighlight(ShareText.Res(R.string.share_total), money(summary.totalAmount, currency), ShareTone.GREEN),
                )
            }
            // #1633: the fees at return, or what a cancelled order kept, under everything above
            BillReturnRule.of(order)?.let { block ->
                entries += ShareMoney.Heading(ShareText.Res(block.title))
                block.rows.forEach {
                    // #1750: the rent change keeps its sign ("+ 200.000đ" / "− 100.000đ", as the discount's "− 300.000đ")
                    val value = when {
                        !it.signed -> money(it.amount, currency)
                        it.amount < 0 -> minus(kotlin.math.abs(it.amount), currency)
                        else -> "+ " + money(it.amount, currency)
                    }
                    row(it.label, value)
                }
                val label = ShareText.Res(block.resultLabel)
                entries += if (block.givesBack) ShareMoney.GiveBack(label, money(block.result, currency))
                else ShareMoney.Collect(label, money(block.result, currency))
            }

            val strip = if (isRent) {
                val from = OrderPlanDays.dayOf(summary.pickupPlanAt, zone)
                val to = OrderPlanDays.dayOf(summary.returnPlanAt, zone)
                if (from != null && to != null) {
                    ShareDayStrip(dayLabel(from, vi), dayLabel(to, vi), null)
                } else {
                    null
                }
            } else {
                null
            }

            // #930: "Đơn thuê · tạo 05/10/26 14:30" (shop time)
            val kindText = ShareText.Res(if (isRent) R.string.share_kind_rent else R.string.share_kind_sale)
            val created = OrderDetailHeader.dayTimeLabel(summary.createdAt, zone).takeIf { it != "—" }
            val kind = created?.let { ShareText.Res(R.string.share_kind_created, listOf(kindText, it)) } ?: kindText

            val name = (order.customer?.displayName ?: summary.customerName)?.trim()?.takeIf { it.isNotEmpty() }
            val phone = (summary.customerPhone ?: order.customer?.phone)?.trim()?.takeIf { it.isNotEmpty() }
            return OrderShareModel(
                initials = initials(shop.name),
                shopName = shop.name,
                outletLine = outletLine(shop),
                kind = kind,
                title = ShareText.Plain("#$number"),
                pill = null,
                pillTone = ShareTone.ACCENT,
                customerName = name?.let { ShareText.Plain(it) } ?: ShareText.Res(R.string.share_walk_in),
                customerPhone = phone,
                dayStrip = strip,
                itemsTitle = itemsTitle(isRent, order.items.size),
                lines = order.items.map { item ->
                    val itemName = item.productName?.takeIf { it.isNotBlank() && !it.equals("null", true) } ?: "—"
                    ShareLine(itemName, "x${item.quantity}", money(item.totalPrice, currency), item.note?.trim()?.takeIf { it.isNotEmpty() })
                },
                money = entries,
                note = null,
                // #1354: the order's own note, only while the shop's switch is on
                orderNote = ShareOrderNoteRule.text(summary.notes, enabled = showOrderNote, isDraft = false)
                    ?.let { ShareOrderNote(ShareText.Res(R.string.share_order_note_title), it) },
                qr = qr(printBankQr, bankAccount, number),
                thanks = ShareText.Res(R.string.share_thanks, listOf(shop.name)),
                address = shop.address?.trim()?.takeIf { it.isNotEmpty() },
                fileName = "Order_${number.replace(Regex("[^A-Za-z0-9_-]"), "_").ifBlank { "order" }}.jpg",
            )
        }

        /** The image of the cart before it is an order: no order number, no QR */
        fun fromDraft(
            lines: List<CartLine>,
            customer: Customer?,
            isSale: Boolean,
            pickup: LocalDate?,
            returnDate: LocalDate?,
            discountAmount: Double,
            deposit: Double,
            securityDeposit: Double,
            collateralDetails: String?,
            shop: ShareShop,
            vi: Boolean,
            now: Instant = Instant.now(),
            zone: ZoneId = ShopTime.zone,
            currency: com.anyrent.pos.domain.money.ShopCurrency = com.anyrent.pos.domain.money.ShopMoney.current,
        ): OrderShareModel {
            val today = now.atZone(zone)
            val subtotal = lines.sumOf { it.lineTotal }
            val total = (subtotal - discountAmount).coerceAtLeast(0.0)
            val entries = mutableListOf<ShareMoney>()
            if (discountAmount > 0) {
                entries += ShareMoney.Row(ShareRow(ShareText.Res(R.string.share_discount), minus(discountAmount, currency)))
            }
            entries += ShareMoney.Total(
                ShareHighlight(ShareText.Res(R.string.share_draft_estimate), money(total, currency), ShareTone.ORANGE),
            )
            if (!isSale) {
                // #1345: Cọc giữ đồ (or "Cọc: Chưa cọc"), Thu khi giao, Thế chân
                entries += if (deposit > 0) {
                    ShareMoney.Row(ShareRow(ShareText.Res(R.string.share_draft_deposit), money(deposit, currency)))
                } else {
                    ShareMoney.Muted(ShareText.Res(R.string.share_deposit_label), ShareText.Res(R.string.share_deposit_none))
                }
                val collect = ShareMoneyRule.collectOnDelivery(total, deposit, null, null, currency)
                val cash = ShareMoneyRule.cashAtHandover(collect, securityDeposit, currency)
                entries += ShareMoney.Collect(
                    ShareText.Res(if (cash == null) R.string.share_collect else R.string.share_collect_rental_left), money(collect, currency),
                )
                collateral(collateralDetails, securityDeposit, currency)?.let {
                    if (cash != null) {
                        entries += ShareMoney.Row(ShareRow(ShareText.Res(R.string.share_collateral_collect), it))
                        entries += ShareMoney.Cash(ShareText.Res(R.string.share_cash_at_handover), money(cash, currency))
                    } else {
                        entries += ShareMoney.Row(ShareRow(ShareText.Res(R.string.share_collateral), it))
                    }
                }
            }
            val strip = if (!isSale && pickup != null && returnDate != null) {
                ShareDayStrip(dayLabel(pickup, vi), dayLabel(returnDate, vi), CartV2Logic.rentalDays(pickup, returnDate))
            } else {
                null
            }
            val kind = ShareText.Res(if (isSale) R.string.share_kind_sale else R.string.share_kind_rent)
            return OrderShareModel(
                initials = initials(shop.name),
                shopName = shop.name,
                outletLine = outletLine(shop),
                kind = ShareText.Res(R.string.share_kind_draft, listOf(kind, dayLabel(today.toLocalDate(), vi))),
                title = ShareText.Res(R.string.share_draft_title),
                pill = ShareText.Res(R.string.share_status_draft),
                pillTone = ShareTone.ORANGE,
                customerName = customer?.displayName?.trim()?.takeIf { it.isNotEmpty() }?.let { ShareText.Plain(it) }
                    ?: ShareText.Res(R.string.share_walk_in),
                customerPhone = customer?.phone?.trim()?.takeIf { it.isNotEmpty() },
                dayStrip = strip,
                itemsTitle = itemsTitle(!isSale, lines.size),
                lines = lines.map { ShareLine(it.product.name, "x${it.quantity}", money(it.lineTotal, currency)) },
                money = entries,
                note = ShareText.Res(R.string.share_draft_note),
                qr = null,
                thanks = ShareText.Res(R.string.share_thanks, listOf(shop.name)),
                address = shop.address?.trim()?.takeIf { it.isNotEmpty() },
                fileName = "Draft_${DateTimeFormatter.ofPattern("yyyyMMdd-HHmm").format(today)}.jpg",
            )
        }

        /**
         * The QR card: the bill's switch on, an account, and a VietQR for it (the bill's string with the content
         * `DH<number>`; #930: no amount, the customer types it).
         */
        fun qr(printBankQr: Boolean, account: OutletBankAccount?, orderNumber: String): ShareQr? {
            if (!printBankQr || account == null) return null
            val content = "DH$orderNumber"
            val payload = VietQr.payload(account, 0.0, content) ?: return null
            return ShareQr(payload, account.bankName, account.accountNumber.trim(), account.accountHolderName.uppercase(), content)
        }

        /** First letters of the first two words: "Lan Anh Bridal" → "LA" */
        fun initials(name: String): String =
            name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2)
                .mapNotNull { word -> word.firstOrNull { it.isLetterOrDigit() } }
                .joinToString("") { it.uppercase() }
                .ifEmpty { "A" }

        /** `1.150.000đ`: dot thousands, no decimals, every language (spec 6); `$1,150,000` in a USD shop (#1145) */
        fun money(
            amount: Double,
            currency: com.anyrent.pos.domain.money.ShopCurrency = com.anyrent.pos.domain.money.ShopMoney.current,
        ): String = com.anyrent.pos.domain.money.ShopMoney.withUnit(amount, currency).replaceFirst("−", "− ")

        private fun minus(amount: Double, currency: com.anyrent.pos.domain.money.ShopCurrency): String = "− " + money(amount, currency)

        /** `T4 07/10` (vi) / `Wed 07/10` (en) of a shop civil day */
        @Suppress("UNUSED_PARAMETER")
        fun dayLabel(day: LocalDate, vi: Boolean): String = com.anyrent.pos.domain.DayText.dmy(day) // #888

        private fun collateral(details: String?, amount: Double, currency: com.anyrent.pos.domain.money.ShopCurrency): String? {
            val parts = listOfNotNull(details?.trim()?.takeIf { it.isNotEmpty() }, amount.takeIf { it > 0 }?.let { money(it, currency) })
            return parts.takeIf { it.isNotEmpty() }?.joinToString(" + ")
        }

        private fun outletLine(shop: ShareShop): String? =
            listOfNotNull(shop.outletName?.trim()?.takeIf { it.isNotEmpty() }, shop.outletPhone?.trim()?.takeIf { it.isNotEmpty() })
                .takeIf { it.isNotEmpty() }?.joinToString(" · ")

        private fun itemsTitle(isRent: Boolean, count: Int): ShareText =
            ShareText.Res(if (isRent) R.string.share_items_rent else R.string.share_items_sale, listOf(count))
    }
}
