import XCTest
@testable import POS_ADBD

/// #1612 AI weekly summary on Tổng quan: tolerant decoding of GET / POST /api/analytics/weekly-summary, the button and
/// its red dot, growth arrows and colours (late returns flipped), day labels in the shop zone, bars, hot item count.
/// #1619 last month: the `period` query, the Tuần | Tháng tabs (only for a month answer), the dot over both, the tab
/// the sheet opens on, the month title, the last-year row.
final class WeeklySummaryTests: XCTestCase {
    private let vi = Locale(identifier: "vi-VN")
    private let en = Locale(identifier: "en")
    private let shop = TimeZone(identifier: "Asia/Ho_Chi_Minh")!

    private static let readyJSON = """
    {"success":true,"code":"AI_WEEKLY_SUMMARY_SUCCESS","data":{
      "available": true,
      "week": { "start": "2026-11-09", "end": "2026-11-15" },
      "nextWeekStart": "2026-11-23",
      "status": "READY",
      "branchName": null,
      "somethingNew": { "x": 1 },
      "summary": {
        "generatedAt": "2026-11-16T01:12:00.000Z",
        "language": "vi",
        "numbers": {
          "week": { "start": "2026-11-09", "end": "2026-11-15" },
          "revenue": {
            "orderValue": { "current": 18450000, "previous": 16470000, "growth": 12.02 },
            "collected": { "current": 15200000, "previous": 14000000, "growth": 8.57 },
            "outstanding": 3250000, "fees": 600000
          },
          "branches": [
            { "outletId": 3, "name": "Lê Lợi", "orderValue": { "current": 10200000, "previous": 8640000, "growth": 18.06 }, "collected": 8400000, "newOrders": 21 },
            { "outletId": 4, "name": "Võ Văn Tần", "orderValue": { "current": 8250000, "previous": 7830000, "growth": 5.36 }, "collected": 6800000, "newOrders": 21 }
          ],
          "orders": {
            "new": { "current": 42, "previous": 37, "growth": 13.51 },
            "rent": 38, "sale": 4, "cancelled": 2,
            "byDay": [ { "date": "2026-11-09", "count": 3 }, { "date": "2026-11-10", "count": 4 }, { "date": "2026-11-11", "count": 5 },
                       { "date": "2026-11-12", "count": 4 }, { "date": "2026-11-13", "count": 6 }, { "date": "2026-11-14", "count": 14 },
                       { "date": "2026-11-15", "count": 6 } ]
          },
          "rentals": { "pickedUp": 36, "returned": 31, "late": { "current": 4, "previous": 1, "growth": 300 }, "notPickedUp": 2 },
          "products": { "hot": [ { "productId": 7, "name": "Áo dài cưới đỏ", "rentals": 9, "sales": 0, "revenue": 3600000 } ], "notRented": 12 },
          "customers": { "total": 30, "new": 18, "returning": 12, "returningShare": 55 }
        },
        "content": { "summary": "Hai câu.", "actions": ["Một", "  ", "Hai", "Ba"], "revenueNote": "R", "ordersNote": "O", "productsNote": "" }
      }
    }}
    """

    private func decode(_ json: String) throws -> WeeklySummaryData {
        let envelope = try JSONDecoder.shared.decode(V2Envelope<WeeklySummaryData>.self, from: Data(json.utf8))
        return try XCTUnwrap(envelope.data)
    }

    // MARK: Decoding

    func testDecodesTheReadyAnswer() throws {
        let data = try decode(Self.readyJSON)
        XCTAssertEqual(data.available, true)
        XCTAssertEqual(WeeklySummaryLogic.state(data), .ready)
        XCTAssertEqual(data.week, WeeklySummaryData.Week(start: "2026-11-09", end: "2026-11-15"))
        XCTAssertNil(data.branchName)
        let numbers = try XCTUnwrap(data.summary?.numbers)
        XCTAssertEqual(numbers.revenue?.orderValue?.current, 18_450_000)
        XCTAssertEqual(numbers.revenue?.fees, 600_000)
        XCTAssertEqual(numbers.branches?.map(\.name), ["Lê Lợi", "Võ Văn Tần"])
        XCTAssertEqual(numbers.orders?.byDay?.count, 7)
        XCTAssertEqual(numbers.rentals?.late?.previous, 1)
        XCTAssertEqual(numbers.products?.hot?.first?.name, "Áo dài cưới đỏ")
        XCTAssertEqual(numbers.customers?.returning, 12)
        XCTAssertEqual(WeeklySummaryLogic.actions(data.summary?.content), ["Một", "Hai", "Ba"])
        XCTAssertNil(WeeklySummaryLogic.text(data.summary?.content?.productsNote))
    }

    /// Missing keys, null, a wrong type or a broken array element read as missing: the rest still shows
    func testDecodesTolerantly() throws {
        let data = try decode("""
        {"success":true,"data":{"available":"yes","status":"NO_ORDERS","week":{"start":"2026-11-09"},
          "summary":{"generatedAt":null,"numbers":{"revenue":{"orderValue":{"current":"x","growth":5}},
            "orders":{"byDay":[{"date":"2026-11-09","count":1},"oops",{"date":"2026-11-10","count":"2"}]},
            "branches":"none"},"content":null}}}
        """)
        XCTAssertNil(data.available)
        XCTAssertFalse(WeeklySummaryLogic.showsButton(data))
        XCTAssertEqual(WeeklySummaryLogic.state(data), .noOrders)
        XCTAssertNil(data.week?.end)
        XCTAssertNil(data.summary?.content)
        XCTAssertNil(data.summary?.numbers?.revenue?.orderValue?.current)
        XCTAssertEqual(data.summary?.numbers?.revenue?.orderValue?.growth, 5)
        XCTAssertNil(data.summary?.numbers?.branches)
        XCTAssertEqual(data.summary?.numbers?.orders?.byDay?.map(\.date), ["2026-11-09", "2026-11-10"])
        XCTAssertNil(data.summary?.numbers?.orders?.byDay?.last?.count)
        XCTAssertEqual(WeeklySummaryLogic.weekRange(data.week, locale: vi, timeZone: shop), "")
    }

    // MARK: Button

    func testButtonAndDot() {
        func data(_ available: Bool?, _ status: String?) -> WeeklySummaryData {
            WeeklySummaryData(available: available, week: nil, nextWeekStart: nil, status: status, branchName: nil, summary: nil)
        }
        XCTAssertFalse(WeeklySummaryLogic.showsButton(nil), "GET failed: no button")
        XCTAssertFalse(WeeklySummaryLogic.showsButton(data(false, "NONE")), "no AI key on the server")
        XCTAssertFalse(WeeklySummaryLogic.showsDot(data(false, "NONE")))
        XCTAssertTrue(WeeklySummaryLogic.showsButton(data(true, "NONE")))
        XCTAssertTrue(WeeklySummaryLogic.showsDot(data(true, "NONE")), "not opened this week")
        XCTAssertFalse(WeeklySummaryLogic.showsDot(data(true, "READY")))
        XCTAssertFalse(WeeklySummaryLogic.showsDot(data(true, "NO_ORDERS")))
        XCTAssertEqual(WeeklySummaryLogic.state(data(true, "ready")), .ready)
        XCTAssertEqual(WeeklySummaryLogic.state(data(true, nil)), .none)
    }

    // MARK: Changes

    func testPercentChange() {
        XCTAssertEqual(WeeklySummaryLogic.percentChange(12.02), WeeklySummaryChange(text: "▲12%", good: true))
        XCTAssertEqual(WeeklySummaryLogic.percentChange(8.57), WeeklySummaryChange(text: "▲9%", good: true))
        XCTAssertEqual(WeeklySummaryLogic.percentChange(-2.01), WeeklySummaryChange(text: "▼2%", good: false))
        XCTAssertEqual(WeeklySummaryLogic.percentChange(-120.42), WeeklySummaryChange(text: "▼120%", good: false))
        XCTAssertNil(WeeklySummaryLogic.percentChange(0), "no arrow when nothing changed")
        XCTAssertNil(WeeklySummaryLogic.percentChange(0.4), "rounds to 0")
        XCTAssertNil(WeeklySummaryLogic.percentChange(nil))
        XCTAssertNil(WeeklySummaryLogic.percentChange(.nan))
        XCTAssertEqual(WeeklySummaryLogic.percentChange(300, upIsGood: false), WeeklySummaryChange(text: "▲300%", good: false))
    }

    func testCountChangeAndLateReturnsFlipColours() {
        typealias Change = WeeklySummaryData.Change
        XCTAssertEqual(WeeklySummaryLogic.countChange(Change(current: 42, previous: 37, growth: 13.51)),
                       WeeklySummaryChange(text: "▲5", good: true))
        XCTAssertEqual(WeeklySummaryLogic.countChange(Change(current: 30, previous: 37, growth: nil)),
                       WeeklySummaryChange(text: "▼7", good: false))
        // Trả trễ: more is bad (red), fewer is good (green)
        XCTAssertEqual(WeeklySummaryLogic.countChange(Change(current: 4, previous: 1, growth: 300), upIsGood: false),
                       WeeklySummaryChange(text: "▲3", good: false))
        XCTAssertEqual(WeeklySummaryLogic.countChange(Change(current: 1, previous: 4, growth: -75), upIsGood: false),
                       WeeklySummaryChange(text: "▼3", good: true))
        XCTAssertNil(WeeklySummaryLogic.countChange(Change(current: 0, previous: 0, growth: 0), upIsGood: false))
        XCTAssertNil(WeeklySummaryLogic.countChange(Change(current: 4, previous: nil, growth: nil)))
        XCTAssertNil(WeeklySummaryLogic.countChange(nil))
    }

    func testCountsAndHotItemTimes() {
        XCTAssertEqual(WeeklySummaryLogic.joined([38, 4, 2]), "38 · 4 · 2")
        XCTAssertEqual(WeeklySummaryLogic.joined([36, nil]), "36 · 0")
        // A sold-only item is not "0 lượt": rentals + sales
        let item = WeeklySummaryData.HotProduct(productId: 21, name: "Product 21", rentals: 1, sales: 2, revenue: 619)
        XCTAssertEqual(WeeklySummaryLogic.times(item), 3)
        XCTAssertEqual(WeeklySummaryLogic.times(WeeklySummaryData.HotProduct(productId: 1, name: nil, rentals: nil, sales: nil, revenue: nil)), 0)
    }

    // MARK: Days

    func testWeekSubtitleAndFooterDays() throws {
        let data = try decode(Self.readyJSON)
        XCTAssertEqual(WeeklySummaryLogic.weekRange(data.week, locale: vi, timeZone: shop), "T2 09/11 – CN 15/11")
        XCTAssertEqual(WeeklySummaryLogic.weekRange(data.week, locale: en, timeZone: shop), "Mon 09/11 – Sun 15/11")
        XCTAssertEqual(WeeklySummaryLogic.subtitle(data, wholeShop: "Cả shop", locale: vi, timeZone: shop), "Cả shop · T2 09/11 – CN 15/11")
        let branch = WeeklySummaryData(available: true, week: data.week, nextWeekStart: nil, status: "READY", branchName: "Lê Lợi", summary: nil)
        XCTAssertEqual(WeeklySummaryLogic.subtitle(branch, wholeShop: "Cả shop", locale: vi, timeZone: shop), "Lê Lợi · T2 09/11 – CN 15/11")
        // 01:12 UTC is 08:12 in Vietnam
        let parts = try XCTUnwrap(WeeklySummaryLogic.writtenParts(data, locale: vi, timeZone: shop))
        XCTAssertEqual(parts.written, "T2 16/11 08:12")
        XCTAssertEqual(parts.next, "T2 23/11")
        XCTAssertNotNil(WeeklySummaryLogic.parseTime("2026-11-16T01:12:00Z"), "without fractional seconds")
    }

    /// The labels are shop days whatever the phone zone
    func testDaysDoNotMoveWithThePhoneZone() throws {
        let data = try decode(Self.readyJSON)
        let saved = NSTimeZone.default
        defer { NSTimeZone.default = saved }
        for id in ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"] {
            NSTimeZone.default = TimeZone(identifier: id)!
            XCTAssertEqual(WeeklySummaryLogic.weekRange(data.week, locale: vi), "T2 09/11 – CN 15/11", id)
            XCTAssertEqual(WeeklySummaryLogic.writtenParts(data, locale: vi)?.written, "T2 16/11 08:12", id)
            XCTAssertEqual(WeeklySummaryLogic.bars(data.summary?.numbers?.orders?.byDay, locale: vi).map(\.label),
                           ["T2", "T3", "T4", "T5", "T6", "T7", "CN"], id)
        }
    }

    func testBars() throws {
        let data = try decode(Self.readyJSON)
        let bars = WeeklySummaryLogic.bars(data.summary?.numbers?.orders?.byDay, locale: vi, timeZone: shop)
        XCTAssertEqual(bars.map(\.count), [3, 4, 5, 4, 6, 14, 6])
        XCTAssertEqual(bars.map(\.isTop), [false, false, false, false, false, true, false], "Saturday is the busiest")
        XCTAssertEqual(bars[5].ratio, 1)
        XCTAssertEqual(bars[0].ratio, 3.0 / 14.0, accuracy: 0.0001)
        let quiet = WeeklySummaryLogic.bars([WeeklySummaryData.DayCount(date: "2026-11-09", count: 0)], locale: vi, timeZone: shop)
        XCTAssertEqual(quiet.map(\.isTop), [false], "no solid bar when every day is 0")
        XCTAssertTrue(WeeklySummaryLogic.bars(nil, locale: vi).isEmpty)
    }

    // MARK: Request

    func testPathCarriesTheShopZone() {
        XCTAssertEqual(TabsV2APIService.weeklySummaryPath(timeZone: "Asia/Ho_Chi_Minh"),
                       "/api/analytics/weekly-summary?timeZone=Asia/Ho_Chi_Minh")
        XCTAssertEqual(TabsV2APIService.weeklySummaryPath(timeZone: "Etc/GMT+7"),
                       "/api/analytics/weekly-summary?timeZone=Etc/GMT%2B7")
    }

    func testMonthPathAddsThePeriodAndTheWeekKeepsItsURL() {
        XCTAssertEqual(TabsV2APIService.weeklySummaryPath(timeZone: "Asia/Ho_Chi_Minh", period: .week),
                       "/api/analytics/weekly-summary?timeZone=Asia/Ho_Chi_Minh", "the week: the URL of #1612")
        XCTAssertEqual(TabsV2APIService.weeklySummaryPath(timeZone: "Asia/Ho_Chi_Minh", period: .month),
                       "/api/analytics/weekly-summary?timeZone=Asia/Ho_Chi_Minh&period=month")
    }

    // MARK: Month (#1619)

    private static let monthJSON = """
    {"success":true,"code":"AI_WEEKLY_SUMMARY_SUCCESS","data":{
      "available": true,
      "period": "MONTH",
      "range": { "start": "2026-11-01", "end": "2026-11-30" },
      "nextStart": "2026-12-01",
      "week": { "start": "2026-11-01", "end": "2026-11-30" },
      "nextWeekStart": "2026-12-01",
      "status": "READY",
      "branchName": null,
      "summary": {
        "generatedAt": "2026-12-09T03:05:00.000Z",
        "language": "vi",
        "numbers": {
          "week": { "start": "2026-11-01", "end": "2026-11-30" },
          "lastYear": {
            "range": { "start": "2025-11-01", "end": "2025-11-30" },
            "orderValue": { "current": 72000000, "previous": 60000000, "growth": 20 },
            "collected": { "current": 65000000, "previous": 58000000, "growth": 12.07 },
            "newOrders": { "current": 150, "previous": 160, "growth": -6.25 }
          },
          "revenue": { "orderValue": { "current": 72000000, "previous": 68000000, "growth": 5.88 } },
          "orders": { "new": { "current": 150, "previous": 140, "growth": 7.14 },
                      "byDay": [ { "date": "2026-11-01", "count": 5 }, { "date": "2026-11-02", "count": 4 } ] }
        },
        "content": { "summary": "Hai câu.", "actions": ["Một", "Hai", "Ba"] }
      }
    }}
    """

    private func summary(_ status: String?, available: Bool? = true, period: String? = nil) -> WeeklySummaryData {
        WeeklySummaryData(available: available, week: nil, nextWeekStart: nil, status: status, branchName: nil, summary: nil,
                          period: period)
    }

    func testDecodesTheMonthAnswer() throws {
        let data = try decode(Self.monthJSON)
        XCTAssertEqual(data.period, "MONTH")
        XCTAssertEqual(data.range, WeeklySummaryData.Week(start: "2026-11-01", end: "2026-11-30"))
        XCTAssertEqual(data.nextStart, "2026-12-01")
        let lastYear = try XCTUnwrap(data.summary?.numbers?.lastYear)
        XCTAssertEqual(lastYear.range, WeeklySummaryData.Week(start: "2025-11-01", end: "2025-11-30"))
        XCTAssertEqual(lastYear.orderValue?.previous, 60_000_000)
        XCTAssertEqual(lastYear.newOrders?.growth, -6.25)
        XCTAssertNotNil(WeeklySummaryLogic.monthOnly(data))
        // The week answer has no lastYear, and an API without #1619 no period / range / nextStart
        let week = try decode(Self.readyJSON)
        XCTAssertNil(week.summary?.numbers?.lastYear)
        XCTAssertNil(week.period)
        XCTAssertNil(week.range)
        XCTAssertNil(week.nextStart)
    }

    /// An API without #1619 ignores `?period=month` and answers the week: no Tháng tab, the week alone as in #1612
    func testMonthTabOnlyWhenTheAnswerIsAMonth() {
        let week = summary("READY", period: "WEEK")
        for oldAnswer in [summary("NONE"), summary("NONE", period: "WEEK"), summary("NONE", period: "week")] {
            XCTAssertNil(WeeklySummaryLogic.monthOnly(oldAnswer))
            XCTAssertEqual(WeeklySummaryLogic.tabs(month: oldAnswer), [.week], "no tab control")
            XCTAssertFalse(WeeklySummaryLogic.showsDot(week: week, month: oldAnswer), "a week answer is not an unread month")
            XCTAssertEqual(WeeklySummaryLogic.initialTab(week: week, month: oldAnswer), .week)
            XCTAssertFalse(WeeklySummaryLogic.matches(oldAnswer, period: .month), "a month POST answered with a week fails")
        }
        XCTAssertEqual(WeeklySummaryLogic.tabs(month: nil), [.week], "month GET failed")
        let month = summary("READY", period: "MONTH")
        XCTAssertEqual(WeeklySummaryLogic.tabs(month: month), [.week, .month])
        XCTAssertEqual(WeeklySummaryLogic.tabs(month: summary("READY", period: "month")), [.week, .month])
        XCTAssertTrue(WeeklySummaryLogic.matches(month, period: .month))
        XCTAssertTrue(WeeklySummaryLogic.matches(summary("READY"), period: .week), "the week of an API without #1619")
        XCTAssertFalse(WeeklySummaryLogic.matches(nil, period: .week))
    }

    func testDotOverWeekAndMonth() {
        func dot(_ week: String?, _ month: String?, available: Bool = true) -> Bool {
            WeeklySummaryLogic.showsDot(week: summary(week, available: available),
                                        month: summary(month, available: available, period: "MONTH"))
        }
        XCTAssertTrue(dot("NONE", "READY"), "last week not opened")
        XCTAssertTrue(dot("READY", "NONE"), "last month not opened")
        XCTAssertTrue(dot("NO_ORDERS", "NONE"))
        XCTAssertTrue(dot("NONE", "NONE"))
        XCTAssertFalse(dot("READY", "READY"), "both opened")
        XCTAssertFalse(dot("NO_ORDERS", "NO_ORDERS"))
        XCTAssertFalse(dot("NONE", "NONE", available: false), "no AI on the server")
        XCTAssertTrue(WeeklySummaryLogic.showsDot(week: summary("NONE"), month: nil), "month GET failed: the week still counts")
        XCTAssertFalse(WeeklySummaryLogic.showsDot(week: nil, month: nil))
        XCTAssertTrue(WeeklySummaryLogic.showsButton(week: summary("READY"), month: nil))
        XCTAssertTrue(WeeklySummaryLogic.showsButton(week: nil, month: summary("READY", period: "MONTH")))
        XCTAssertFalse(WeeklySummaryLogic.showsButton(week: summary("NONE", available: false),
                                                      month: summary("NONE", available: false, period: "MONTH")))
    }

    func testOpensOnMonthOnlyWhenTheMonthIsNotOpened() {
        func tab(_ week: String?, _ month: String?) -> WeeklySummaryPeriod {
            WeeklySummaryLogic.initialTab(week: summary(week), month: summary(month, period: "MONTH"))
        }
        XCTAssertEqual(tab("READY", "NONE"), .month)
        XCTAssertEqual(tab("NONE", "NONE"), .month, "both new: the month first")
        XCTAssertEqual(tab("NONE", "READY"), .week)
        XCTAssertEqual(tab("READY", "READY"), .week)
        XCTAssertEqual(tab("READY", "NO_ORDERS"), .week)
        XCTAssertEqual(WeeklySummaryLogic.initialTab(week: summary("NONE"), month: nil), .week)
    }

    func testMonthLabelSubtitleAndFooter() throws {
        XCTAssertEqual(WeeklySummaryLogic.monthLabel("2026-11-01", locale: vi, timeZone: shop), "Tháng 11 năm 2026")
        XCTAssertEqual(WeeklySummaryLogic.monthLabel("2026-11-01", locale: en, timeZone: shop), "November 2026")
        XCTAssertEqual(WeeklySummaryLogic.monthLabel("oops", locale: vi, timeZone: shop), "oops")
        let data = try decode(Self.monthJSON)
        XCTAssertEqual(WeeklySummaryLogic.periodLabel(data, period: .month, locale: vi, timeZone: shop), "Tháng 11 năm 2026")
        XCTAssertEqual(WeeklySummaryLogic.subtitle(data, wholeShop: "Cả shop", locale: vi, timeZone: shop, period: .month),
                       "Cả shop · Tháng 11 năm 2026")
        XCTAssertEqual(WeeklySummaryLogic.periodLabel(nil, period: .month, locale: vi, timeZone: shop), "")
        // The week tab keeps its days
        let week = try decode(Self.readyJSON)
        XCTAssertEqual(WeeklySummaryLogic.periodLabel(week, period: .week, locale: vi, timeZone: shop), "T2 09/11 – CN 15/11")
        // 03:05 UTC is 10:05 in Vietnam; the next one on the 1st of next month (`nextStart`)
        let parts = try XCTUnwrap(WeeklySummaryLogic.writtenParts(data, locale: vi, timeZone: shop))
        XCTAssertEqual(parts.written, "T4 09/12 10:05")
        XCTAssertEqual(parts.next, "T3 01/12")
        // The month label is a shop month whatever the phone zone
        let saved = NSTimeZone.default
        defer { NSTimeZone.default = saved }
        for id in ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"] {
            NSTimeZone.default = TimeZone(identifier: id)!
            XCTAssertEqual(WeeklySummaryLogic.monthLabel("2026-11-01", locale: vi), "Tháng 11 năm 2026", id)
            XCTAssertEqual(WeeklySummaryLogic.monthLabel("2026-11-30", locale: en), "November 2026", id)
        }
    }

    func testLastYearRowOnlyWithLastYear() throws {
        let data = try decode(Self.monthJSON)
        let row = try XCTUnwrap(WeeklySummaryLogic.lastYear(data.summary?.numbers))
        XCTAssertEqual(row.orderValue, WeeklySummaryChange(text: "▲20%", good: true))
        XCTAssertEqual(row.newOrders, WeeklySummaryChange(text: "▼6%", good: false))
        XCTAssertNil(WeeklySummaryLogic.lastYear(try decode(Self.readyJSON).summary?.numbers), "the week: no row")
        let noLastYear = WeeklySummaryData.Numbers(revenue: nil, branches: nil, orders: nil, rentals: nil, products: nil, customers: nil)
        XCTAssertNil(WeeklySummaryLogic.lastYear(noLastYear), "no orders in the same month last year: no row")
        XCTAssertNil(WeeklySummaryLogic.lastYear(nil))
    }

    /// #1618 (owner): the ✦ pops with a quarter turn and rests; the loop ends where a 4-point star looks like the start
    func testSparkleTwinkleLoopsWithoutAJump() {
        let t = WeeklySummaryTwinkle.self
        XCTAssertEqual(t.keyTimes.count, t.scales.count)
        XCTAssertEqual(t.keyTimes.count, t.turns.count)
        XCTAssertEqual(t.keyTimes.first, 0)
        XCTAssertEqual(t.keyTimes.last, 1)
        XCTAssertEqual(t.scales.first, 1)
        XCTAssertEqual(t.scales.last, 1)
        XCTAssertEqual(t.turns.last ?? 0, Double.pi / 2, accuracy: 0.0001, "a quarter turn: ✦ looks the same")
        XCTAssertGreaterThan(t.scales.max() ?? 0, 1)
        XCTAssertTrue(t.runs(reduceMotion: false))
        XCTAssertFalse(t.runs(reduceMotion: true))
    }
}
