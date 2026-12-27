//
//  OrderDetailLogic.swift
//  POS ADBD
//
//  Pure rules of the redesigned order detail (#372): which actions a status allows, the money shown
//  at hand-over and return (same rule as the API, `apps/api/lib/order-balance.ts`), the note photo
//  payload, and what a failed status change does.
//

import Foundation

/// The one primary button of a rental detail
enum OrderPrimaryAction: Equatable {
    case handOver
    case takeReturn
    case none
}

struct OrderDetailActions: Equatable {
    let primary: OrderPrimaryAction
    /// Load the order into the cart (current edit flow)
    let canEdit: Bool
    let canCancel: Bool
    let canDelete: Bool
}

/// A row of the ⋯ sheet (#519, board CT-thao-tac)
enum OrderSheetAction: Equatable {
    case print, share, notes, edit, history
    /// #1515: "Đặt lại" lives in the button row under the status block, never in the ⋯ sheet
    case reorder
    case cancel, delete

    var isDestructive: Bool { self == .cancel || self == .delete }
}

/// The ⋯ sheet: everyday actions, then the red group apart
struct OrderSheetActions: Equatable {
    let main: [OrderSheetAction]
    let destructive: [OrderSheetAction]
}

/// A payment of the order as the money rule needs it
struct OrderPaymentLine: Codable, Equatable {
    let amount: Double
    let status: String?
    let notes: String?
}

/// Hand-over: max(0, total − deposit) + collateral money − completed PICKUP payments (#1490: a deposit above the rent never
/// eats into the collateral)
struct HandOverMoney: Equatable {
    let total: Double
    let deposit: Double
    let collateralMoney: Double
    let paidBefore: Double

    var due: Double { max(0, max(0, total - deposit) + collateralMoney - paidBefore) }
}

/// #1368 "Tiền thuê còn lại, thu khi giao" + "Thế chân, thu khi giao" = "Khách đưa lúc nhận đồ"
struct HandOverCashLines: Equatable {
    let rentalLeft: Double
    let collateral: Double
    let cash: Double
}

/// #1435 a line of the money block of a rental (approved mockup, tab "odmoney"), in the order it is drawn. Which lines show, not
/// how much: every amount comes from `ShareMoneyRule` and the rules of `OrderDetailLogic`.
enum OrderMoneyLine: Equatable {
    case subtotal(Double)
    case discount(Double)
    case rentalTotal(Double)
    /// "Đã cọc": a single deposit, not stages
    case depositPaid(Double)
    /// `OrderMoneyBlock.plan` is drawn here
    case stages
    case cancelKept(Double)
    case cancelRefund(Double)
    case collateralMoney(Double)
    case alreadyCollected(Double)
    case lateFee(Double)
    case damageFee(Double)
    /// #1750 "Tiền thuê thay đổi" of a rented order: `totalAmount − pickupTotalAmount`, signed (a Gia hạn adds, a lowered
    /// total gives back)
    case rentChange(Double)
    /// "Thu khi giao"
    case collectAtHandOver(Double)
    /// "Khách đưa lúc nhận đồ" and "tiền thuê + thế chân" under it
    case cashAtHandOver(HandOverCashLines)
    case giveBackAtReturn(Double)
    case collectAtReturn(Double)

    /// The amount due now: label 15 bold, amount 20 bold
    var isLarge: Bool {
        switch self {
        case .collectAtHandOver, .cashAtHandOver, .giveBackAtReturn, .collectAtReturn: return true
        default: return false
        }
    }
}

/// #1435 the stages inside the block
struct OrderMoneyPlan: Equatable {
    /// The stages drawn. The uncollected last stage of a booked order is not one of them: it is in the amount due
    let shownKeys: [String]
    let percent: Double
    let collected: Double
    /// "Còn phải thu"; nil when it equals the amount due
    let remaining: Double?
}

/// #1435 the money block of a rental
struct OrderMoneyBlock: Equatable {
    let lines: [OrderMoneyLine]
    /// "Khi nhận trả" when it closes the papers & collateral section instead of the block
    let returnLine: OrderMoneyLine?
    let plan: OrderMoneyPlan?

    /// Only the amount due now is large; a finished order has none
    var hasLargeFigure: Bool { (lines + [returnLine].compactMap { $0 }).contains { $0.isLarge } }
}

/// Return: late + damage + the rent change since hand-over (#1750) − collateral money − completed RETURN_ADJUSTMENT payments
/// − the excess deposit (#1490); negative = give back. Same rule as the API's `computeOrderBalance` for a picked-up rental.
struct ReturnMoney: Equatable {
    let lateFee: Double
    let damageFee: Double
    let collateralMoney: Double
    let settledBefore: Double
    /// #1490 deposit above the rent at hand-over, held since booking; 0 for a deposit up to that rent
    var excessDeposit: Double = 0
    /// #1750 `totalAmount − pickupTotalAmount` (#505): a Gia hạn's extra rent (+) or a total lowered after hand-over (−);
    /// 0 when no hand-over total was recorded
    var rentChange: Double = 0

    var fees: Double { lateFee + damageFee }
    var net: Double { fees + rentChange - collateralMoney - settledBefore - excessDeposit }
    var collect: Double { max(0, net) }
    var refund: Double { max(0, -net) }
}

/// How to save notes: `keptURLs` (JSON set-list) only when photos were removed, then the new files (multipart)
struct NotesSavePlan: Equatable {
    let keptURLs: [String]?
    let newCount: Int
}

/// What the screen does after a status change fails
struct StatusErrorOutcome: Equatable {
    let message: String
    /// The order changed elsewhere or the step is not allowed: reload the detail
    let reload: Bool
}

/// #643 header box: what the right side of the status line says (Vietnam civil days)
enum OrderHeaderRemainder: Equatable {
    /// Reserved: "giao sau K ngày" / "giao hôm nay" / "quá ngày lấy K ngày"
    case handOverIn(Int)
    case handOverToday
    case pickupOverdue(Int)
    /// Picked up: "trả sau K ngày" / "trả hôm nay"; a late return says nothing here (the red banner says it)
    case returnIn(Int)
    case returnToday
    case returned
    case none
}

/// #643 header box: one of the three rental steps ("Đặt / T2 14/09", "Đã giao / T4 01/10", "Trả / T3 07/10")
struct OrderHeaderStep: Equatable {
    enum Kind: Equatable { case booked, handOver, returnBack }
    let kind: Kind
    let done: Bool
    let date: Date?
    /// #1744: the return step of a rental whose items came back, money not settled: "Đã nhận đồ" + day and time
    var itemsReceived = false

    /// Localizable key of the step label: "Giao" turns "Đã giao" and "Trả" turns "Đã trả" once done
    var labelKey: String {
        switch kind {
        case .booked: return "order.header.step.booked"
        case .handOver: return done ? "order.header.step.handedOver" : "order.header.step.handOver"
        case .returnBack:
            if itemsReceived { return "order.header.step.itemsReceived" }
            return done ? "order.header.step.returned" : "order.header.step.return"
        }
    }

    /// The day shows its time: the booking, a hand-over that happened, the items received (#1744)
    var showsTime: Bool { kind == .booked || (kind == .handOver && done) || itemsReceived }
}

/// #643 the customer line: nil name means "Khách lẻ"; nil phone hides the phone and the call button
struct OrderHeaderCustomer: Equatable {
    let name: String?
    let phone: String?
}

enum OrderDetailLogic {
    /// #1425 note photos. The API keeps accepting 5 for installed apps; an order that already holds more stays as it is
    static let maxNotePhotos = 3

    /// "Tạm tính" / "Tiền hàng" of a sale (#939): the item lines, as Android, the web and the printed bill. The total
    /// is the server's `totalAmount`; old data where lines − discount ≠ total still shows each number as stored.
    static func saleSubtotal(itemTotals: [Double]) -> Double {
        itemTotals.reduce(0, +)
    }

    /// "Sẵn sàng giao" (#470): a rental not handed over yet, for users who may update orders
    static func showsReadyToDeliver(orderType: OrderType, status: OrderStatus, canUpdateOrders: Bool) -> Bool {
        canUpdateOrders && orderType == .rent && status == .reserved
    }

    /// #1744: once the items came back (`itemsReceived`) the order is not cancelled any more (owner, 09/12)
    static func actions(orderType: OrderType, status: OrderStatus, canManageOrders: Bool,
                        canDeleteCancelled: Bool, itemsReceived: Bool = false) -> OrderDetailActions {
        let primary: OrderPrimaryAction
        switch (orderType, status) {
        case (.rent, .reserved): primary = .handOver
        case (.rent, .pickuped): primary = .takeReturn
        default: primary = .none
        }
        // Same rule as the current swipe "Update Order" (SaleViewController), and (#1762) a rental that is out: Sửa đơn takes the
        // place of Gia hạn, for orders.manage only
        let editable = (orderType == .rent && (status == .reserved || status == .pickuped)) || (orderType == .sale && status == .completed)
        // ORDER_STATUS_TRANSITIONS: RENT RESERVED/PICKUPED/RETURNED → CANCELLED (#1688, a returned rental only for
        // canManageOrders, which `canCancel` below requires), SALE RESERVED/COMPLETED → CANCELLED
        let cancellable: Bool
        switch (orderType, status) {
        case (.rent, .reserved), (.rent, .pickuped), (.rent, .returned), (.sale, .reserved), (.sale, .completed): cancellable = true
        default: cancellable = false
        }
        return OrderDetailActions(
            primary: primary,
            canEdit: editable && canManageOrders,
            canCancel: cancellable && canManageOrders && !(itemsReceived && status == .pickuped),
            canDelete: status == .cancelled && canDeleteCancelled
        )
    }

    // MARK: ⋯ sheet (#519, board CT-thao-tac)

    /// Buttons the bottom bar shows besides the primary one (the same rule as the screen). #930: the secondary
    /// button is always Print next to Giao đồ / Nhận trả; Edit lives in the ⋯ sheet (#1762: Gia hạn is gone).
    static func bottomButtons(_ actions: OrderDetailActions, orderType: OrderType) -> [OrderSheetAction] {
        switch actions.primary {
        case .handOver, .takeReturn:
            return [.print]
        case .none:
            return (orderType == .sale && actions.canCancel) ? [.cancel, .print] : [.print]
        }
    }

    /// #1515 (layout D): the row under the status block. Đặt lại (only with orders.create), Chia sẻ (#639, always), Ghi chú.
    static func quickButtons(canCreateOrders: Bool) -> [OrderSheetAction] {
        (canCreateOrders ? [.reorder] : []) + [.share, .notes]
    }

    /// "Ghi chú · N" on the quick button: the order's note text counts 1, plus one per photo; nothing yet = no number
    static func notesCount(text: String?, photoCount: Int) -> Int {
        let hasText = !(text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return (hasText ? 1 : 0) + max(0, photoCount)
    }

    /// Only the work on the order itself (#1515, layout D: Đặt lại, Chia sẻ and Ghi chú are buttons on the screen):
    /// Edit when allowed, History; then Cancel / Delete when allowed and not on screen.
    /// #670: History only when [canViewHistory] (not OUTLET_STAFF)
    static func sheetActions(_ actions: OrderDetailActions, orderType: OrderType,
                             canViewHistory: Bool = true) -> OrderSheetActions {
        let onScreen = bottomButtons(actions, orderType: orderType)
        var candidates: [OrderSheetAction] = []
        if actions.canEdit { candidates.append(.edit) }
        if canViewHistory { candidates.append(.history) }
        var danger: [OrderSheetAction] = []
        if actions.canCancel { danger.append(.cancel) }
        if actions.canDelete { danger.append(.delete) }
        return OrderSheetActions(main: candidates.filter { !onScreen.contains($0) },
                                 destructive: danger.filter { !onScreen.contains($0) })
    }

    /// #1515: a sheet with no row (a staff member on a returned order) gets no ⋯ button
    static func showsMore(_ sheet: OrderSheetActions) -> Bool {
        !sheet.main.isEmpty || !sheet.destructive.isEmpty
    }

    /// "Có 1 ghi chú · 2 ảnh", "Có 2 ảnh"; "Thêm ghi chú" when there is none
    static func notesSubtitle(text: String?, photoCount: Int) -> String {
        let hasText = !(text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        switch (hasText, photoCount > 0) {
        case (false, false):
            return "order.sheet.notes.add".localized()
        case (true, false):
            return "order.sheet.notes.text".localized()
        case (false, true):
            return PluralText.format("order.sheet.notes.photos", count: photoCount, photoCount)
        case (true, true):
            return PluralText.format("order.sheet.notes.textPhotos", count: photoCount, photoCount)
        }
    }

    static func paid(_ payments: [OrderPaymentLine], purpose: String) -> Double {
        payments
            .filter { $0.status == "COMPLETED" && $0.notes == purpose }
            .reduce(0) { $0 + $1.amount }
    }

    /// #1279: papers and collateral can be edited after pick-up (rent, PICKUPED) by users who may update orders.
    /// The API checks the same `orders.update` and the outlet; the UI only hides the button.
    static func canEditCollateral(orderType: OrderType, status: OrderStatus, canUpdateOrders: Bool) -> Bool {
        canUpdateOrders && orderType == .rent && status == .pickuped
    }

    /// #1279 card line "CCCD · 500.000"; nil when nothing is saved
    static func collateralSummary(papers: String?, securityDeposit: Double, format: (Double) -> String) -> String? {
        let text = (papers ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        var parts: [String] = []
        if !text.isEmpty { parts.append(text) }
        if securityDeposit > 0 { parts.append(format(securityDeposit)) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// #1279 `PUT /api/orders/{id}` of the edit sheet: the hand-over fields without a status change
    static func collateralEditRequest(papers: String, securityDeposit: Double,
                                      currentPapers: String?, currentDeposit: Double) -> UpdateOrderRequest {
        let text = papers.trimmingCharacters(in: .whitespacesAndNewlines)
        let hadPapers = !(currentPapers ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let details: String? = !text.isEmpty ? text : (hadPapers ? "" : nil)
        let deposit: Double? = (securityDeposit > 0 || currentDeposit > 0) ? max(0, securityDeposit) : nil
        return UpdateOrderRequest(securityDeposit: deposit,
                                  collateralType: text.isEmpty ? nil : "ID_CARD",
                                  collateralDetails: details)
    }

    static func handOver(total: Double, deposit: Double, securityDeposit: Double,
                         payments: [OrderPaymentLine]) -> HandOverMoney {
        HandOverMoney(total: total, deposit: deposit, collateralMoney: securityDeposit,
                      paidBefore: paid(payments, purpose: "PICKUP"))
    }

    /// #1350 "Thu khi giao" of the payment section for a rental waiting for pick-up. While a stage of the plan is still
    /// uncollected the API refuses the hand-over (`INSTALLMENT_UNPAID_AT_PICKUP`), so it is collected first and what the
    /// customer adds when taking the items is the plan's rest: the same number as the stage card and the share image
    /// (`ShareMoneyRule.collectOnDelivery`). In every other case it is `handOver(...).due`. Display only: the hand-over
    /// button and sheet keep asking `handOver(...).due`.
    static func collectOnDeliveryShown(total: Double, deposit: Double, securityDeposit: Double, payments: [OrderPaymentLine],
                                       hasPlan: Bool?, stages: [OrderInstallment]?, currency: ShopCurrency) -> Double {
        let due = handOver(total: total, deposit: deposit, securityDeposit: securityDeposit, payments: payments).due
        let blocking = ShareMoneyRule.planStages(hasPlan: hasPlan, stages: stages).contains { $0.amount > 0 && $0.paidAmount <= 0 }
        guard blocking else { return due }
        return ShareMoneyRule.collectOnDelivery(total: total, deposit: deposit, hasPlan: hasPlan, stages: stages, currency: currency)
    }

    /// #1368 the three lines of the payment section of a rental waiting for pick-up whose collateral is money: "Tiền thuê
    /// còn lại, thu khi giao" (the plan's rest, `ShareMoneyRule.collectOnDelivery`, as the image), "Thế chân, thu khi giao"
    /// and their sum "Khách đưa lúc nhận đồ" (`ShareMoneyRule.cashAtHandover`). nil, so that the old lines show, for every
    /// other order: sale, other status, no money collateral, or a PICKUP payment already taken (its "Đã thu" row and the
    /// number after it stay as they are). Display only: `handOver(...).due` of the button and the sheet is untouched.
    static func handOverCash(orderType: OrderType, status: OrderStatus, total: Double, deposit: Double, securityDeposit: Double,
                             payments: [OrderPaymentLine], hasPlan: Bool?, stages: [OrderInstallment]?,
                             currency: ShopCurrency) -> HandOverCashLines? {
        guard orderType == .rent, status == .reserved,
              paid(payments, purpose: "PICKUP") <= 0 else { return nil }
        let rentalLeft = ShareMoneyRule.collectOnDelivery(total: total, deposit: deposit, hasPlan: hasPlan, stages: stages,
                                                          currency: currency)
        guard let cash = ShareMoneyRule.cashAtHandover(collectOnDelivery: rentalLeft, collateralMoney: securityDeposit,
                                                       currency: currency) else { return nil }
        return HandOverCashLines(rentalLeft: rentalLeft, collateral: securityDeposit, cash: cash)
    }

    /// #1435 which lines the money block of a rental shows, in order (approved mockup, tab "odmoney"). Display only: every amount
    /// comes from `handOver`, `collectOnDeliveryShown`, `handOverCash` and `returnMoney`, and the hand-over button, the sheets and
    /// the share image keep asking those rules themselves.
    static func moneyBlock(status: OrderStatus, subtotal: Double, discount: Double, total: Double, deposit: Double,
                           securityDeposit: Double, lateFee: Double, damageFee: Double, payments: [OrderPaymentLine],
                           hasPlan: Bool, stages: [OrderInstallment]?, summary: InstallmentSummary?, collateralShown: Bool,
                           cancelKept: Double?, currency: ShopCurrency, pickupTotal: Double? = nil) -> OrderMoneyBlock {
        let cash = handOverCash(orderType: .rent, status: status, total: total, deposit: deposit, securityDeposit: securityDeposit,
                                payments: payments, hasPlan: hasPlan, stages: stages, currency: currency)
        var cancelRows: [OrderMoneyLine] = []
        if let cancelKept, cancelKept > 0, status == .cancelled {
            // #1491: an order without a plan collected its single deposit
            let collected = hasPlan ? (summary?.collected ?? 0) : deposit
            cancelRows = [.cancelKept(cancelKept), .cancelRefund(max(0, collected - cancelKept))]
        }

        var lines: [OrderMoneyLine] = [.subtotal(subtotal)]
        if discount > 0 { lines.append(.discount(discount)) }
        lines.append(.rentalTotal(total))
        // #1199: the stages replace the single deposit line
        if deposit > 0 && !hasPlan { lines.append(.depositPaid(deposit)) }
        if hasPlan {
            lines.append(.stages)
            lines += cancelRows // the shop kept / gave back lines read under the stages (H4 of the mockup)
        }
        // the collateral section carries the money (and "Khi nhận trả") when it shows
        if securityDeposit > 0 && !collateralShown && cash == nil { lines.append(.collateralMoney(securityDeposit)) }

        var returnLine: OrderMoneyLine?
        var amountDue: Double?
        switch status {
        case .reserved:
            if let cash {
                amountDue = cash.rentalLeft
                lines.append(.cashAtHandOver(cash))
            } else {
                let money = handOver(total: total, deposit: deposit, securityDeposit: securityDeposit, payments: payments)
                if money.paidBefore > 0 { lines.append(.alreadyCollected(money.paidBefore)) }
                let collect = collectOnDeliveryShown(total: total, deposit: deposit, securityDeposit: securityDeposit, payments: payments,
                                                     hasPlan: hasPlan, stages: stages, currency: currency)
                amountDue = collect
                lines.append(.collectAtHandOver(collect))
            }
        case .pickuped:
            let money = returnMoney(lateFee: lateFee, damageFee: damageFee, securityDeposit: securityDeposit, payments: payments,
                                    deposit: deposit, total: total, pickupTotal: pickupTotal)
            if lateFee > 0 { lines.append(.lateFee(lateFee)) }
            if damageFee > 0 { lines.append(.damageFee(damageFee)) }
            if money.rentChange != 0 { lines.append(.rentChange(money.rentChange)) }
            var row: OrderMoneyLine?
            if money.refund > 0 {
                row = .giveBackAtReturn(money.refund)
            } else if money.collect > 0 {
                row = .collectAtReturn(money.collect)
            }
            if let row {
                if collateralShown { returnLine = row } else { lines.append(row) }
            }
        default:
            if !hasPlan { lines += cancelRows }
            if lateFee > 0 { lines.append(.lateFee(lateFee)) }
            if damageFee > 0 { lines.append(.damageFee(damageFee)) }
        }

        var plan: OrderMoneyPlan?
        if hasPlan {
            let all = stages ?? []
            let collected = summary?.collected ?? all.reduce(0) { $0 + $1.paidAmount }
            let remaining = max(0, (summary?.planned ?? all.reduce(0) { $0 + $1.amount }) - collected)
            plan = OrderMoneyPlan(shownKeys: all.filter { !($0.isRest && !$0.isPaid && status == .reserved) }.map(\.key),
                                  percent: summary?.percentCollected ?? 0,
                                  collected: collected,
                                  remaining: amountDue.map { abs($0 - remaining) < 0.005 } == true ? nil : remaining)
        }
        return OrderMoneyBlock(lines: lines, returnLine: returnLine, plan: plan)
    }

    /// #1494 one "Phụ thu" instead of "Phí trễ" + "Phụ phí": the field starts at the saved total
    static func surchargeShown(lateFee: Double, damageFee: Double) -> Double { lateFee + damageFee }

    /// #1494 what a save of the one field sends: nil when the typed total equals the saved total (nothing to send, an old
    /// order keeps its two fields), else everything in `damageFee` with `lateFee` 0 (the sum, as old apps read it, is the same)
    static func surchargeUpdate(typed: Double, savedLateFee: Double, savedDamageFee: Double) -> (lateFee: Double, damageFee: Double)? {
        typed == savedLateFee + savedDamageFee ? nil : (0, typed)
    }

    /// #1744 (owner 09/12): the settle button of a received order says which way the money goes: "Hoàn tiền 850.000" when the
    /// shop gives back, "Thu tiền 150.000" when the customer pays more, "Hoàn tiền" when nothing moves
    static func settleButtonTitle(_ money: ReturnMoney, format: (Double) -> String = { MoneyFormatter.format($0) }) -> String {
        if money.collect > 0 { return String(format: "order.settle.collectAmount".localized(), format(money.collect)) }
        if money.refund > 0 { return String(format: "order.settle.refundAmount".localized(), format(money.refund)) }
        return "order.settle".localized()
    }

    /// #1750 `pickupTotal` is the order's `pickupTotalAmount` (#505): the rent change `total − pickupTotal` is settled here and
    /// the excess deposit is measured against the rent at hand-over; nil (not recorded) keeps the rule as before
    static func returnMoney(lateFee: Double, damageFee: Double, securityDeposit: Double,
                            payments: [OrderPaymentLine], deposit: Double = 0, total: Double = 0,
                            pickupTotal: Double? = nil) -> ReturnMoney {
        ReturnMoney(lateFee: lateFee, damageFee: damageFee, collateralMoney: securityDeposit,
                    settledBefore: paid(payments, purpose: "RETURN_ADJUSTMENT"),
                    excessDeposit: max(0, deposit - (pickupTotal ?? total)),
                    rentChange: rentChange(total: total, pickupTotal: pickupTotal))
    }

    /// #1750 `totalAmount − pickupTotalAmount`, 0 when no hand-over total was recorded (API `computeOrderBalance`)
    static func rentChange(total: Double, pickupTotal: Double?) -> Double {
        pickupTotal.map { total - $0 } ?? 0
    }

    /// `amountDue` / `refundDue` of `computeOrderBalance`
    static func balance(orderType: OrderType, status: OrderStatus, total: Double, deposit: Double,
                        securityDeposit: Double, lateFee: Double, damageFee: Double,
                        payments: [OrderPaymentLine], pickupTotal: Double? = nil) -> (amountDue: Double, refundDue: Double) {
        switch (orderType, status) {
        case (.sale, _):
            return (max(0, total - paid(payments, purpose: "SALE")), 0)
        case (.rent, .reserved):
            return (handOver(total: total, deposit: deposit, securityDeposit: securityDeposit, payments: payments).due, 0)
        case (.rent, .pickuped):
            let money = returnMoney(lateFee: lateFee, damageFee: damageFee, securityDeposit: securityDeposit,
                                    payments: payments, deposit: deposit, total: total, pickupTotal: pickupTotal)
            return (money.collect, money.refund)
        default:
            return (0, 0)
        }
    }

    /// nil when new photos would take the order above `maxNotePhotos`. An old order already above it can still change
    /// its text and remove photos (#1425)
    static func notesPlan(original: [String], kept: [String], newCount: Int) -> NotesSavePlan? {
        guard newCount == 0 || kept.count + newCount <= maxNotePhotos else { return nil }
        return NotesSavePlan(keptURLs: kept == original ? nil : kept, newCount: newCount)
    }

    static func statusErrorOutcome(_ error: NSError) -> StatusErrorOutcome {
        let message = error.localizedDescription.localized()
        let isClientError = error.domain != NSURLErrorDomain && (400..<500).contains(error.code)
        return StatusErrorOutcome(message: message, reload: isClientError)
    }

    /// #891 (owner): "Người tạo" of the detail: the flat `createdByName`, else the nested creator; nil when empty
    static func creatorName(_ detail: OrderDetail) -> String? {
        let flat = detail.createdByName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !flat.isEmpty { return flat }
        let nested = [detail.createdBy?.firstName, detail.createdBy?.lastName]
            .compactMap { $0?.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
        return nested.isEmpty ? nil : nested
    }

    /// #1618: the order's branch on the detail, for an owner with 2+ active branches (a one-branch shop and the
    /// branch roles only ever see one branch); nil when the name is blank
    static func branchName(_ name: String?, role: Role?, activeOutletCount: Int) -> String? {
        guard role == .merchant, activeOutletCount >= 2 else { return nil }
        let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    /// `dd/MM/yy` civil day (#888)
    static func dayMonth(_ date: Date, timeZone: TimeZone = Date.shopTimeZone) -> String {
        DayFormatter.dmy(date, timeZone: timeZone)
    }

    /// #482 step "Đã đặt": "14:32 28/09" in the shop zone; "14:32 28/12/25" when not the current year
    static func createdStamp(_ date: Date, now: Date = Date(), timeZone: TimeZone = Date.shopTimeZone) -> String {
        DayFormatter.dmyTime(date, timeZone: timeZone) // #888: "28/09/26 14:32"
    }

    /// Whole civil days from pickup to return (a same-day rental is 1 day)
    static func rentalDays(pickup: Date?, return returnDate: Date?, timeZone: TimeZone = Date.shopTimeZone) -> Int? {
        guard let pickup, let returnDate else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: pickup),
                                           to: calendar.startOfDay(for: returnDate)).day ?? 0
        return max(1, days + 1)
    }

    // MARK: Header (#643)

    /// "Đơn thuê #100234" / "Đơn bán #100234"
    static func titleKey(orderType: OrderType) -> String {
        orderType == .sale ? "order.header.title.sale" : "order.header.title.rent"
    }

    static func headerCustomer(name: String?, phone: String?) -> OrderHeaderCustomer {
        let trimmedName = (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedPhone = (phone ?? "").replacingOccurrences(of: " ", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let hasName = !trimmedName.isEmpty && trimmedName != "N/A"
        return OrderHeaderCustomer(name: hasName ? trimmedName : nil,
                                   phone: trimmedPhone.isEmpty ? nil : trimmedPhone)
    }

    /// Rentals that are not cancelled show the three steps (and then the "Lịch thuê" row is not needed)
    static func showsSteps(orderType: OrderType, status: OrderStatus) -> Bool {
        orderType == .rent && [.reserved, .pickuped, .returned].contains(status)
    }

    /// Đặt (created) · Giao (handed over, else planned) · Trả (returned, else planned)
    static func headerSteps(status: OrderStatus, createdAt: Date, pickupPlanAt: Date?, pickedUpAt: Date?,
                            returnPlanAt: Date?, returnedAt: Date?, itemsReceivedAt: Date? = nil) -> [OrderHeaderStep] {
        let reached: Int
        switch status {
        case .reserved: reached = 1
        case .pickuped: reached = 2
        case .returned: reached = 3
        default: reached = 0
        }
        return [
            OrderHeaderStep(kind: .booked, done: reached >= 1, date: createdAt),
            OrderHeaderStep(kind: .handOver, done: reached >= 2, date: pickedUpAt ?? pickupPlanAt),
            // #1744: the items are back (still PICKUPED): the step is done with the receive time
            status == .pickuped && itemsReceivedAt != nil
                ? OrderHeaderStep(kind: .returnBack, done: true, date: itemsReceivedAt, itemsReceived: true)
                : OrderHeaderStep(kind: .returnBack, done: reached >= 3, date: returnedAt ?? returnPlanAt),
        ]
    }

    /// Planned day against today, both Vietnam civil days (#643): reserved counts to the hand-over day,
    /// picked up to the return day; a late return leaves the box with the day count only
    /// #1744: items received → nothing ("trả hôm nay" no longer applies)
    static func headerRemainder(status: OrderStatus, pickupPlanAt: Date?, returnPlanAt: Date?, itemsReceived: Bool = false,
                                now: Date = Date(), timeZone: TimeZone = Date.shopTimeZone) -> OrderHeaderRemainder {
        if itemsReceived && status == .pickuped { return .none }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        func daysUntil(_ date: Date) -> Int {
            calendar.dateComponents([.day], from: calendar.startOfDay(for: now),
                                    to: calendar.startOfDay(for: date)).day ?? 0
        }
        switch status {
        case .returned:
            return .returned
        case .reserved:
            guard let pickupPlanAt else { return .none }
            let days = daysUntil(pickupPlanAt)
            if days > 0 { return .handOverIn(days) }
            return days == 0 ? .handOverToday : .pickupOverdue(-days)
        case .pickuped:
            guard let returnPlanAt else { return .none }
            let days = daysUntil(returnPlanAt)
            if days > 0 { return .returnIn(days) }
            return days == 0 ? .returnToday : .none
        default:
            return .none
        }
    }

    /// "7 ngày · trả sau 2 ngày"; "7 ngày" alone when nothing remains to say
    /// #893 (owner): the detail shows no overdue banner (late pickup or late return); Việc cần làm shows lateness
    static let showsLateBanner = false

    static func headerSummary(days: Int?, remainder: OrderHeaderRemainder) -> String? {
        var parts: [String] = []
        if let days { parts.append(PluralText.format("%d days", count: days, days)) }
        switch remainder {
        case .returnIn: break // #891 (owner): no "trả sau N ngày" countdown
        case .returnToday: parts.append("order.header.returnToday".localized())
        case .handOverIn: break // #891 (owner): no "lấy sau N ngày" countdown
        case .handOverToday: parts.append("order.header.handOverToday".localized())
        case .pickupOverdue: break // #893 (owner): no overdue text in the detail; Việc cần làm shows lateness
        case .returned: parts.append("order.header.returned".localized())
        case .none: break
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }
}

/// #1744 "Nhận đồ, trả sau": the texts of a rental whose items came back and whose money is settled later
enum ItemsReceivedLogic {
    /// The second button of the return sheet works when everything came back, or when the note says what is missing
    static func canReceive(complete: Bool, note: String) -> Bool {
        complete || !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// "Đủ đồ · Bẩn vạt váy" / "Thiếu đồ · Thiếu khăn voan" / "Đủ đồ"
    static func state(complete: Bool?, note: String?) -> String {
        let label = (complete == false ? "order.received.missing" : "order.received.complete").localized()
        let note = note?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return note.isEmpty ? label : "\(label) · \(note)"
    }

    /// "Lan · 03/12/26 14:00" (a list row passes withTime false: "Lan · 03/12/26"); the time alone when the name is
    /// unknown; nil before the items came back
    static func byLine(name: String?, at: Date?, withTime: Bool = true, timeZone: TimeZone = Date.shopTimeZone) -> String? {
        guard let at else { return nil }
        let time = withTime ? DayFormatter.dmyTime(at, timeZone: timeZone) : DayFormatter.dmy(at, timeZone: timeZone)
        let name = name?.trimmingCharacters(in: .whitespaces) ?? ""
        return name.isEmpty ? time : "\(name) · \(time)"
    }
}

/// #1814: a tap on an item line of the order detail opens the product detail of that line's `productId`
enum OrderItemOpenLogic {
    enum Decision: Equatable {
        /// Load this product, then push its detail
        case open(productId: Int)
        /// An old order line without a product id: one catalog sentence, the order stays
        case unavailable
    }

    static func decide(productId: Int?) -> Decision {
        guard let productId, productId > 0 else { return .unavailable }
        return .open(productId: productId)
    }

    /// While the product loads a second tap is ignored, so two screens are never pushed
    struct LoadGuard {
        private(set) var isLoading = false

        /// true when the caller may start loading
        mutating func begin() -> Bool {
            guard !isLoading else { return false }
            isLoading = true
            return true
        }

        mutating func finish() { isLoading = false }
    }
}
