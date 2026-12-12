import XCTest
@testable import POS_ADBD

/// #596 (timezone batch F, part of #578): every business day is a shop-zone (Vietnam) day whatever zone the phone is
/// set to, and a phone set to Vietnam sends the same bytes as the build before the fix.
///
/// Each case runs with `NSTimeZone.default` set to Tokyo, Los Angeles, UTC and Vietnam (restored after), at the
/// Vietnam midnight boundary 16:59:59Z / 17:00:00Z.
final class ShopTimeZoneTests: XCTestCase {
    private static let zones = ["Asia/Tokyo", "America/Los_Angeles", "UTC", "Asia/Ho_Chi_Minh"]
    private let vi = Locale(identifier: "vi")
    private var savedZone: TimeZone!

    private var savedTZ: String?

    override func setUp() {
        super.setUp()
        savedZone = NSTimeZone.default
        savedTZ = ProcessInfo.processInfo.environment["TZ"]
    }

    override func tearDown() {
        restoreZone()
        super.tearDown()
    }

    /// Sets the phone zone: on iOS 17+ `NSTimeZone.default` alone does not move `TimeZone.current`, so the process
    /// `TZ` is set too and the cached system zone reset (what a phone does when the user changes zone).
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

    private func inEachZone(_ zones: [String] = ShopTimeZoneTests.zones, _ body: (String) throws -> Void) rethrows {
        for id in zones {
            setPhoneZone(TimeZone(identifier: id)!)
            // TZ=UTC reads back as "GMT"
            XCTAssertEqual(TimeZone.current.identifier, id == "UTC" ? "GMT" : id, "the phone zone must reach TimeZone.current")
            try body(id)
        }
        restoreZone()
    }

    private func at(_ text: String) -> Date {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        return ISO8601DateFormatter().date(from: text)!
    }

    private func iso(_ date: Date?) -> String? { date?.dateServerISOString() }

    /// A day tapped in FSCalendar: midnight of that day in the phone's zone
    private func devicePick(_ year: Int, _ month: Int, _ day: Int) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        return calendar.date(from: DateComponents(year: year, month: month, day: day))!
    }

    // MARK: - The one accessor

    func testShopTimeZoneIsVietnamWhateverThePhoneZone() {
        inEachZone { zone in
            XCTAssertEqual(Date.shopTimeZone.identifier, "Asia/Ho_Chi_Minh", zone)
            XCTAssertEqual(Date.shopCalendar.timeZone.identifier, "Asia/Ho_Chi_Minh", zone)
        }
    }

    func testShopDayBoundsAtTheVietnamMidnight() {
        inEachZone { zone in
            // 16:59:59Z is the last second of VN 09/10; 17:00:00Z is the first second of VN 10/10
            XCTAssertEqual(iso(at("2026-10-09T16:59:59Z").startOfShopDay()), "2026-10-08T17:00:00.000Z", zone)
            XCTAssertEqual(iso(at("2026-10-09T16:59:59Z").endOfShopDay()), "2026-10-09T16:59:59.000Z", zone)
            XCTAssertEqual(iso(at("2026-10-09T17:00:00Z").startOfShopDay()), "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(iso(at("2026-10-09T17:00:00Z").endOfShopDay()), "2026-10-10T16:59:59.000Z", zone)
            // Month and year ends
            XCTAssertEqual(iso(at("2026-10-31T17:00:00Z").startOfShopDay()), "2026-10-31T17:00:00.000Z", zone)
            XCTAssertEqual(iso(at("2026-12-31T16:59:59Z").endOfShopDay()), "2026-12-31T16:59:59.000Z", zone)
            XCTAssertEqual(iso(at("2026-12-31T17:00:00Z").startOfShopDay()), "2026-12-31T17:00:00.000Z", zone)
        }
    }

    func testDevicePickBridgesToTheSameShopDayAndBack() {
        inEachZone { zone in
            let picked = devicePick(2026, 10, 10)
            let shopDay = picked.shopDayFromDevicePick()
            XCTAssertEqual(iso(shopDay), "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(DayFormatter.key(shopDay), "2026-10-10", zone)
            // Back to the device calendar: a stored shop instant highlights the same day in FSCalendar
            let back = at("2026-10-10T16:59:59Z").devicePickFromShopDay()
            XCTAssertEqual(back, picked, zone)
            XCTAssertEqual(at("2026-10-09T17:00:00Z").devicePickFromShopDay(), picked, zone)
        }
    }

    // MARK: - IOS-8 DayFormatter

    func testDayFormatterDefaultsToTheShopDay() {
        inEachZone { zone in
            XCTAssertEqual(DayFormatter.key(at("2026-10-09T16:59:59Z")), "2026-10-09", zone)
            XCTAssertEqual(DayFormatter.key(at("2026-10-09T17:00:00Z")), "2026-10-10", zone)
            XCTAssertEqual(DayFormatter.short(at("2026-10-09T17:00:00Z"), locale: vi), "10/10/26", zone)
            XCTAssertEqual(DayFormatter.short(at("2026-10-09T16:59:59Z"), locale: vi), "09/10/26", zone)
            XCTAssertEqual(DayFormatter.key(at("2026-12-31T17:00:00Z")), "2027-01-01", zone)
        }
    }

    // MARK: - IOS-1 cart

    func testCartPickedDaysBecomeShopDayBounds() {
        inEachZone { zone in
            // Pick 10/10 → 12/10 in a device-zone calendar
            let bounds = CartV2Logic.rentalBounds(pickedStart: devicePick(2026, 10, 10), pickedEnd: devicePick(2026, 10, 12))
            XCTAssertEqual(iso(bounds.pickup), "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(iso(bounds.return), "2026-10-12T16:59:59.000Z", zone)
            // Same-day rental still occupies that day
            let same = CartV2Logic.rentalBounds(pickedStart: devicePick(2026, 10, 10), pickedEnd: devicePick(2026, 10, 10))
            XCTAssertEqual(iso(same.pickup), "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(iso(same.return), "2026-10-10T16:59:59.000Z", zone)
            // Reversed taps keep pickup ≤ return (the old `max(start, end)`)
            let reversed = CartV2Logic.rentalBounds(pickedStart: devicePick(2026, 10, 12), pickedEnd: devicePick(2026, 10, 10))
            XCTAssertEqual(iso(reversed.return), "2026-10-12T16:59:59.000Z", zone)
            // Year end
            let newYear = CartV2Logic.rentalBounds(pickedStart: devicePick(2026, 12, 31), pickedEnd: devicePick(2027, 1, 1))
            XCTAssertEqual(iso(newYear.pickup), "2026-12-30T17:00:00.000Z", zone)
            XCTAssertEqual(iso(newYear.return), "2027-01-01T16:59:59.000Z", zone)
        }
    }

    func testCartRequestCarriesShopInstantsAndShopRentalDays() {
        inEachZone { zone in
            let cart = Cart()
            cart.orderType = .rent
            var customer = Customer()
            customer.customer_id = 7 // without a customer the request leaves the dates out
            cart.customer = customer
            cart.pickupPlanAt = at("2026-10-09T17:00:00Z")   // VN 10/10 00:00
            cart.returnPlanAt = at("2026-10-10T16:59:59Z")   // VN 10/10 23:59:59
            let create = cart.toCreateOrderRequest()
            XCTAssertEqual(create.pickupPlanAt, "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(create.returnPlanAt, "2026-10-10T16:59:59.000Z", zone)
            XCTAssertEqual(create.rentalDuration, 1, zone)
            XCTAssertEqual(cart.toUpdateOrderRequest().rentalDuration, 1, zone)
            cart.returnPlanAt = at("2026-10-12T16:59:59Z")
            XCTAssertEqual(cart.toCreateOrderRequest().rentalDuration, 3, zone)
        }
    }

    // MARK: - IOS-7 rental-day counts

    func testRentalDayCountsUseShopDays() {
        inEachZone { zone in
            let pickup = at("2026-10-09T17:00:00Z")
            let sameDay = at("2026-10-10T16:59:59Z")
            XCTAssertEqual(CartV2Logic.rentalDays(pickup: pickup, return: sameDay), 1, zone)
            XCTAssertEqual(OrderDetailLogic.rentalDays(pickup: pickup, return: sameDay), 1, zone)
            XCTAssertEqual(CartV2Logic.rentalDays(pickup: pickup, return: at("2026-10-12T16:59:59Z")), 3, zone)
            XCTAssertEqual(CreateOrderSheetLogic.dayMonth(pickup), "10/10/26", zone)
            XCTAssertEqual(OrderDetailLogic.dayMonth(sameDay), "10/10/26", zone)
        }
    }

    // MARK: - IOS-2 extension

    func testExtensionUsesShopDays() throws {
        try inEachZone { zone in
            let pickup = at("2026-10-09T17:00:00Z")         // VN 10/10
            let currentReturn = at("2026-10-12T16:59:59Z")  // VN 12/10 end
            let newDay = at("2026-10-14T05:00:00Z")         // VN 14/10, as a shop-zone picker gives it
            XCTAssertEqual(iso(RentalExtension.firstSelectableDay(after: currentReturn)), "2026-10-12T17:00:00.000Z", zone)
            XCTAssertEqual(RentalExtension.extraDays(currentReturn: currentReturn, newDay: newDay), 2, zone)
            let window = try XCTUnwrap(RentalExtension.window(currentReturn: currentReturn, newDay: newDay))
            XCTAssertEqual(iso(window.start), "2026-10-12T17:00:00.000Z", zone)
            XCTAssertEqual(iso(window.end), "2026-10-14T16:59:59.000Z", zone)
            let body = RentalExtension.updateRequest(pickup: pickup, newDay: newDay, oldTotal: 300_000, extra: nil)
            XCTAssertEqual(body.returnPlanAt, "2026-10-14T16:59:59.000Z", zone)
            XCTAssertEqual(body.rentalDuration, 5, zone)
        }
    }

    // MARK: - IOS-3 rent list filters

    func testRentListFilterBoundsAreShopMidnights() {
        inEachZone { zone in
            let now = at("2026-10-09T17:30:00Z") // VN 10/10 00:30
            var filter = RentOrdersFilter()
            filter.dateRange = .today
            var query = OrdersHomeLogic.rentQuery(filter, now: now)
            XCTAssertEqual(iso(query.startDate), "2026-10-09T17:00:00.000Z", zone)
            XCTAssertEqual(iso(query.endDate), "2026-10-09T17:00:00.000Z", zone)

            filter.dateRange = .next7Days
            query = OrdersHomeLogic.rentQuery(filter, now: now)
            XCTAssertEqual(iso(query.endDate), "2026-10-15T17:00:00.000Z", zone)

            filter.dateRange = .thisMonth
            query = OrdersHomeLogic.rentQuery(filter, now: now)
            XCTAssertEqual(iso(query.startDate), "2026-09-30T17:00:00.000Z", zone)
            XCTAssertEqual(iso(query.endDate), "2026-10-30T17:00:00.000Z", zone)

            // Custom range from shop-zone pickers (noon VN of 03/10 and 05/10)
            filter.dateRange = .custom(from: at("2026-10-03T05:00:00Z"), to: at("2026-10-05T05:00:00Z"))
            query = OrdersHomeLogic.rentQuery(filter, now: now)
            XCTAssertEqual(iso(query.startDate), "2026-10-02T17:00:00.000Z", zone)
            XCTAssertEqual(iso(query.endDate), "2026-10-04T17:00:00.000Z", zone)
        }
    }

    // MARK: - IOS-6 late days, grouping, titles

    func testLateDaysGroupingAndTitlesUseShopDays() {
        inEachZone { zone in
            let now = at("2026-10-09T17:00:00Z") // first second of VN 10/10
            XCTAssertEqual(OrdersHomeLogic.lateDays(orderType: .rent, status: .pickuped, pickupPlanAt: nil,
                                                    returnPlanAt: at("2026-10-09T16:59:59Z"), now: now), 1, zone)
            XCTAssertEqual(OrdersHomeLogic.lateDays(orderType: .rent, status: .pickuped, pickupPlanAt: nil,
                                                    returnPlanAt: at("2026-10-10T16:59:59Z"), now: now), 0, zone)
            let groups = OrdersHomeLogic.groupByDay([at("2026-10-09T17:00:00Z"), at("2026-10-09T16:59:59Z")], date: { $0 })
            XCTAssertEqual(groups.map(\.key), ["2026-10-10", "2026-10-09"], zone)
            let title = OrdersHomeLogic.sectionTitle(OrdersSection(kind: .day(at("2026-10-09T16:59:59Z")), rows: []),
                                                     now: now, locale: vi)
            XCTAssertEqual(title, "\("orders.v2.yesterday".localized()) · 09/10/26".uppercased(with: vi), zone)
            XCTAssertEqual(OverviewLateFilter.page([], hasMore: false, now: now).orders.count, 0, zone)
        }
    }

    // MARK: - IOS-4 / IOS-5 today and the timeZone sent

    func testCalendarOverviewTodayWorkSendTheShopZone() {
        inEachZone { zone in
            XCTAssertEqual(TabsV2APIService.calendarMonthParameters(year: 2026, month: 10)["timeZone"] as? String,
                           "Asia/Ho_Chi_Minh", zone)
            XCTAssertEqual(TabsV2APIService.calendarDayParameters("2026-10-10", returns: true)["timeZone"] as? String,
                           "Asia/Ho_Chi_Minh", zone)
            XCTAssertEqual(TabsV2APIService.overviewReportParameters(DayKeyRange(start: "2026-10-01", end: "2026-10-10"))["timeZone"] as? String,
                           "Asia/Ho_Chi_Minh", zone)
            XCTAssertEqual(TabsV2APIService.outletOperationsParameters()["timeZone"] as? String, "Asia/Ho_Chi_Minh", zone)
            // Today key (calendar, overview, product strip) is the shop day
            let strip = ProductDetailV2Logic.weekKeys(from: DayFormatter.key(at("2026-10-09T17:00:00Z")))
            XCTAssertEqual(strip.first, "2026-10-10", zone)
            XCTAssertEqual(strip.last, "2026-10-16", zone)
            // A key reads back as the same shop day
            let noon = OverviewLogic.date(of: "2026-10-10")!
            XCTAssertEqual(DayFormatter.key(noon), "2026-10-10", zone)
            XCTAssertEqual(OverviewLogic.longRange(DayKeyRange(start: "2026-10-10", end: "2026-10-10"), locale: vi), "10/10/26", zone)
        }
    }

    func testCustomerOrderDatesUseShopDays() {
        let row = CustomerOrderRow(id: 1, orderNumber: "148148", orderType: .rent, status: .reserved, totalAmount: 0,
                                   pickupPlanAt: at("2026-10-09T17:00:00Z"), returnPlanAt: at("2026-10-10T16:59:59Z"),
                                   createdAt: nil, itemCount: 1)
        inEachZone { zone in
            XCTAssertTrue(CustomersV2Logic.orderDates(row).hasSuffix("10/10/26"), zone)
            XCTAssertFalse(CustomersV2Logic.orderDates(row).contains("→"), zone)
        }
    }

    // MARK: - F4 a Vietnam phone sends the same bytes as the build before the fix

    func testVietnamPhoneSendsTheSameBytesAsBefore() throws {
        try inEachZone(["Asia/Ho_Chi_Minh"]) { _ in
            // Cart: before = `start.startOfDay()` / `max(start, end).endOfDay()` in the device zone
            let start = devicePick(2026, 10, 10)
            let end = devicePick(2026, 10, 12)
            let bounds = CartV2Logic.rentalBounds(pickedStart: start, pickedEnd: end)
            XCTAssertEqual(iso(bounds.pickup), iso(start.startOfDay()))
            XCTAssertEqual(iso(bounds.return), iso(max(start, end).endOfDay()))

            // Extension: before = device zone
            let currentReturn = at("2026-10-12T16:59:59Z")
            let newDay = at("2026-10-14T05:00:00Z")
            let pickup = at("2026-10-09T17:00:00Z")
            let after = RentalExtension.updateRequest(pickup: pickup, newDay: newDay, oldTotal: 1, extra: nil)
            let before = RentalExtension.updateRequest(pickup: pickup, newDay: newDay, oldTotal: 1, extra: nil, timeZone: .current)
            // #923: fixed key order, or two equal bodies can encode to different bytes
            let encoder = JSONEncoder()
            encoder.outputFormatting = .sortedKeys
            XCTAssertEqual(try encoder.encode(after), try encoder.encode(before))

            // Rent list: before = device zone
            for range: RentOrdersFilter.DateRange in [.today, .next7Days, .thisMonth,
                                                      .custom(from: at("2026-10-03T05:00:00Z"), to: at("2026-10-05T05:00:00Z"))] {
                var filter = RentOrdersFilter()
                filter.dateRange = range
                let now = at("2026-10-09T17:30:00Z")
                XCTAssertEqual(OrdersHomeLogic.rentQuery(filter, now: now),
                               OrdersHomeLogic.rentQuery(filter, now: now, timeZone: .current))
            }

            // timeZone parameter: before = `TimeZone.current.identifier`
            XCTAssertEqual(TabsV2APIService.calendarMonthParameters(year: 2026, month: 10)["timeZone"] as? String,
                           TimeZone.current.identifier)
            XCTAssertEqual(TabsV2APIService.outletOperationsParameters()["timeZone"] as? String, TimeZone.current.identifier)

            // Day keys and labels: before = device zone
            let instant = at("2026-10-09T17:00:00Z")
            XCTAssertEqual(DayFormatter.key(instant), DayFormatter.key(instant, timeZone: .current))
            XCTAssertEqual(DayFormatter.short(instant, locale: vi), DayFormatter.short(instant, timeZone: .current, locale: vi))
        }
    }
}

/// #1685 (#1684): a new rental cannot start on a shop (Vietnam) day before today. Today stays allowed all day.
/// Every case runs with the phone set to Tokyo, Los Angeles, UTC and Vietnam: the rule reads the shop zone only.
final class PickupDayRuleTests: XCTestCase {
    private static let zones = ["Asia/Tokyo", "America/Los_Angeles", "UTC", "Asia/Ho_Chi_Minh"]
    private var savedZone: TimeZone!
    private var savedTZ: String?

    /// Friday 27/11/2026, 17:00 in Vietnam
    private let now = PickupDayRuleTests.at("2026-11-27T10:00:00Z")

    override func setUp() {
        super.setUp()
        savedZone = NSTimeZone.default
        savedTZ = ProcessInfo.processInfo.environment["TZ"]
    }

    override func tearDown() {
        restoreZone()
        super.tearDown()
    }

    private static func at(_ text: String) -> Date {
        ISO8601DateFormatter().date(from: text)!
    }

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

    private func inEachPhoneZone(_ body: (String) -> Void) {
        for id in Self.zones {
            setPhoneZone(TimeZone(identifier: id)!)
            body(id)
        }
        restoreZone()
    }

    private func blocked(_ pickup: String, now: Date? = nil, timeZone: TimeZone = Date.shopTimeZone) -> Bool {
        PickupDayRule.isBeforeToday(Self.at(pickup), now: now ?? self.now, timeZone: timeZone)
    }

    // MARK: The rule

    func testYesterdayIsBlocked() {
        inEachPhoneZone { id in
            // 26/11 00:00 and 26/11 12:00 in Vietnam
            XCTAssertTrue(blocked("2026-11-25T17:00:00Z"), id)
            XCTAssertTrue(blocked("2026-11-26T05:00:00Z"), id)
        }
    }

    func testTodayIsAllowedEvenWhenTheHourHasPassed() {
        inEachPhoneZone { id in
            // 27/11 00:00 (start of the shop day), 27/11 00:30 (17:00 VN is already past), 27/11 16:59:59 UTC
            XCTAssertFalse(blocked("2026-11-26T17:00:00Z"), id)
            XCTAssertFalse(blocked("2026-11-26T17:30:00Z"), id)
            XCTAssertFalse(blocked("2026-11-27T10:00:00Z"), id)
        }
    }

    func testTomorrowIsAllowed() {
        inEachPhoneZone { id in
            XCTAssertFalse(blocked("2026-11-27T17:00:00Z"), id)
            XCTAssertFalse(blocked("2026-12-30T05:00:00Z"), id)
        }
    }

    func testOneMinuteBeforeVietnamMidnightIsStillYesterday() {
        inEachPhoneZone { id in
            // 26/11 23:59 VN = 16:59 UTC: yesterday for a shop whose "now" is 27/11 17:00 VN
            XCTAssertTrue(blocked("2026-11-26T16:59:00Z"), id)
            // the same instant is allowed while "now" is still 26/11 23:59:59 VN
            XCTAssertFalse(blocked("2026-11-26T16:59:00Z", now: Self.at("2026-11-26T16:59:59Z")), id)
            // one second later the shop day is 27/11 and 26/11 is over
            XCTAssertTrue(blocked("2026-11-26T16:59:00Z", now: Self.at("2026-11-26T17:00:00Z")), id)
        }
    }

    func testTheShopZoneIsTheOneGivenNotThePhoneZone() {
        // 26/11 17:30 UTC is 27/11 00:30 in Vietnam (today, allowed) but 26/11 in UTC (yesterday, blocked)
        inEachPhoneZone { id in
            XCTAssertFalse(blocked("2026-11-26T17:30:00Z", timeZone: TimeZone(identifier: "Asia/Ho_Chi_Minh")!), id)
            XCTAssertTrue(blocked("2026-11-26T17:30:00Z", timeZone: TimeZone(identifier: "UTC")!), id)
        }
    }

    // MARK: When it applies

    func testOnlyANewRentalIsChecked() {
        let past = Self.at("2026-11-20T05:00:00Z")
        func stale(_ type: OrderType, edit: Bool, pickup: Date? = past) -> Bool {
            PickupDayRule.isStale(pickup: pickup, orderType: type, isEditMode: edit, now: now)
        }
        XCTAssertTrue(stale(.rent, edit: false))
        XCTAssertFalse(stale(.rent, edit: true), "an edited order keeps its old days")
        XCTAssertFalse(stale(.sale, edit: false), "a sale has no pickup day")
        XCTAssertFalse(stale(.rent, edit: false, pickup: nil), "no day yet is not stale")
        XCTAssertFalse(stale(.rent, edit: false, pickup: Self.at("2026-11-26T17:00:00Z")), "today is fine")
    }

    // MARK: The calendar

    func testCalendarOffersTodayOfTheShopFirstWhateverThePhoneZone() {
        inEachPhoneZone { id in
            // 27/11 00:10 in Vietnam: the phone may still show 26/11, the calendar must start on 27/11
            let early = Self.at("2026-11-26T17:10:00Z")
            let minimum = PickupDayRule.firstPickableDevicePick(now: early)
            var device = Calendar(identifier: .gregorian)
            device.timeZone = .current
            let parts = device.dateComponents([.year, .month, .day], from: minimum)
            XCTAssertEqual([parts.year, parts.month, parts.day], [2026, 11, 27], id)
        }
    }

    func testCalendarMinimumMovesForARentalNotForASale() {
        let yearBack = Self.at("2025-11-27T10:00:00Z")
        let today = PickupDayRule.firstPickableDevicePick(now: now)
        XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .sale, isEditMode: false, fallback: yearBack, now: now), yearBack)
        XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .sale, isEditMode: true, fallback: yearBack, now: now), yearBack)
        XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: false, fallback: yearBack, now: now), today)
        // #1767: an edited rental starts from today too (no pickup day of its own known)
        XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: true, fallback: yearBack, now: now), today)
    }

    // MARK: #1767 an edited rental (setting off): today onward, plus the pickup day the order already has

    /// The phone-zone midnight FSCalendar gives for the shop day of `text`
    private func pick(_ text: String) -> Date { Self.at(text).devicePickFromShopDay() }

    func testEditedRentalCalendarStartsOnItsOwnPastPickupDay() {
        inEachPhoneZone { id in
            let yearBack = Self.at("2025-11-27T10:00:00Z")
            // picked up 20/11 10:00 VN; today is 27/11
            let kept = Self.at("2026-11-20T03:00:00Z")
            XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: true, keptPickup: kept,
                                                         fallback: yearBack, now: now), pick("2026-11-20T03:00:00Z"), id)
            // a pickup day in the future does not move the first day before today
            let later = Self.at("2026-11-30T03:00:00Z")
            XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: true, keptPickup: later,
                                                         fallback: yearBack, now: now), PickupDayRule.firstPickableDevicePick(now: now), id)
            // a new rental ignores a kept day; the shop that allows past days keeps the year back
            XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: false, keptPickup: kept,
                                                         fallback: yearBack, now: now), PickupDayRule.firstPickableDevicePick(now: now), id)
            XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: true, allowPast: true, keptPickup: kept,
                                                         fallback: yearBack, now: now), yearBack, id)
        }
    }

    func testEditedRentalPicksOnlyItsOwnPastDayAndTodayOnward() {
        inEachPhoneZone { id in
            // the order was picked up 20/11 (stored at 00:00 VN, as iOS saves it); today is 27/11
            let kept = Self.at("2026-11-19T17:00:00Z")
            func can(_ day: String, type: OrderType = .rent, allowPast: Bool = false, keep: Date? = kept) -> Bool {
                PickupDayRule.canPick(pick(day), orderType: type, allowPast: allowPast, keptPickup: keep, now: now)
            }
            XCTAssertTrue(can("2026-11-20T05:00:00Z"), "its own pickup day, \(id)")
            XCTAssertFalse(can("2026-11-21T05:00:00Z"), "another past day, \(id)")
            XCTAssertFalse(can("2026-11-19T05:00:00Z"), "the day before it, \(id)")
            XCTAssertFalse(can("2026-11-26T16:30:00Z"), "26/11 23:30 VN is yesterday, \(id)")
            XCTAssertTrue(can("2026-11-26T17:10:00Z"), "27/11 00:10 VN is today, \(id)")
            XCTAssertTrue(can("2026-11-28T05:00:00Z"), "tomorrow, \(id)")
            XCTAssertFalse(can("2026-11-20T05:00:00Z", keep: nil), "a new rental: no past day, \(id)")
            XCTAssertTrue(can("2026-11-21T05:00:00Z", type: .sale), "a sale has no pickup rule, \(id)")
            XCTAssertTrue(can("2026-11-21T05:00:00Z", allowPast: true), "the shop allows past days, \(id)")
        }
    }

    func testEditedOrderDaysAreNeverClearedFromTheCart() {
        // #1767 changes the picker only: an edited order's past days are not "stale" (#1685 clears a new cart's days)
        let past = Self.at("2026-11-20T05:00:00Z")
        XCTAssertFalse(PickupDayRule.isStale(pickup: past, orderType: .rent, isEditMode: true, now: now))
        XCTAssertTrue(PickupDayRule.isStale(pickup: past, orderType: .rent, isEditMode: false, now: now))
    }

    // MARK: The cart and the API

    func testACartHoldingAPastPickupDoesNotValidate() {
        var cart = Cart()
        cart.orderType = .rent
        cart.pickupPlanAt = Date().addingTimeInterval(-3 * 86_400)
        cart.returnPlanAt = Date().addingTimeInterval(-2 * 86_400)
        let message = PickupDayRule.errorCode.localized()
        XCTAssertNotEqual(message, PickupDayRule.errorCode, "the app has a sentence for PICKUP_DATE_IN_PAST")
        XCTAssertTrue(cart.validate().errors.contains(message))

        cart.orderId = 1 // an edited order keeps its days
        XCTAssertFalse(cart.validate().errors.contains(message))
    }

    // MARK: #1698 the shop allows past days

    func testAShopThatAllowsPastDaysIsNotChecked() {
        let past = Self.at("2026-11-20T05:00:00Z")
        XCTAssertTrue(PickupDayRule.isStale(pickup: past, orderType: .rent, isEditMode: false, now: now), "off by default: #1685 as before")
        XCTAssertTrue(PickupDayRule.isStale(pickup: past, orderType: .rent, isEditMode: false, allowPast: false, now: now))
        XCTAssertFalse(PickupDayRule.isStale(pickup: past, orderType: .rent, isEditMode: false, allowPast: true, now: now))
        XCTAssertFalse(PickupDayRule.appliesTo(orderType: .rent, isEditMode: false, allowPast: true), "the picker keeps a past day too")
        XCTAssertTrue(PickupDayRule.appliesTo(orderType: .rent, isEditMode: false, allowPast: false))
    }

    func testCalendarKeepsTheYearBackWhenPastDaysAreAllowed() {
        let yearBack = Self.at("2025-11-27T10:00:00Z")
        XCTAssertEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: false, allowPast: true, fallback: yearBack, now: now), yearBack)
        XCTAssertNotEqual(PickupDayRule.calendarMinimum(orderType: .rent, isEditMode: false, allowPast: false, fallback: yearBack, now: now), yearBack)
    }

    func testACartWithAPastPickupValidatesWhenTheShopAllowsIt() {
        PastDatesSetting.reset()
        defer { PastDatesSetting.reset() }
        var cart = Cart()
        cart.orderType = .rent
        cart.pickupPlanAt = Date().addingTimeInterval(-3 * 86_400)
        cart.returnPlanAt = Date().addingTimeInterval(-2 * 86_400)
        let message = PickupDayRule.errorCode.localized()
        XCTAssertTrue(cart.validate().errors.contains(message), "not read yet: #1685")
        PastDatesSetting.store(true)
        XCTAssertFalse(cart.validate().errors.contains(message), "the shop turned it on")
        PastDatesSetting.store(false)
        XCTAssertTrue(cart.validate().errors.contains(message), "the shop turned it off again")
    }

    func testTheCapabilityIsSent() {
        XCTAssertEqual(PickupDayRule.capabilityToken, "no-past-orders")
        XCTAssertTrue(ClientCapabilities.tokens.contains("no-past-orders"))
        XCTAssertTrue(ClientCapabilities.headerValue.contains("no-past-orders"))
        XCTAssertEqual(BaseService.jsonHeader.value(for: "X-Client-Capabilities"), ClientCapabilities.headerValue)
    }
}
