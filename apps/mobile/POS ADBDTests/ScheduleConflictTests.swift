import XCTest
@testable import POS_ADBD

/// #518 "Cho tạo đơn khi trùng lịch": the setting, the cart lines booked out per Vietnam civil day, the CTA state,
/// the tag texts and the 409 ORDER_SCHEDULE_CONFLICT code
final class ScheduleConflictTests: XCTestCase {

    private let vn = TimeZone(identifier: "Asia/Ho_Chi_Minh")!
    private let utc = TimeZone(identifier: "UTC")!

    private func at(_ iso: String) -> Date { ISOInstant.parse(iso)! }

    private func booking(_ number: String?, _ quantity: Int, _ pickup: String, _ back: String) -> ScheduleBooking {
        ScheduleBooking(orderNumber: number, quantity: quantity, pickup: at(pickup), returnDate: at(back))
    }

    /// Window 02/10 10:00 → 06/10 10:00 (Vietnam)
    private let windowPickup = "2026-10-02T03:00:00Z"
    private let windowReturn = "2026-10-06T03:00:00Z"

    private func conflict(requested: Int, stock: Int?, available: Int? = nil,
                          bookings: [ScheduleBooking], heldByOthers: Bool? = nil) -> CartScheduleConflict? {
        ScheduleConflictLogic.conflict(productId: 7, productName: "Vest đen slim fit", requested: requested, stock: stock,
                                       available: available, bookings: bookings, pickup: at(windowPickup),
                                       returnDate: at(windowReturn), heldByOthers: heldByOthers, timeZone: vn)
    }

    // MARK: Days

    func testDayKeysSplitAtVietnamMidnightNotUtc() {
        // 16:59:59Z is 23:59:59 on 02/10 in Vietnam; 17:00:00Z is already 03/10
        XCTAssertEqual(ScheduleConflictLogic.dayKeys(from: at("2026-10-02T16:59:59Z"), to: at("2026-10-02T17:00:00Z"), timeZone: vn),
                       ["2026-10-02", "2026-10-03"])
        // The same two instants are one UTC day
        XCTAssertEqual(ScheduleConflictLogic.dayKeys(from: at("2026-10-02T16:59:59Z"), to: at("2026-10-02T17:00:00Z"), timeZone: utc),
                       ["2026-10-02"])
    }

    func testSameDayRentalStillOccupiesThatDay() {
        XCTAssertEqual(ScheduleConflictLogic.dayKeys(from: at("2026-10-03T02:00:00Z"), to: at("2026-10-03T10:00:00Z"), timeZone: vn),
                       ["2026-10-03"])
    }

    func testDayKeysWithEndBeforeStartIsOneDay() {
        XCTAssertEqual(ScheduleConflictLogic.dayKeys(from: at("2026-10-05T02:00:00Z"), to: at("2026-10-03T02:00:00Z"), timeZone: vn),
                       ["2026-10-05"])
    }

    func testDayKeysCrossMonth() {
        XCTAssertEqual(ScheduleConflictLogic.dayKeys(from: at("2026-09-30T02:00:00Z"), to: at("2026-10-02T02:00:00Z"), timeZone: vn),
                       ["2026-09-30", "2026-10-01", "2026-10-02"])
    }

    // MARK: Conflict per day

    func testBookedOutDaysAndOrderNumber() {
        let result = conflict(requested: 1, stock: 2, bookings: [
            booking("ORD-1-482113", 2, "2026-10-03T02:00:00Z", "2026-10-05T10:00:00Z"),
        ])
        XCTAssertEqual(result, CartScheduleConflict(productId: 7, productName: "Vest đen slim fit", shortBy: 1,
                                                    dayKeys: ["2026-10-03", "2026-10-04", "2026-10-05"],
                                                    orderNumbers: ["482113"]))
    }

    func testPeakDayDecidesNotTheSumOfAllBookings() {
        // Stock 3: one unit out 03–04/10, two units out 04–05/10 → only 04/10 holds all three
        let result = conflict(requested: 1, stock: 3, bookings: [
            booking("ORD-1-0001", 1, "2026-10-03T02:00:00Z", "2026-10-04T02:00:00Z"),
            booking("ORD-1-0002", 2, "2026-10-04T02:00:00Z", "2026-10-05T02:00:00Z"),
        ])
        XCTAssertEqual(result?.dayKeys, ["2026-10-04"])
        XCTAssertEqual(result?.shortBy, 1)
        XCTAssertEqual(result?.orderNumbers, ["0001", "0002"])
    }

    func testShortByIsTheWorstDay() {
        let result = conflict(requested: 3, stock: 3, bookings: [
            booking("ORD-1-0001", 1, "2026-10-03T02:00:00Z", "2026-10-03T05:00:00Z"),
            booking("ORD-1-0002", 2, "2026-10-04T02:00:00Z", "2026-10-04T05:00:00Z"),
        ])
        XCTAssertEqual(result?.dayKeys, ["2026-10-03", "2026-10-04"])
        XCTAssertEqual(result?.shortBy, 2)
    }

    func testBookingOutsideTheShortDaysIsNotListed() {
        // 0009 is out on 02/10 only, which still has a free unit; 0010 fills 05/10
        let result = conflict(requested: 1, stock: 1, bookings: [
            booking("ORD-1-0009", 0, "2026-10-02T02:00:00Z", "2026-10-02T05:00:00Z"),
            booking("ORD-1-0010", 1, "2026-10-05T02:00:00Z", "2026-10-05T05:00:00Z"),
        ])
        XCTAssertEqual(result?.dayKeys, ["2026-10-05"])
        XCTAssertEqual(result?.orderNumbers, ["0010"])
    }

    func testReturnBeforeVietnamMidnightDoesNotTouchTheNextDay() {
        let pickup = at("2026-10-02T17:00:00Z") // 00:00 on 03/10 in Vietnam
        let back = at("2026-10-03T10:00:00Z")
        let early = ScheduleConflictLogic.conflict(productId: 1, productName: "A", requested: 1, stock: 1, available: nil,
                                                   bookings: [booking("ORD-1-1", 1, "2026-10-02T02:00:00Z", "2026-10-02T16:59:59Z")],
                                                   pickup: pickup, returnDate: back, timeZone: vn)
        XCTAssertNil(early)
        let late = ScheduleConflictLogic.conflict(productId: 1, productName: "A", requested: 1, stock: 1, available: nil,
                                                  bookings: [booking("ORD-1-1", 1, "2026-10-02T02:00:00Z", "2026-10-02T17:00:00Z")],
                                                  pickup: pickup, returnDate: back, timeZone: vn)
        XCTAssertEqual(late?.dayKeys, ["2026-10-03"])
    }

    func testEnoughStockOrNothingRequestedIsNoConflict() {
        let held = [booking("ORD-1-482113", 2, "2026-10-03T02:00:00Z", "2026-10-05T10:00:00Z")]
        XCTAssertNil(conflict(requested: 1, stock: 3, bookings: held))
        XCTAssertNil(conflict(requested: 0, stock: 0, bookings: held))
    }

    func testWithoutStockTheAvailableFigureDecidesForTheWholeWindow() {
        let result = conflict(requested: 2, stock: nil, available: 0, bookings: [], heldByOthers: true)
        XCTAssertEqual(result?.dayKeys, ["2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05", "2026-10-06"])
        XCTAssertEqual(result?.shortBy, 2)
        XCTAssertEqual(result?.orderNumbers, [])
        XCTAssertNil(conflict(requested: 2, stock: nil, available: 2, bookings: []))
        XCTAssertNil(conflict(requested: 2, stock: nil, available: nil, bookings: []))
    }

    func testDaysNoOtherOrderHoldsAreNeverAConflict() {
        // Shops that keep stock at 0: no booking, no conflict (API: booked > 0 && booked + requested > stock)
        XCTAssertNil(conflict(requested: 1, stock: 0, bookings: []))
        XCTAssertNil(conflict(requested: 2, stock: nil, available: 0, bookings: []))
        // A booking on 03/10 only: just that day is short, the free days around it are not
        let result = conflict(requested: 1, stock: 0, bookings: [
            booking("ORD-1-482113", 1, "2026-10-03T02:00:00Z", "2026-10-03T10:00:00Z")
        ])
        XCTAssertEqual(result?.dayKeys, ["2026-10-03"])
        XCTAssertEqual(result?.orderNumbers, ["482113"])
    }

    func testBatchResultWithoutOtherOrdersIsNoConflict() throws {
        let result = try batch("""
        {"productId": 7, "requestedQuantity": 1, "isAvailable": false, "stockAvailable": false, "hasNoConflicts": true,
         "totalStock": 0, "totalAvailableStock": 0,
         "availabilityByOutlet": [{"outletId": 1, "stock": 0, "effectivelyAvailable": 0, "canFulfillRequest": false, "conflicts": []}]}
        """)
        XCTAssertNil(ScheduleConflictLogic.conflict(from: result, productName: "Vest", pickup: at(windowPickup),
                                                    returnDate: at(windowReturn), timeZone: vn))
    }

    func testDuplicateAndBlankOrderNumbersAreDropped() {
        let result = conflict(requested: 1, stock: 2, bookings: [
            booking("ORD-1-482113", 1, "2026-10-03T02:00:00Z", "2026-10-04T02:00:00Z"),
            booking("ORD-1-482113", 1, "2026-10-03T02:00:00Z", "2026-10-04T02:00:00Z"),
            booking(" ", 1, "2026-10-03T02:00:00Z", "2026-10-04T02:00:00Z"),
            booking(nil, 1, "2026-10-03T02:00:00Z", "2026-10-04T02:00:00Z"),
        ])
        XCTAssertEqual(result?.orderNumbers, ["482113"])
    }

    // MARK: From the batch availability call

    private func batch(_ json: String) throws -> BatchProductAvailabilityResult {
        try JSONDecoder().decode(BatchProductAvailabilityResult.self, from: Data(json.utf8))
    }

    func testConflictFromBatchResultUsesOutletStockAndConflicts() throws {
        let result = try batch("""
        {"productId": 7, "productName": "Vest đen slim fit", "totalStock": 1, "totalAvailableStock": 0,
         "requestedQuantity": 1, "isAvailable": false, "stockAvailable": true, "hasNoConflicts": false,
         "availabilityByOutlet": [{"outletId": 1, "outletName": "Chi nhánh chính", "stock": 1, "available": 1,
           "effectivelyAvailable": 0, "canFulfillRequest": false,
           "conflicts": [{"orderNumber": "ORD-1-482113", "pickupDate": "2026-10-03T02:00:00.000Z",
                          "returnDate": "2026-10-05T10:00:00Z", "quantity": 1, "conflictDuration": 26.57}]}]}
        """)
        let conflict = ScheduleConflictLogic.conflict(from: result, productName: nil, pickup: at(windowPickup),
                                                      returnDate: at(windowReturn), timeZone: vn)
        XCTAssertEqual(conflict, CartScheduleConflict(productId: 7, productName: "Vest đen slim fit", shortBy: 1,
                                                      dayKeys: ["2026-10-03", "2026-10-04", "2026-10-05"],
                                                      orderNumbers: ["482113"]))
        XCTAssertEqual(ScheduleConflictLogic.conflict(from: result, productName: "Vest (cart)", pickup: at(windowPickup),
                                                      returnDate: at(windowReturn), timeZone: vn)?.productName, "Vest (cart)")
    }

    func testAvailableBatchResultIsNoConflict() throws {
        let result = try batch("""
        {"productId": 7, "requestedQuantity": 1, "isAvailable": true, "stockAvailable": true, "hasNoConflicts": true,
         "availabilityByOutlet": [{"outletId": 1, "stock": 2, "effectivelyAvailable": 1, "canFulfillRequest": true, "conflicts": []}]}
        """)
        XCTAssertNil(ScheduleConflictLogic.conflict(from: result, productName: "Vest", pickup: at(windowPickup),
                                                    returnDate: at(windowReturn), timeZone: vn))
    }

    func testBatchConflictWithUnreadableDatesFallsBackToAvailable() throws {
        let result = try batch("""
        {"productId": 7, "requestedQuantity": 2, "isAvailable": false, "stockAvailable": false, "hasNoConflicts": false,
         "totalAvailableStock": 1,
         "availabilityByOutlet": [{"outletId": 1, "canFulfillRequest": false,
           "conflicts": [{"orderNumber": "ORD-1-9", "pickupDate": "not a date", "returnDate": null, "quantity": 1}]}]}
        """)
        let conflict = ScheduleConflictLogic.conflict(from: result, productName: "Vest", pickup: at(windowPickup),
                                                      returnDate: at(windowReturn), timeZone: vn)
        XCTAssertEqual(conflict?.shortBy, 1)
        XCTAssertEqual(conflict?.dayKeys.count, 5)
        XCTAssertEqual(conflict?.orderNumbers, [])
    }

    // MARK: Texts

    func testDayRangeTexts() {
        XCTAssertEqual(ScheduleConflictLogic.dayRange(["2026-10-03", "2026-10-04", "2026-10-05"]), "03/10/26–05/10/26")
        XCTAssertEqual(ScheduleConflictLogic.dayRange(["2026-10-03"]), "03/10/26")
        XCTAssertEqual(ScheduleConflictLogic.dayRange(["2026-09-30", "2026-10-01", "2026-10-02"]), "30/09/26–02/10/26")
        XCTAssertEqual(ScheduleConflictLogic.dayRange([]), "")
    }

    func testTagAndWarningTexts() {
        let withOrder = CartScheduleConflict(productId: 1, productName: "Vest", shortBy: 1,
                                             dayKeys: ["2026-10-03", "2026-10-05"], orderNumbers: ["482113"])
        // #684: the tag shows only the days; the orders are one tap away (Lịch trống on the first day)
        XCTAssertEqual(ScheduleConflictLogic.tagText(withOrder), String(format: "cart.overlap.tagRange".localized(), "03/10/26", "05/10/26"))
        XCTAssertEqual(ScheduleConflictLogic.focusDay(withOrder), "2026-10-03")
        XCTAssertEqual(ScheduleConflictLogic.warningLine(withOrder),
                       String(format: "cart.overlap.line".localized(), "Vest", 1, "03/10/26–05/10/26", "#482113"))

        let noOrder = CartScheduleConflict(productId: 1, productName: "Vest", shortBy: 2,
                                           dayKeys: ["2026-10-03"], orderNumbers: [])
        XCTAssertEqual(ScheduleConflictLogic.tagText(noOrder), String(format: "cart.overlap.tagOneDay".localized(), "03/10/26"))
        XCTAssertEqual(ScheduleConflictLogic.warningLine(noOrder),
                       String(format: "cart.overlap.line.noOrders".localized(), "Vest", 2, "03/10/26"))
        XCTAssertEqual(ScheduleConflictLogic.orderList(["482113", "0057"]), "#482113, #0057")
    }

    // MARK: CTA and setting

    func testCtaState() {
        let one = [CartScheduleConflict(productId: 1, productName: "A", shortBy: 1, dayKeys: ["2026-10-03"], orderNumbers: [])]
        XCTAssertEqual(ScheduleConflictLogic.ctaState(isRent: true, conflicts: [], allowOverlap: false), .normal)
        XCTAssertEqual(ScheduleConflictLogic.ctaState(isRent: false, conflicts: one, allowOverlap: false), .normal)
        XCTAssertEqual(ScheduleConflictLogic.ctaState(isRent: true, conflicts: one, allowOverlap: true), .warnBeforeCreate)
        XCTAssertEqual(ScheduleConflictLogic.ctaState(isRent: true, conflicts: one, allowOverlap: false), .blocked)
    }

    private func merchant(_ extra: String) throws -> Merchant {
        try JSONDecoder().decode(Merchant.self, from: Data("{\"id\": 1, \"name\": \"Shop\"\(extra)}".utf8))
    }

    func testSettingMissingMeansAllowedLikeBefore() throws {
        XCTAssertTrue(ScheduleConflictLogic.allowsOverlap(nil))
        let old = try merchant("")
        XCTAssertNil(old.allowOverlappingOrders)
        XCTAssertTrue(ScheduleConflictLogic.allowsOverlap(old))
        XCTAssertTrue(ScheduleConflictLogic.allowsOverlap(try merchant(", \"allowOverlappingOrders\": null")))
    }

    func testSettingDecodedFromMerchant() throws {
        XCTAssertFalse(ScheduleConflictLogic.allowsOverlap(try merchant(", \"allowOverlappingOrders\": false")))
        XCTAssertTrue(ScheduleConflictLogic.allowsOverlap(try merchant(", \"allowOverlappingOrders\": true")))
    }

    func testMerchantRoundTripKeepsSetting() throws {
        let decoded = try merchant(", \"allowOverlappingOrders\": false")
        let again = try JSONDecoder().decode(Merchant.self, from: try JSONEncoder().encode(decoded))
        XCTAssertEqual(again.allowOverlappingOrders, false)
    }

    func testOnlyTheMerchantEditsTheSetting() {
        XCTAssertTrue(ScheduleConflictLogic.canEditSetting(role: .merchant))
        for role in [Role.admin, .outletAdmin, .outletStaff] {
            XCTAssertFalse(ScheduleConflictLogic.canEditSetting(role: role))
        }
        XCTAssertFalse(ScheduleConflictLogic.canEditSetting(role: nil))
    }

    // MARK: 409 code

    func testScheduleConflictErrorCode() throws {
        XCTAssertEqual(APIErrorCode(from: "ORDER_SCHEDULE_CONFLICT"), .orderScheduleConflict)
        XCTAssertEqual(APIErrorCode(from: "order_schedule_conflict"), .orderScheduleConflict)
        XCTAssertEqual(APIErrorCode.orderScheduleConflict.httpStatusCode, 409)

        let body = """
        {"success": false, "code": "ORDER_SCHEDULE_CONFLICT", "message": "Items are booked out",
         "data": {"conflicts": [{"productId": 7, "orderNumber": "ORD-1-482113"}]}}
        """
        let response = try JSONDecoder().decode(APIErrorResponse.self, from: Data(body.utf8))
        XCTAssertEqual(response.errorCode, .orderScheduleConflict)
        XCTAssertEqual(response.localizedMessage, APIErrorCode.orderScheduleConflict.defaultMessage)
        XCTAssertEqual(response.toNSError(httpStatusCode: 409).code, 409)
    }

    // MARK: #1856 a sale only takes units booked rentals do not need

    func testSaleAvailableDecodesAndIsNilOnAnOlderAPI() throws {
        let base = """
        "productId": 7, "requestedQuantity": 1, "isAvailable": true, "stockAvailable": true, "hasNoConflicts": true
        """
        XCTAssertEqual(try batch("{\(base), \"saleAvailable\": 1}").saleAvailable, 1)
        XCTAssertNil(try batch("{\(base), \"saleAvailable\": null}").saleAvailable)
        XCTAssertNil(try batch("{\(base)}").saleAvailable)
    }

    func testSalePillUsesWhatRentalsLeaveElseTodaysStock() {
        XCTAssertEqual(SaleReservationLogic.available(saleAvailable: 1, todayAvailable: 3), 1)
        XCTAssertEqual(SaleReservationLogic.available(saleAvailable: 0, todayAvailable: 3), 0)
        XCTAssertEqual(SaleReservationLogic.available(saleAvailable: nil, todayAvailable: 3), 3)
    }

    func testSaleLinesAboveWhatIsLeftAreBlocked() {
        // Spec cases (stock 3): d = 1 left, c = 0 left, a = no rental (no limit)
        let limits = [7: 1, 8: 0]
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 1)], limits: limits, isRent: false), [])
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 2)], limits: limits, isRent: false), [7])
        // Two lines of one product are summed (#951)
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 1), (7, 1)], limits: limits, isRent: false), [7])
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(8, 1), (9, 50)], limits: limits, isRent: false), [8])
        // A rental never uses the sale numbers
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 2)], limits: limits, isRent: true), [])
    }

    func testEditingASaleChecksOnlyARaisedProductOfACompletedSale() {
        // The saved sale has 2 of product 7; rentals leave 1 for it (its own 2 counted as free)
        let limits = [7: 1]
        let saved = [7: 2]
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 2)], limits: limits, isRent: false,
                                                              saved: saved, savedStatus: .completed), [])
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 3)], limits: limits, isRent: false,
                                                              saved: saved, savedStatus: .completed), [7])
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 3)], limits: limits, isRent: false,
                                                              saved: saved, savedStatus: .reserved), [])
        // A product the saved sale did not have is checked from 0
        XCTAssertEqual(SaleReservationLogic.blockedProductIds(items: [(7, 2), (8, 1)], limits: [8: 0], isRent: false,
                                                              saved: saved, savedStatus: .completed), [8])
    }

    func testSaleCtaIsLockedWhateverTheOverlapSetting() {
        XCTAssertEqual(SaleReservationLogic.ctaState(isRent: false, blocked: [7]), .blocked)
        XCTAssertEqual(SaleReservationLogic.ctaState(isRent: false, blocked: []), .normal)
        XCTAssertEqual(SaleReservationLogic.ctaState(isRent: true, blocked: [7]), .normal)
    }

    func testRefusedSaleShowsTheSaleSentenceAndARentalKeepsItsOwn() {
        XCTAssertTrue(SaleReservationLogic.showsSaleNotice(isRent: false, apiCode: "ORDER_SCHEDULE_CONFLICT"))
        XCTAssertFalse(SaleReservationLogic.showsSaleNotice(isRent: true, apiCode: "ORDER_SCHEDULE_CONFLICT"))
        XCTAssertFalse(SaleReservationLogic.showsSaleNotice(isRent: false, apiCode: "BLOCK_PRICE_MISMATCH"))
        XCTAssertFalse(SaleReservationLogic.showsSaleNotice(isRent: false, apiCode: nil))
    }

    func testSaleReservedTextsExist() {
        for key in ["cart.saleReserved.tag", "cart.saleReserved.notice"] { XCTAssertNotEqual(key.localized(), key, key) }
    }
}

/// #1698 "Cho chọn ngày quá khứ": the shop setting read from GET /api/settings/orders, who may change it, and the
/// request it sends. Not read yet, or a failed read, means the #1685 rule.
final class PastDatesSettingTests: XCTestCase {

    override func setUp() {
        super.setUp()
        PastDatesSetting.reset()
    }

    override func tearDown() {
        PastDatesSetting.reset()
        super.tearDown()
    }

    private func decode(_ json: String) throws -> OrderSettings? {
        try JSONDecoder.shared.decode(V2Envelope<OrderSettings>.self, from: Data(json.utf8)).data
    }

    func testOffUntilTheShopSettingIsRead() {
        XCTAssertFalse(PastDatesSetting.isAllowed)
        XCTAssertNil(PastDatesSetting.cached)
    }

    func testTheValueReadIsTheValueInForce() {
        PastDatesSetting.apply(OrderSettings(allowPastDates: true))
        XCTAssertTrue(PastDatesSetting.isAllowed)
        PastDatesSetting.apply(OrderSettings(allowPastDates: false))
        XCTAssertFalse(PastDatesSetting.isAllowed)
    }

    func testAFailedReadChangesNothing() {
        PastDatesSetting.apply(nil)
        XCTAssertFalse(PastDatesSetting.isAllowed, "never read: the #1685 rule")
        PastDatesSetting.store(true)
        PastDatesSetting.apply(nil)
        XCTAssertTrue(PastDatesSetting.isAllowed, "a later failure keeps what the shop said")
    }

    func testASaveInFlightIsNotOverwrittenByARead() {
        PastDatesSetting.store(true)
        PastDatesSetting.saving = true
        PastDatesSetting.apply(OrderSettings(allowPastDates: false))
        XCTAssertTrue(PastDatesSetting.isAllowed)
    }

    func testSigningOutForgetsIt() {
        PastDatesSetting.store(true)
        PastDatesSetting.reset()
        XCTAssertFalse(PastDatesSetting.isAllowed)
    }

    func testTheAnswerOfTheApiIsDecoded() throws {
        XCTAssertEqual(try decode(#"{"success":true,"code":"ORDER_SETTINGS_SUCCESS","data":{"allowPastDates":true}}"#)?.allowPastDates, true)
        XCTAssertEqual(try decode(#"{"success":true,"data":{"allowPastDates":false}}"#)?.allowPastDates, false)
        XCTAssertEqual(try decode(#"{"success":true,"data":{}}"#)?.allowPastDates, false, "a missing key is off")
        XCTAssertEqual(try decode(#"{"success":true,"data":{"allowPastDates":"yes"}}"#)?.allowPastDates, false, "a wrong type is off")
    }

    func testOnlyTheOwnerChangesIt() {
        XCTAssertTrue(OrderSettingsLogic.canEdit(role: .merchant))
        for role: Role? in [.admin, .outletAdmin, .outletStaff, .outletInventory, nil] {
            XCTAssertFalse(OrderSettingsLogic.canEdit(role: role), "\(String(describing: role))")
        }
        XCTAssertTrue(OrderSettingsLogic.switchEnabled(role: .merchant, saving: false))
        XCTAssertFalse(OrderSettingsLogic.switchEnabled(role: .merchant, saving: true), "dimmed while it saves")
        XCTAssertFalse(OrderSettingsLogic.switchEnabled(role: .outletAdmin, saving: false), "dimmed for everyone else")
        XCTAssertFalse(OrderSettingsLogic.switchEnabled(role: .outletStaff, saving: false))
    }

    func testTheOwnerKeepsTheOverlapRuleOfBefore() {
        // the old switch is unchanged: same owner-only rule
        for role: Role? in [.merchant, .outletAdmin, .outletStaff, nil] {
            XCTAssertEqual(OrderSettingsLogic.canEdit(role: role), ScheduleConflictLogic.canEditSetting(role: role))
        }
    }

    func testTheRowIsForEveryRoleWithAShop() {
        for role: Role in [.merchant, .outletAdmin, .outletStaff, .outletInventory] {
            XCTAssertTrue(OrderSettingsLogic.showsRow(role: role), "\(role)")
        }
        XCTAssertFalse(OrderSettingsLogic.showsRow(role: .admin), "ADMIN has no shop")
        XCTAssertFalse(SettingsV2Logic.sections(role: .admin, permissions: [], hasPlan: false).flatMap(\.items).contains(.orders))
        XCTAssertTrue(SettingsV2Logic.sections(role: .outletStaff, permissions: [], hasPlan: false)[0].items.contains(.orders))
        XCTAssertFalse(OrderSettingsLogic.showsRow(role: nil))
    }

    func testTheSaveSendsOnlyThatKey() {
        let body = OrderSettingsLogic.body(allowPastDates: true)
        XCTAssertEqual(Array(body.keys), ["allowPastDates"])
        XCTAssertEqual(body["allowPastDates"] as? Bool, true)
        XCTAssertEqual(APIEndpoint.Path.orderSettings, "/api/settings/orders")
    }

    func testTheTextsAreInTheApp() {
        for key in ["settings.v2.pastDates.title", "settings.v2.pastDates.subtitle", "settings.v2.group.orders"] {
            XCTAssertNotEqual(key.localized(), key, key)
        }
    }
}

/// #1706 "Hiện đủ số điện thoại ở danh sách đơn": the same GET /api/settings/orders feeds it
final class RowPhoneSettingTests: XCTestCase {

    override func setUp() {
        super.setUp()
        PastDatesSetting.reset()
        RowPhoneSetting.reset()
    }

    override func tearDown() {
        PastDatesSetting.reset()
        RowPhoneSetting.reset()
        super.tearDown()
    }

    private func decode(_ json: String) throws -> OrderSettings? {
        try JSONDecoder.shared.decode(V2Envelope<OrderSettings>.self, from: Data(json.utf8)).data
    }

    func testTheAnswerOfTheApiIsDecoded() throws {
        XCTAssertEqual(try decode(#"{"success":true,"data":{"allowPastDates":false,"showFullPhone":true}}"#)?.showFullPhone, true)
        XCTAssertEqual(try decode(#"{"success":true,"data":{"allowPastDates":true}}"#)?.showFullPhone, false, "an API before #1706: masked")
        XCTAssertEqual(try decode(#"{"success":true,"data":{"showFullPhone":"yes"}}"#)?.showFullPhone, false, "a wrong type is off")
    }

    func testOneReadSetsBothSwitches() {
        XCTAssertFalse(RowPhoneSetting.showsFull, "masked until read")
        PastDatesSetting.apply(OrderSettings(allowPastDates: false, showFullPhone: true))
        XCTAssertTrue(RowPhoneSetting.showsFull)
        XCTAssertFalse(PastDatesSetting.isAllowed)
        PastDatesSetting.apply(nil)
        XCTAssertTrue(RowPhoneSetting.showsFull, "a failed read keeps what the shop said")
    }

    func testASaveInFlightIsNotOverwrittenByARead() {
        RowPhoneSetting.store(true)
        RowPhoneSetting.saving = true
        PastDatesSetting.apply(OrderSettings(allowPastDates: true, showFullPhone: false))
        XCTAssertTrue(RowPhoneSetting.showsFull)
        XCTAssertTrue(PastDatesSetting.isAllowed, "the other switch still takes the read")
    }

    func testTheSaveSendsOnlyThatKey() {
        let body = OrderSettingsLogic.body(showFullPhone: true)
        XCTAssertEqual(Array(body.keys), ["showFullPhone"])
        XCTAssertEqual(body["showFullPhone"] as? Bool, true)
    }

    func testTheTextsAreInTheApp() {
        for key in ["settings.v2.rowPhone.title", "settings.v2.rowPhone.subtitle"] {
            XCTAssertNotEqual(key.localized(), key, key)
        }
    }
}

/// #1710 Cài đặt › Trang công khai: "Hiện giá trên trang shop" and "Cách tính giá", read from the profile, saved one key at a time
final class PublicPriceSettingTests: XCTestCase {

    override func setUp() {
        super.setUp()
        PublicPriceSetting.reset()
    }

    override func tearDown() {
        PublicPriceSetting.reset()
        super.tearDown()
    }

    private func profile(_ merchant: String) throws -> PublicPriceSettings? {
        let json = #"{"success":true,"data":{"id":5,"email":"a@b.c","role":"MERCHANT","merchant":"# + merchant + "}}"
        return try JSONDecoder.shared.decode(V2Envelope<PublicPriceProfile>.self, from: Data(json.utf8)).data?.settings
    }

    func testTheProfileIsDecoded() throws {
        XCTAssertEqual(try profile(#"{"id":3,"showPublicPrice":false,"publicPriceMode":"BLOCK"}"#),
                       PublicPriceSettings(showPublicPrice: false, mode: .block))
        XCTAssertEqual(try profile(#"{"id":3,"showPublicPrice":true,"publicPriceMode":"FIXED"}"#),
                       PublicPriceSettings(showPublicPrice: true, mode: .perRental))
        XCTAssertEqual(try profile(#"{"id":3,"showPublicPrice":true,"publicPriceMode":"DAILY"}"#),
                       PublicPriceSettings(showPublicPrice: true, mode: .perDay))
        XCTAssertEqual(try profile(#"{"id":3,"showPublicPrice":true,"publicPriceMode":null}"#), PublicPriceSettings(showPublicPrice: true, mode: nil))
    }

    func testOnlyTheExactValuesAreAMode() throws {
        for value in ["daily", "Daily", "DAY", "PER_DAY", "fixed", "block", ""] {
            XCTAssertNil(try profile(#"{"id":3,"publicPriceMode":""# + value + #""}"#)?.mode, "\(value) = not chosen, as the API")
        }
    }

    func testTheThreeChoicesInTheirOrder() {
        XCTAssertEqual(PublicPriceMode.allCases, [.perRental, .perDay, .block], "Theo lần, Theo ngày, Theo block ngày")
        XCTAssertEqual(PublicPriceMode.allCases.map(\.rawValue), ["FIXED", "DAILY", "BLOCK"])
    }

    func testAnApiBeforeTheSettingShowsPricesWithNoModeChosen() throws {
        XCTAssertEqual(try profile(#"{"id":3}"#), PublicPriceSettings(showPublicPrice: true, mode: nil), "missing = on, not chosen")
        XCTAssertEqual(try profile(#"{"id":3,"showPublicPrice":"no","publicPriceMode":"WEEKLY"}"#), PublicPriceSettings(showPublicPrice: true, mode: nil),
                       "a wrong type is on (as the API's !== false), an unknown mode is not chosen")
        XCTAssertEqual(try profile(#"{"id":3,"publicPriceMode":7}"#)?.mode, nil)
        XCTAssertNil(try profile("null"), "no shop (ADMIN): nothing to show")
    }

    func testTheAnswerOfTheSaveIsDecoded() throws {
        let json = #"{"success":true,"code":"MERCHANT_INFO_UPDATED_SUCCESS","data":{"id":3,"showPublicPrice":true,"publicPriceMode":"BLOCK","allowOverlappingOrders":false}}"#
        let shop = try JSONDecoder.shared.decode(V2Envelope<PublicPriceShop>.self, from: Data(json.utf8)).data
        XCTAssertEqual(shop?.settings, PublicPriceSettings(showPublicPrice: true, mode: .block))
    }

    func testTheSaveSendsOnlyThatKey() {
        let price = PublicPriceSettingsLogic.body(showPublicPrice: false)
        XCTAssertEqual(Array(price.keys), ["showPublicPrice"])
        XCTAssertEqual(price["showPublicPrice"] as? Bool, false)
        let fixed = PublicPriceSettingsLogic.body(mode: .perRental)
        XCTAssertEqual(Array(fixed.keys), ["publicPriceMode"])
        XCTAssertEqual(fixed["publicPriceMode"] as? String, "FIXED")
        XCTAssertEqual(PublicPriceSettingsLogic.body(mode: .block)["publicPriceMode"] as? String, "BLOCK")
        let daily = PublicPriceSettingsLogic.body(mode: .perDay)
        XCTAssertEqual(Array(daily.keys), ["publicPriceMode"])
        XCTAssertEqual(daily["publicPriceMode"] as? String, "DAILY")
    }

    func testOnlyTheOwnerChangesThem() {
        XCTAssertTrue(PublicPriceSettingsLogic.canEdit(role: .merchant))
        for role: Role in [.outletAdmin, .outletStaff, .outletInventory, .admin] {
            XCTAssertFalse(PublicPriceSettingsLogic.canEdit(role: role), "\(role) sees them dimmed (the API answers 403)")
        }
        XCTAssertFalse(PublicPriceSettingsLogic.canEdit(role: nil))
        XCTAssertTrue(PublicPriceSettingsLogic.controlEnabled(role: .merchant, saving: false))
        XCTAssertFalse(PublicPriceSettingsLogic.controlEnabled(role: .merchant, saving: true), "one save at a time")
        XCTAssertFalse(PublicPriceSettingsLogic.controlEnabled(role: .outletAdmin, saving: false))
    }

    func testTheRowIsForEveryRoleWithAShop() {
        for role: Role in [.merchant, .outletAdmin, .outletStaff, .outletInventory] {
            XCTAssertTrue(PublicPriceSettingsLogic.showsRow(role: role), "\(role)")
            let store = SettingsV2Logic.sections(role: role, permissions: [], hasPlan: false)[0].items
            XCTAssertEqual(store.last, .publicPage, "under Đơn hàng: \(role)")
            XCTAssertEqual(store.firstIndex(of: .publicPage), store.firstIndex(of: .orders).map { $0 + 1 }, "\(role)")
        }
        XCTAssertFalse(PublicPriceSettingsLogic.showsRow(role: .admin))
        XCTAssertFalse(PublicPriceSettingsLogic.showsRow(role: nil))
        XCTAssertFalse(SettingsV2Logic.sections(role: .admin, permissions: [], hasPlan: false).flatMap(\.items).contains(.publicPage))
    }

    func testTheModeChoiceShowsOnlyWhilePricesAreShown() {
        XCTAssertTrue(PublicPriceSettingsLogic.showsModeChoice(PublicPriceSettings(showPublicPrice: true, mode: nil)))
        XCTAssertFalse(PublicPriceSettingsLogic.showsModeChoice(PublicPriceSettings(showPublicPrice: false, mode: .block)))
    }

    func testTheFooterSaysWhatNotChosenMeans() {
        XCTAssertEqual(PublicPriceSettingsLogic.footerKeys(mode: nil), ["settings.v2.publicPage.mode.footer", "settings.v2.publicPage.mode.unset"])
        XCTAssertEqual(PublicPriceSettingsLogic.footerKeys(mode: .perRental), ["settings.v2.publicPage.mode.footer"])
        XCTAssertEqual(PublicPriceSettingsLogic.footerKeys(mode: .block), ["settings.v2.publicPage.mode.footer"])
        XCTAssertEqual(PublicPriceSettingsLogic.footerKeys(mode: .perDay), ["settings.v2.publicPage.mode.footer"])
    }

    func testTheStoreKeepsWhatTheShopSaid() {
        XCTAssertNil(PublicPriceSetting.cached, "unknown until read: the product detail shows no line")
        PublicPriceSetting.apply(PublicPriceSettings(showPublicPrice: true, mode: .block))
        XCTAssertEqual(PublicPriceSetting.cached, PublicPriceSettings(showPublicPrice: true, mode: .block))
        PublicPriceSetting.apply(nil)
        XCTAssertEqual(PublicPriceSetting.cached?.mode, .block, "a failed read keeps what the shop said")
    }

    func testASaveInFlightIsNotOverwrittenByARead() {
        PublicPriceSetting.store(PublicPriceSettings(showPublicPrice: true, mode: .perRental))
        PublicPriceSetting.saving = true
        PublicPriceSetting.apply(PublicPriceSettings(showPublicPrice: false, mode: nil))
        XCTAssertEqual(PublicPriceSetting.cached, PublicPriceSettings(showPublicPrice: true, mode: .perRental))
    }

    func testSigningOutForgetsThem() {
        PublicPriceSetting.store(PublicPriceSettings(showPublicPrice: false, mode: .block))
        PublicPriceSetting.saving = true
        PublicPriceSetting.reset()
        XCTAssertNil(PublicPriceSetting.cached, "the next shop reads its own")
        XCTAssertFalse(PublicPriceSetting.saving)
    }

    func testTheTextsAreInTheApp() {
        let keys = ["settings.v2.publicPage", "settings.v2.publicPage.showPrice.title", "settings.v2.publicPage.showPrice.subtitle",
                    "settings.v2.publicPage.mode.header", "settings.v2.publicPage.mode.fixed", "settings.v2.publicPage.mode.fixed.subtitle",
                    "settings.v2.publicPage.mode.block", "settings.v2.publicPage.mode.block.subtitle", "settings.v2.publicPage.mode.footer",
                    "settings.v2.publicPage.mode.unset", "settings.v2.publicPage.failed", "settings.v2.publicPage.mode.daily.subtitle",
                    "products.price.perDay"]
        for key in keys { XCTAssertNotEqual(key.localized(), key, key) }
    }
}
