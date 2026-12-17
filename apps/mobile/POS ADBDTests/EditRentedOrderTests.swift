import UIKit
import XCTest
@testable import POS_ADBD

/// #1762 "Sửa đơn đang thuê": a rental that is out (RENT, PICKUPED) opens in Sửa đơn like a booked one. The pickup day, the
/// booking deposit and (with points used) the customer are locked; the return day moves earlier or later, from today; the
/// save sheet says what Nhận trả will settle. Examples M1-M12 and X1 are the spec's (`.agent/changes/1762-edit-rented-order/
/// spec.md`), D1-D9 are its Vietnam-day cases, each run with the phone set to four zones.
final class EditRentedOrderTests: XCTestCase {
    private static let zones = ["Asia/Tokyo", "America/Los_Angeles", "UTC", "Asia/Ho_Chi_Minh"]
    private var savedZone: TimeZone!
    private var savedTZ: String?

    /// T6 11/12/2026, 12:00 in Vietnam (the spec's "today")
    private let today = EditRentedOrderTests.at("2026-12-11T05:00:00Z")

    override func setUp() {
        super.setUp()
        savedZone = NSTimeZone.default
        savedTZ = ProcessInfo.processInfo.environment["TZ"]
    }

    override func tearDown() {
        restoreZone()
        super.tearDown()
    }

    // MARK: Helpers

    private static func at(_ text: String) -> Date {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        return ISO8601DateFormatter().date(from: text)!
    }

    private func at(_ text: String) -> Date { Self.at(text) }

    private func iso(_ date: Date?) -> String? { date?.dateServerISOString() }

    private func setPhoneZone(_ zone: TimeZone) {
        setenv("TZ", zone.identifier, 1)
        tzset()
        NSTimeZone.resetSystemTimeZone()
        NSTimeZone.default = zone
    }

    private func restoreZone() {
        if let savedTZ { setenv("TZ", savedTZ, 1) } else { unsetenv("TZ") }
        tzset()
        NSTimeZone.resetSystemTimeZone()
        NSTimeZone.default = savedZone
    }

    private func inEachPhoneZone(_ body: (String) throws -> Void) rethrows {
        for id in Self.zones {
            setPhoneZone(TimeZone(identifier: id)!)
            try body(id)
        }
        restoreZone()
    }

    /// A day tapped in FSCalendar: midnight of that day in the phone's zone
    private func devicePick(_ year: Int, _ month: Int, _ day: Int) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        return calendar.date(from: DateComponents(year: year, month: month, day: day))!
    }

    /// The end of a Vietnam day as the cart sends a return day: `day` = `yyyy-MM-dd` of the next day at 16:59:59Z
    private func endOf(_ day: Int, month: Int = 12, year: Int = 2026) -> Date {
        let key = String(format: "%04d-%02d-%02dT16:59:59Z", year, month, day)
        return at(key)
    }

    private let vat = "2026-12-09T17:00:00.000Z" // 10/12 00:00 in Vietnam

    private let vay = #"{"id":1,"quantity":1,"unitPrice":100000,"totalPrice":300000,"productId":11,"productName":"Váy A","pricingType":"DAILY","rentalDays":3}"#
    private let vest = #"{"id":2,"quantity":1,"unitPrice":150000,"totalPrice":150000,"productId":12,"productName":"Vest B","pricingType":"FIXED","rentalDays":1}"#

    /// R of the spec: Váy A DAILY 100.000 × 1, 10/12 → 12/12 (3 days), total 300.000, Cọc 100.000, handed over at 300.000
    private func order(total: Double = 300_000, pickupTotal: Double? = 300_000, deposit: Double = 100_000, collateral: Double = 0,
                       late: Double = 0, damage: Double = 0, points: Int = 0, status: String = "PICKUPED", type: String = "RENT",
                       pickup: String = "2026-12-09T17:00:00.000Z", returnAt: String = "2026-12-12T16:59:59.000Z",
                       items: [String]? = nil, discount: Double = 0) throws -> Order {
        let lines = (items ?? [vay]).joined(separator: ",")
        let pickupTotalJSON = pickupTotal.map { ",\"pickupTotalAmount\":\(Int($0))" } ?? ""
        let json = """
        {"id":42,"orderNumber":"482913","orderType":"\(type)","status":"\(status)","createdAt":"2026-12-01T03:00:00.000Z",\
        "updatedAt":"2026-12-01T03:00:00.000Z","customerName":"Trần Minh","customerFirstName":"Trần","customerLastName":"Minh",\
        "outletId":1,"outletName":"A","customerId":9,"createdById":1,"createdByName":"B","totalAmount":\(Int(total)),\
        "depositAmount":\(Int(deposit)),"securityDeposit":\(Int(collateral)),"lateFee":\(Int(late)),"damageFee":\(Int(damage)),\
        "discountValue":\(Int(discount)),"discountAmount":\(Int(discount)),"discountType":"amount",\
        "pickupPlanAt":"\(pickup)","returnPlanAt":"\(returnAt)","loyaltyPointsRedeemed":\(points),\
        "orderItems":[\(lines)]\(pickupTotalJSON)}
        """
        return try JSONDecoder.shared.decode(Order.self, from: Data(json.utf8))
    }

    private func cart(_ order: Order, payments: [OrderPaymentLine] = []) -> Cart {
        Cart.fromOrder(order, payments: payments)
    }

    /// The days the user picks in the calendar change the return day only
    private func pickReturn(_ cart: Cart, endOfDay: Date) {
        cart.returnPlanAt = endOfDay
        cart.syncRentalDaysFromDates()
    }

    private func daily(_ id: Int, _ name: String, price: Double, days: Int = 3) -> CartItem {
        var item = CartItem(productId: id, productName: name, barcode: nil, quantity: 1, price: price, deposit: 0,
                            originalRentPrice: price, originalSalePrice: 0)
        item.pricingType = "DAILY"
        item.rentalDays = days
        return item
    }

    private func atReturn(_ cart: Cart) -> EditOrderAtReturn? { EditOrderSheetLogic.atReturn(cart) }

    // MARK: A. Entry and Gia hạn

    func testARentalThatIsOutOpensSuaDonForWhoManagesOrders() {
        func actions(_ type: OrderType, _ status: OrderStatus, manage: Bool = true, received: Bool = false) -> OrderDetailActions {
            OrderDetailLogic.actions(orderType: type, status: status, canManageOrders: manage, canDeleteCancelled: true,
                                     itemsReceived: received)
        }
        XCTAssertTrue(actions(.rent, .pickuped).canEdit)
        XCTAssertFalse(actions(.rent, .pickuped, manage: false).canEdit, "Q1: orders.manage only, staff cannot")
        XCTAssertTrue(actions(.rent, .pickuped, received: true).canEdit, "a #1744 order, items back, still opens it")
        XCTAssertFalse(actions(.rent, .returned).canEdit)
        XCTAssertFalse(actions(.rent, .cancelled).canEdit)
        XCTAssertTrue(actions(.rent, .reserved).canEdit, "a booked rental stays editable")
        XCTAssertTrue(actions(.sale, .completed).canEdit, "a completed sale stays editable")
        XCTAssertFalse(actions(.sale, .cancelled).canEdit)
    }

    func testTheSheetOfARentalThatIsOutHasSuaDonAndNoGiaHan() {
        let actions = OrderDetailLogic.actions(orderType: .rent, status: .pickuped, canManageOrders: true, canDeleteCancelled: true)
        let sheet = OrderDetailLogic.sheetActions(actions, orderType: .rent)
        XCTAssertEqual(sheet.main.map { "\($0)" }, ["edit", "history"])
        XCTAssertFalse((sheet.main + sheet.destructive).map { "\($0)" }.contains("extend"))
        let staff = OrderDetailLogic.actions(orderType: .rent, status: .pickuped, canManageOrders: false, canDeleteCancelled: false)
        XCTAssertEqual(OrderDetailLogic.sheetActions(staff, orderType: .rent).main.map { "\($0)" }, ["history"],
                       "staff lose Gia hạn and get no Sửa đơn")
    }

    func testGiaHanIsGoneFromTheApp() throws {
        XCTAssertNil(NSClassFromString("POS_ADBD.OrderExtendSheetViewController"))
        for language in ["vi-VN", "en", "ja", "ko", "zh-Hans", "zh-Hant", "fr", "de", "ru", "th", "id", "es"] {
            let bundle = try bundle(language)
            for key in ["order.extend", "order.extend.extraRent", "order.sheet.extend.subtitle", "order.sheetTitle.extend"] {
                XCTAssertEqual(bundle.localizedString(forKey: key, value: "MISSING", table: nil), "MISSING", "\(language) \(key)")
            }
        }
    }

    func testTheReturnSheetLinksToSuaDonForWhoMayEdit() {
        XCTAssertTrue(RentedOrderEdit.showsReturnEditLink(canEdit: true, orderType: .rent, status: .pickuped))
        XCTAssertFalse(RentedOrderEdit.showsReturnEditLink(canEdit: false, orderType: .rent, status: .pickuped))
        XCTAssertFalse(RentedOrderEdit.showsReturnEditLink(canEdit: true, orderType: .rent, status: .reserved))
        XCTAssertFalse(RentedOrderEdit.showsReturnEditLink(canEdit: true, orderType: .sale, status: .completed))
        XCTAssertFalse(RentedOrderEdit.showsReturnEditLink(canEdit: true, orderType: .rent, status: .returned))
    }

    // MARK: B. What the cart locks

    func testTheCartKnowsARentalThatIsOut() throws {
        let rented = cart(try order())
        XCTAssertTrue(rented.isRentedEdit)
        XCTAssertTrue(RentedOrderEdit.pickupLocked(rented))
        XCTAssertTrue(RentedOrderEdit.depositLocked(rented))
        XCTAssertFalse(RentedOrderEdit.customerLocked(rented))

        let booked = cart(try order(pickupTotal: nil, status: "RESERVED"))
        XCTAssertFalse(booked.isRentedEdit)
        XCTAssertFalse(RentedOrderEdit.pickupLocked(booked))
        XCTAssertFalse(RentedOrderEdit.depositLocked(booked))
        XCTAssertFalse(Cart().isRentedEdit, "a new order is never a rented edit")
    }

    /// Q3: points used on the order grey the customer row
    func testPointsUsedLockTheCustomer() throws {
        XCTAssertTrue(RentedOrderEdit.customerLocked(cart(try order(points: 50))))
        XCTAssertFalse(RentedOrderEdit.customerLocked(cart(try order(points: 0))))
        XCTAssertFalse(RentedOrderEdit.customerLocked(cart(try order(points: 50, status: "RESERVED"))), "a booked order keeps its customer row")
    }

    func testTheLoadedOrderIsKeptForTheMoneyRule() throws {
        let rented = cart(try order(total: 400_000, pickupTotal: 300_000, deposit: 100_000, collateral: 1_000_000, late: 5_000, damage: 7_000, points: 20),
                          payments: [OrderPaymentLine(amount: 20_000, status: "COMPLETED", notes: "RETURN_ADJUSTMENT")])
        let original = try XCTUnwrap(rented.editOriginal)
        XCTAssertEqual(original.status, .pickuped)
        XCTAssertEqual(original.totalAmount, 400_000)
        XCTAssertEqual(original.pickupTotal, 300_000)
        XCTAssertEqual(original.depositAmount, 100_000)
        XCTAssertEqual(original.securityDeposit, 1_000_000)
        XCTAssertEqual(original.lateFee, 5_000)
        XCTAssertEqual(original.damageFee, 7_000)
        XCTAssertEqual(original.loyaltyPointsRedeemed, 20)
        XCTAssertEqual(iso(original.pickupPlanAt), vat)
    }

    func testTheLoadedOrderSurvivesTheSavedDraftAndAnOldDraftStillOpens() throws {
        let rented = cart(try order(pickupTotal: nil, points: 9))
        let data = try JSONEncoder().encode(rented.makeDiskSnapshot())
        let restored = Cart()
        restored.applyDiskSnapshot(try JSONDecoder().decode(Cart.DiskSnapshot.self, from: data))
        XCTAssertEqual(restored.editOriginal, rented.editOriginal)
        XCTAssertNil(restored.editOriginal?.pickupTotal)
        XCTAssertEqual(restored.editOriginal?.loyaltyPointsRedeemed, 9)

        // a draft saved before #1762 has none of the new keys
        var original = try XCTUnwrap(try JSONSerialization.jsonObject(with: JSONEncoder().encode(rented.editOriginal)) as? [String: Any])
        for key in ["totalAmount", "pickupTotal", "depositAmount", "securityDeposit", "lateFee", "damageFee", "loyaltyPointsRedeemed"] {
            original.removeValue(forKey: key)
        }
        let old = try JSONDecoder().decode(CartEditOriginal.self, from: JSONSerialization.data(withJSONObject: original))
        XCTAssertNil(old.totalAmount)
        XCTAssertNil(old.loyaltyPointsRedeemed)
        XCTAssertEqual(old.orderNumber, "482913")
    }

    // MARK: Q2, a rented order opens with the order's current days

    func testExtendedOrderOpensWithItsCurrentDays() throws {
        // X1: R extended by an old app's Gia hạn to 13/12 with 100.000 extra: total 400.000, the line still says 3 days
        let extended = cart(try order(total: 400_000, pickupTotal: 300_000, returnAt: "2026-12-13T16:59:59.000Z"))
        XCTAssertEqual(extended.items[0].rentalDays, 4, "the day line takes pickup → return")
        XCTAssertEqual(extended.totalAmount, 400_000)
        XCTAssertEqual(atReturn(extended), EditOrderAtReturn(kind: .collect, amount: 100_000), "X1: Thu thêm 100.000, nothing dropped")
        XCTAssertFalse(EditOrderSheetLogic.confirm(extended).itemsChanged, "opening it is not a change")
    }

    func testABookedOrderKeepsItsStoredDays() throws {
        let booked = cart(try order(pickupTotal: nil, status: "RESERVED", returnAt: "2026-12-13T16:59:59.000Z"))
        XCTAssertEqual(booked.items[0].rentalDays, 3, "unchanged for a booked order")
    }

    // MARK: C. Save step, M1-M12 and X1

    func testM1ReturnLaterAsksForMore() throws {
        let c = cart(try order())
        pickReturn(c, endOfDay: endOf(14))           // → T2 14/12, 5 days
        XCTAssertEqual(c.totalAmount, 500_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 200_000))
        let confirm = EditOrderSheetLogic.confirm(c)
        XCTAssertEqual(confirm.atReturn, EditOrderAtReturn(kind: .collect, amount: 200_000))
        XCTAssertNil(confirm.collectAtHandOver, "no Thu khi giao for a rental that is out")
        XCTAssertEqual(confirm.atReturn?.titleKey, "products.cart.edit.collectAtReturn")
    }

    func testM2ThuChanIsHeldAndGivenBack() throws {
        let c = cart(try order(collateral: 1_000_000))
        pickReturn(c, endOfDay: endOf(14))
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .refund, amount: 800_000))
        XCTAssertEqual(atReturn(c)?.titleKey, "products.cart.edit.refundAtReturn")
    }

    func testM3ReturnEarlierGivesBack() throws {
        let c = cart(try order())
        pickReturn(c, endOfDay: endOf(11))           // today, 2 days
        XCTAssertEqual(c.totalAmount, 200_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .refund, amount: 100_000))
    }

    func testM4AddingAnItemIsPricedOverTheOrderDays() throws {
        let c = cart(try order())
        c.addItem(daily(13, "Khăn C", price: 30_000))
        XCTAssertEqual(c.totalAmount, 390_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 90_000))
    }

    func testM5RemovingAnItemGivesItBack() throws {
        let c = cart(try order(total: 450_000, pickupTotal: 450_000, items: [vay, vest]))
        XCTAssertEqual(c.totalAmount, 450_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .nothing, amount: 0), "nothing changed, nothing to settle")
        c.removeItem(at: 1)
        XCTAssertEqual(c.totalAmount, 300_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .refund, amount: 150_000))
    }

    func testM6SwapAnItem() throws {
        let c = cart(try order())
        c.removeItem(at: 0)
        c.addItem(daily(14, "Váy D", price: 120_000))
        XCTAssertEqual(c.totalAmount, 360_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 60_000))
    }

    func testM7LinePriceChange() throws {
        let c = cart(try order())
        c.updatePrice(at: 0, price: 80_000)
        XCTAssertEqual(c.totalAmount, 240_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .refund, amount: 60_000))
    }

    func testM8DiscountAtReturnThenSurcharge() throws {
        // after M1 the order is saved with total 500.000 (P stays 300.000); at Nhận trả the owner opens Sửa đơn › discount 50.000
        let c = cart(try order(total: 500_000, pickupTotal: 300_000, returnAt: "2026-12-14T16:59:59.000Z"))
        XCTAssertEqual(c.totalAmount, 500_000)
        c.discount = 50_000
        XCTAssertEqual(c.totalAmount, 450_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 150_000))
        // then Nhận trả adds a 30.000 surcharge: its total is 180.000 (the surcharge is not in the save step)
        let money = OrderDetailLogic.returnMoney(lateFee: 0, damageFee: 30_000, securityDeposit: 0, payments: [], deposit: 100_000,
                                                 total: 450_000, pickupTotal: 300_000)
        XCTAssertEqual(money.collect, 180_000)
    }

    func testM9ADepositAboveTheRentOffsetsTheRise() throws {
        let c = cart(try order(deposit: 500_000))
        pickReturn(c, endOfDay: endOf(14))
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .nothing, amount: 0), "excess deposit 200.000 covers the rise")
        XCTAssertEqual(atReturn(c)?.titleKey, "products.cart.edit.atReturnNothing")
    }

    func testM10OrderWithoutHandOverTotalUsesItsLoadedTotal() throws {
        let c = cart(try order(pickupTotal: nil))
        pickReturn(c, endOfDay: endOf(14))
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 200_000), "P' = the total as loaded")
    }

    func testM11SecondEditKeepsTheHandOverTotal() throws {
        // after M10 the server stored P = 300.000 and the total is 500.000; the second edit returns on 13/12 (4 days)
        let c = cart(try order(total: 500_000, pickupTotal: 300_000, returnAt: "2026-12-14T16:59:59.000Z"))
        pickReturn(c, endOfDay: endOf(13))
        XCTAssertEqual(c.totalAmount, 400_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 100_000))
    }

    func testM12TheMockupOrder() throws {
        // 482913: Váy cưới 100.000/ngày + Vest 300.000/lần, 10/12 → 15/12 (6 days), T = P = 900.000, Cọc 300.000, thế chân 1.000.000
        let wedding = #"{"id":1,"quantity":1,"unitPrice":100000,"totalPrice":600000,"productId":11,"productName":"Váy cưới","pricingType":"DAILY","rentalDays":6}"#
        let suit = #"{"id":2,"quantity":1,"unitPrice":300000,"totalPrice":300000,"productId":12,"productName":"Vest","pricingType":"FIXED","rentalDays":1}"#
        let c = cart(try order(total: 900_000, pickupTotal: 900_000, deposit: 300_000, collateral: 1_000_000,
                               returnAt: "2026-12-15T16:59:59.000Z", items: [wedding, suit]),
                     payments: [])
        XCTAssertEqual(c.totalAmount, 900_000)
        c.removeItem(at: 1)
        pickReturn(c, endOfDay: endOf(13))           // CN 13/12
        XCTAssertEqual(c.totalAmount, 400_000)
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .refund, amount: 1_500_000))
    }

    func testSettledReturnPaymentsAndStoredFeesCount() throws {
        // a 50.000 refund already settled and a 10.000 stored surcharge: net = 10.000 + 200.000 − 50.000
        let c = cart(try order(damage: 10_000),
                     payments: [OrderPaymentLine(amount: 50_000, status: "COMPLETED", notes: "RETURN_ADJUSTMENT"),
                                OrderPaymentLine(amount: 99_000, status: "PENDING", notes: "RETURN_ADJUSTMENT"),
                                OrderPaymentLine(amount: 70_000, status: "COMPLETED", notes: "PICKUP")])
        pickReturn(c, endOfDay: endOf(14))
        XCTAssertEqual(atReturn(c), EditOrderAtReturn(kind: .collect, amount: 160_000))
    }

    func testTheSaveStepEqualsTheDetailAndTheServerAfterSaving() throws {
        // the rule the detail's "Khi nhận trả" and the API's computeOrderBalance share: the same numbers after the save
        let c = cart(try order(collateral: 1_000_000), payments: [])
        pickReturn(c, endOfDay: endOf(14))
        let shown = try XCTUnwrap(atReturn(c))
        let after = OrderDetailLogic.balance(orderType: .rent, status: .pickuped, total: c.totalAmount, deposit: c.depositAmount,
                                             securityDeposit: 1_000_000, lateFee: 0, damageFee: 0, payments: [], pickupTotal: 300_000)
        XCTAssertEqual(shown.kind, .refund)
        XCTAssertEqual(shown.amount, after.refundDue)
        XCTAssertEqual(after.amountDue, 0)
    }

    func testOtherOrdersHaveNoReturnRow() throws {
        XCTAssertNil(atReturn(cart(try order(pickupTotal: nil, status: "RESERVED"))))
        XCTAssertNil(atReturn(cart(try order(pickupTotal: nil, status: "COMPLETED", type: "SALE"))))
        XCTAssertNil(atReturn(Cart()))
        // payments unknown (an edit started without the detail): no number rather than a wrong one
        XCTAssertNil(atReturn(Cart.fromOrder(try order())))
    }

    // MARK: D. Return day, Vietnam civil days, any phone zone

    func testD1TodayAndLaterAreOpenThePickupDayIsNot() {
        inEachPhoneZone { id in
            let pickup = at(vat)                            // 10/12
            func can(_ day: Int) -> Bool { RentedOrderEdit.canPickReturn(devicePick(2026, 12, day), pickup: pickup, now: today) }
            XCTAssertFalse(can(9), id)
            XCTAssertFalse(can(10), "the pickup day is grey, \(id)")
            XCTAssertTrue(can(11), id)
            XCTAssertTrue(can(12), id)
            XCTAssertTrue(can(30), id)
        }
    }

    func testD2TheLastSecondOfTodayStillAllowsToday() {
        inEachPhoneZone { id in
            let now = at("2026-12-11T16:59:59Z")            // 23:59:59 in Vietnam, 11/12
            XCTAssertTrue(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 11), pickup: at(vat), now: now), id)
        }
    }

    func testD3TheFirstSecondOfTomorrowClosesToday() {
        inEachPhoneZone { id in
            let now = at("2026-12-11T17:00:00Z")            // 00:00 in Vietnam, 12/12
            XCTAssertFalse(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 11), pickup: at(vat), now: now), id)
            XCTAssertTrue(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 12), pickup: at(vat), now: now), id)
            XCTAssertEqual(RentedOrderEdit.floorKey(pickup: at(vat), now: now), "2026-12-12", id)
        }
    }

    func testD4ASameDayPickupAndReturnIsOneDay() throws {
        try inEachPhoneZone { id in
            let c = cart(try order(pickup: "2026-12-10T17:00:00.000Z", returnAt: "2026-12-12T16:59:59.000Z")) // pickup 11/12
            XCTAssertTrue(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 11), pickup: try XCTUnwrap(c.pickupPlanAt), now: today), id)
            let newReturn = try XCTUnwrap(RentedOrderEdit.newReturn(devicePick: devicePick(2026, 12, 11), current: c.returnPlanAt))
            XCTAssertEqual(iso(newReturn), "2026-12-11T16:59:59.000Z", id)
            c.returnPlanAt = newReturn
            c.syncRentalDaysFromDates()
            XCTAssertEqual(CartV2Logic.rentalDays(pickup: try XCTUnwrap(c.pickupPlanAt), return: newReturn), 1, id)
            XCTAssertEqual(c.items[0].rentalDays, 1, id)
            XCTAssertEqual(c.totalAmount, 100_000, "1 × price, \(id)")
        }
    }

    func testD5AcrossTheYear() throws {
        try inEachPhoneZone { id in
            let c = cart(try order(pickup: "2026-12-29T17:00:00.000Z", returnAt: "2027-01-01T16:59:59.000Z")) // 30/12 → 01/01
            XCTAssertEqual(c.items[0].rentalDays, 3, id)
            let newReturn = try XCTUnwrap(RentedOrderEdit.newReturn(devicePick: devicePick(2027, 1, 3), current: c.returnPlanAt))
            XCTAssertEqual(iso(newReturn), "2027-01-03T16:59:59.000Z", id)
            XCTAssertEqual(CartV2Logic.rentalDays(pickup: try XCTUnwrap(c.pickupPlanAt), return: newReturn), 5, id)
        }
    }

    func testD6ALateOrderKeepsItsReturnUnlessANewDayIsPicked() throws {
        try inEachPhoneZone { id in
            // return 09/12, pickup 07/12, today 11/12: only a line price changes
            let c = cart(try order(pickup: "2026-12-06T17:00:00.000Z", returnAt: "2026-12-09T16:59:59.000Z"))
            c.updatePrice(at: 0, price: 90_000)
            XCTAssertEqual(iso(c.returnPlanAt), "2026-12-09T16:59:59.000Z", id)
            XCTAssertFalse(RentedOrderEdit.returnDayInvalid(c, now: today), "an old return day is not a new pick, \(id)")
            // confirming the calendar on the same day changes nothing
            XCTAssertNil(RentedOrderEdit.newReturn(devicePick: devicePick(2026, 12, 9), current: c.returnPlanAt), id)
            // a new day must be today or later
            c.returnPlanAt = endOf(10)
            XCTAssertTrue(RentedOrderEdit.returnDayInvalid(c, now: today), "10/12 is before today, \(id)")
            c.returnPlanAt = endOf(11)
            XCTAssertFalse(RentedOrderEdit.returnDayInvalid(c, now: today), id)
        }
    }

    func testD7AnEarlyHandOverAllowsOnlyTheBookedDayOnward() {
        inEachPhoneZone { id in
            let now = at("2026-12-12T05:00:00Z")            // 12/12
            let pickup = at("2026-12-14T17:00:00Z")         // planned 15/12 00:00 VN, handed over early
            XCTAssertEqual(RentedOrderEdit.floorKey(pickup: pickup, now: now), "2026-12-15", id)
            XCTAssertFalse(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 14), pickup: pickup, now: now), id)
            XCTAssertTrue(RentedOrderEdit.canPickReturn(devicePick(2026, 12, 15), pickup: pickup, now: now), id)
        }
    }

    func testD8TheSavedBodyKeepsThePickupInstantAndTheDeposit() throws {
        try inEachPhoneZone { id in
            // picked up 10/12 08:30 in Vietnam
            let c = cart(try order(pickup: "2026-12-10T01:30:00.000Z"))
            let newReturn = try XCTUnwrap(RentedOrderEdit.newReturn(devicePick: devicePick(2026, 12, 14), current: c.returnPlanAt))
            c.returnPlanAt = newReturn
            c.syncRentalDaysFromDates()
            let body = c.toUpdateOrderRequest()
            XCTAssertEqual(body.pickupPlanAt, "2026-12-10T01:30:00.000Z", "the loaded instant, \(id)")
            XCTAssertEqual(body.returnPlanAt, "2026-12-14T16:59:59.000Z", id)
            XCTAssertEqual(body.rentalDuration, 5, id)
            XCTAssertNil(body.status, "no status change")
            XCTAssertNil(body.pickedUpAt)
            XCTAssertEqual(body.depositAmount, 100_000, "the deposit as loaded")
            XCTAssertEqual(body.orderType, "RENT")
            XCTAssertEqual(body.totalAmount, 500_000)
            let json = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
            XCTAssertNil(json["loyaltyRedeem"], "points are never sent")
            XCTAssertNil(json["loyaltyPointsRedeemed"])
        }
    }

    func testD9TheSameDaysInEveryPhoneZone() throws {
        var results: [String] = []
        try inEachPhoneZone { id in
            let c = cart(try order())
            let pickup = try XCTUnwrap(c.pickupPlanAt)
            let allowed = (8...14).map { RentedOrderEdit.canPickReturn(devicePick(2026, 12, $0), pickup: pickup, now: today) }
            let newReturn = RentedOrderEdit.newReturn(devicePick: devicePick(2026, 12, 14), current: c.returnPlanAt)
            results.append("\(allowed) \(iso(newReturn) ?? "-") \(RentedOrderEdit.floorKey(pickup: pickup, now: today))")
        }
        XCTAssertEqual(Set(results).count, 1, "\(results)")
        XCTAssertEqual(results.first, "[false, false, false, true, true, true, true] 2026-12-14T16:59:59.000Z 2026-12-11")
    }

    // MARK: Q4 availability window

    func testStockIsCheckedFromTodayToTheReturnDay() {
        inEachPhoneZone { id in
            // pickup 10/12, return 14/12, today 11/12
            var window = RentedOrderEdit.availabilityWindow(pickup: at(vat), returnPlan: endOf(14), now: today)
            XCTAssertEqual(iso(window.start), "2026-12-10T17:00:00.000Z", "start of 11/12, \(id)")
            XCTAssertEqual(iso(window.end), "2026-12-14T16:59:59.000Z", id)
            // a pickup in the future starts there
            window = RentedOrderEdit.availabilityWindow(pickup: at("2026-12-14T17:00:00Z"), returnPlan: endOf(16), now: today)
            XCTAssertEqual(iso(window.start), "2026-12-14T17:00:00.000Z", id)
            // a late order (return 09/12) still asks about today
            window = RentedOrderEdit.availabilityWindow(pickup: at(vat), returnPlan: endOf(9), now: today)
            XCTAssertEqual(iso(window.start), "2026-12-10T17:00:00.000Z", id)
            XCTAssertEqual(iso(window.end), "2026-12-11T16:59:59.000Z", "end of today, \(id)")
        }
    }

    // MARK: Strings

    private func bundle(_ language: String) throws -> Bundle {
        let path = try XCTUnwrap(Bundle.main.path(forResource: language, ofType: "lproj"), language)
        return try XCTUnwrap(Bundle(path: path))
    }

    func testNewTextsExistInAllTwelveLanguages() throws {
        let keys = ["products.cart.edit.collectAtReturn", "products.cart.edit.refundAtReturn", "products.cart.edit.atReturnNothing",
                    "order.return.editLink"]
        for language in ["vi-VN", "en", "ja", "ko", "zh-Hans", "zh-Hant", "fr", "de", "ru", "th", "id", "es"] {
            let bundle = try bundle(language)
            for key in keys {
                let text = bundle.localizedString(forKey: key, value: "MISSING", table: nil)
                XCTAssertNotEqual(text, "MISSING", "\(language) \(key)")
                XCTAssertFalse(text.isEmpty, "\(language) \(key)")
            }
        }
        let vi = try bundle("vi-VN")
        XCTAssertEqual(vi.localizedString(forKey: "products.cart.edit.collectAtReturn", value: nil, table: nil), "Thu thêm khi nhận trả")
        XCTAssertEqual(vi.localizedString(forKey: "products.cart.edit.refundAtReturn", value: nil, table: nil), "Trả khách khi nhận trả")
        XCTAssertEqual(vi.localizedString(forKey: "products.cart.edit.atReturnNothing", value: nil, table: nil), "Khi nhận trả")
        XCTAssertEqual(vi.localizedString(forKey: "order.return.editLink", value: nil, table: nil),
                       "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›")
    }
}
