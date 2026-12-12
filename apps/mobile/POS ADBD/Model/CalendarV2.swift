//
//  CalendarV2.swift
//  POS ADBD
//
//  Redesigned calendar (#374): month marks from GET /api/calendar/orders/count (`byDate`, `lateReturns`) and the
//  day list from GET /api/calendar/orders/by-date. Days are `yyyy-MM-dd` keys in the device time zone.
//

import Foundation

// MARK: - API models

/// Hand-overs (RESERVED by pickup plan) and returns (PICKUPED by return plan) of one day
struct CalendarDayCount: Equatable {
    let pickups: Int
    let returns: Int
}

/// `data` of GET /api/calendar/orders/count?month&year&timeZone
struct CalendarMonthCounts: Decodable, Equatable {
    let byDate: [String: CalendarDayCount]
    let lateReturns: Int

    enum CodingKeys: String, CodingKey { case byDate, lateReturns }

    private struct RawDay: Decodable {
        let pickups: Int?
        let returns: Int?
    }

    init(byDate: [String: CalendarDayCount], lateReturns: Int) {
        self.byDate = byDate
        self.lateReturns = lateReturns
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let raw = ((try? c.decodeIfPresent([String: RawDay].self, forKey: .byDate)) ?? nil) ?? [:]
        byDate = raw.mapValues { CalendarDayCount(pickups: $0.pickups ?? 0, returns: $0.returns ?? 0) }
        lateReturns = ((try? c.decodeIfPresent(Int.self, forKey: .lateReturns)) ?? nil) ?? 0
    }
}

struct CalendarMonthCountsResponse: Decodable {
    let success: Bool
    let code: String?
    let message: String?
    let error: String?
    let data: CalendarMonthCounts?
}

/// One order of GET /api/calendar/orders/by-date
struct CalendarDayOrder: Decodable, Equatable {
    struct Item: Decodable, Equatable {
        let productName: String?
        let quantity: Int?
        /// #1740: the item note (size, alterations) for the "N món" box
        var notes: String? = nil
    }

    let id: Int
    let orderNumber: String
    let customerName: String?
    let status: String?
    let orderType: String?
    let totalAmount: Double
    let orderItems: [Item]
    /// Balances and the stored late fee (#389); nil on an older API
    let amountDue: Double?
    let refundDue: Double?
    let lateFee: Double?
    /// #496: the row's date lines; nil when the API left them out
    let createdAt: Date?
    let pickupPlanAt: Date?
    let returnPlanAt: Date?
    /// #893: "Sẵn sàng giao" on a hand-over row; nil on an older API (treated as not prepared)
    var isReadyToDeliver: Bool? = nil
    /// #938: days past the return day, sent by outlet-operations `overdueReturns` (by-date leaves it out)
    var lateDays: Int? = nil
    /// #1740: the real hand-over time ("✓ Đã giao", "↗ 07/12/26 09:15"); by-date sends it
    var pickedUpAt: Date? = nil
    /// #1752: the items came back (#1744 "Nhận đồ, trả sau"); by-date sends it, nil when not received or on an older API
    var itemsReceivedAt: Date? = nil

    enum CodingKeys: String, CodingKey {
        case id, orderNumber, customerName, status, orderType, totalAmount, orderItems, amountDue, refundDue, lateFee
        case createdAt, pickupPlanAt, returnPlanAt, isReadyToDeliver, lateDays, items, pickedUpAt, itemsReceivedAt
    }

    /// outlet-operations rows name their items `items: [{ name, quantity }]` (#938)
    private struct OperationsItem: Decodable {
        let name: String?
        let quantity: Int?
        let notes: String?
    }

    init(id: Int, orderNumber: String, customerName: String?, status: String?, orderType: String?,
         totalAmount: Double, orderItems: [Item], amountDue: Double? = nil, refundDue: Double? = nil,
         lateFee: Double? = nil, createdAt: Date? = nil, pickupPlanAt: Date? = nil, returnPlanAt: Date? = nil) {
        self.createdAt = createdAt
        self.pickupPlanAt = pickupPlanAt
        self.returnPlanAt = returnPlanAt
        self.amountDue = amountDue
        self.refundDue = refundDue
        self.lateFee = lateFee
        self.id = id
        self.orderNumber = orderNumber
        self.customerName = customerName
        self.status = status
        self.orderType = orderType
        self.totalAmount = totalAmount
        self.orderItems = orderItems
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        orderNumber = ((try? c.decodeIfPresent(String.self, forKey: .orderNumber)) ?? nil) ?? ""
        customerName = (try? c.decodeIfPresent(String.self, forKey: .customerName)) ?? nil
        status = (try? c.decodeIfPresent(String.self, forKey: .status)) ?? nil
        orderType = (try? c.decodeIfPresent(String.self, forKey: .orderType)) ?? nil
        totalAmount = ((try? c.decodeIfPresent(Double.self, forKey: .totalAmount)) ?? nil) ?? 0
        let operationsItems = ((try? c.decodeIfPresent([OperationsItem].self, forKey: .items)) ?? nil) ?? []
        orderItems = ((try? c.decodeIfPresent([Item].self, forKey: .orderItems)) ?? nil)
            ?? operationsItems.map { Item(productName: $0.name, quantity: $0.quantity, notes: $0.notes) }
        amountDue = (try? c.decodeIfPresent(Double.self, forKey: .amountDue)) ?? nil
        refundDue = (try? c.decodeIfPresent(Double.self, forKey: .refundDue)) ?? nil
        lateFee = (try? c.decodeIfPresent(Double.self, forKey: .lateFee)) ?? nil
        createdAt = (try? c.decodeIfPresent(Date.self, forKey: .createdAt)) ?? nil
        pickupPlanAt = (try? c.decodeIfPresent(Date.self, forKey: .pickupPlanAt)) ?? nil
        returnPlanAt = (try? c.decodeIfPresent(Date.self, forKey: .returnPlanAt)) ?? nil
        isReadyToDeliver = (try? c.decodeIfPresent(Bool.self, forKey: .isReadyToDeliver)) ?? nil
        lateDays = (try? c.decodeIfPresent(Int.self, forKey: .lateDays)) ?? nil
        pickedUpAt = (try? c.decodeIfPresent(Date.self, forKey: .pickedUpAt)) ?? nil
        itemsReceivedAt = (try? c.decodeIfPresent(Date.self, forKey: .itemsReceivedAt)) ?? nil
    }
}

/// #938: the rentals still out past their return day, `data.overdueReturns.orders` of GET /api/analytics/outlet-operations
/// (the web calendar's `useLateReturns`). Shown under today's returns.
struct CalendarLateReturns: Decodable {
    let orders: [CalendarDayOrder]

    private enum CodingKeys: String, CodingKey { case overdueReturns }
    private struct Group: Decodable { let orders: [CalendarDayOrder]? }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        orders = ((try? c.decodeIfPresent(Group.self, forKey: .overdueReturns)) ?? nil)?.orders ?? []
    }
}

struct CalendarDayOrdersResponse: Decodable {
    struct DataBody: Decodable {
        let orders: [CalendarDayOrder]

        enum CodingKeys: String, CodingKey { case orders }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            orders = ((try? c.decodeIfPresent([CalendarDayOrder].self, forKey: .orders)) ?? nil) ?? []
        }
    }

    let success: Bool
    let code: String?
    let message: String?
    let error: String?
    let data: DataBody?
}

// MARK: - Pure logic (unit tested)

/// Marks of one day cell
struct CalendarDayMarks: Equatable {
    var handOver = false
    var returning = false
    var lateReturn = false

    static let none = CalendarDayMarks()
}

struct CalendarCell: Equatable {
    let key: String
    let day: Int
    let inMonth: Bool
    let isToday: Bool
}

enum CalendarRowKind: Equatable {
    case handOver, takeBack
}

/// Note under a day row's total (board Lich, #390)
enum CalendarNote: Equatable {
    /// "Trễ N ngày", plus " · phí X" when a fee is stored
    case late(days: Int, fee: Double?)
    case refund(Double)
    case due(Double)
    case none
}

struct CalendarDayRow: Equatable {
    let kind: CalendarRowKind
    var order: CalendarDayOrder
    /// Days past the planned day (0 for today or later)
    let lateDays: Int
}

/// #1740: the right side of a day row: the Giao đồ / Nhận trả button, "✓ Đã giao" / "✓ Đã trả", or the old tag
enum CalendarRowState: Equatable {
    case action(RowQuickAction)
    case handedOver
    case returned
    case tag
}

/// #1740: the chips under the day header
enum CalendarDayFilter: CaseIterable, Equatable {
    case all, handOver, takeBack, notPrepared
}

enum CalendarV2Logic {
    static func gregorian(_ timeZone: TimeZone = Date.shopTimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    /// `yyyy-MM-dd`
    static func key(year: Int, month: Int, day: Int) -> String {
        String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// (year, month, day) of a key; nil when it is not `yyyy-MM-dd`
    static func parts(of key: String) -> (year: Int, month: Int, day: Int)? {
        let pieces = key.split(separator: "-").compactMap { Int($0) }
        guard pieces.count == 3 else { return nil }
        return (pieces[0], pieces[1], pieces[2])
    }

    /// Number of days in a month (no time zone involved)
    static func daysInMonth(year: Int, month: Int) -> Int {
        let calendar = gregorian(TimeZone(identifier: "UTC")!)
        let date = calendar.date(from: DateComponents(year: year, month: month, day: 1))!
        return calendar.range(of: .day, in: .month, for: date)?.count ?? 30
    }

    /// Key `days` after `key` (negative goes back), on the civil calendar
    static func shift(_ key: String, days: Int) -> String {
        guard let p = parts(of: key) else { return key }
        let calendar = gregorian(TimeZone(identifier: "UTC")!)
        let date = calendar.date(from: DateComponents(year: p.year, month: p.month, day: p.day))!
        let moved = calendar.date(byAdding: .day, value: days, to: date)!
        let c = calendar.dateComponents([.year, .month, .day], from: moved)
        return CalendarV2Logic.key(year: c.year!, month: c.month!, day: c.day!)
    }

    /// Whole days from `from` to `to` (both keys)
    static func days(from: String, to: String) -> Int {
        guard let a = parts(of: from), let b = parts(of: to) else { return 0 }
        let calendar = gregorian(TimeZone(identifier: "UTC")!)
        let d1 = calendar.date(from: DateComponents(year: a.year, month: a.month, day: a.day))!
        let d2 = calendar.date(from: DateComponents(year: b.year, month: b.month, day: b.day))!
        return calendar.dateComponents([.day], from: d1, to: d2).day ?? 0
    }

    /// Month grid, weeks starting on Monday, whole weeks only (35 or 42 cells, 28 for a February that fits)
    static func monthGrid(year: Int, month: Int, todayKey: String) -> [CalendarCell] {
        let first = key(year: year, month: month, day: 1)
        let calendar = gregorian(TimeZone(identifier: "UTC")!)
        let firstDate = calendar.date(from: DateComponents(year: year, month: month, day: 1))!
        // weekday: 1 = Sunday … 7 = Saturday → Monday-first offset 0…6
        let weekday = calendar.component(.weekday, from: firstDate)
        let leading = (weekday + 5) % 7
        let count = daysInMonth(year: year, month: month)
        let total = Int((Double(leading + count) / 7).rounded(.up)) * 7

        return (0..<total).map { index in
            let cellKey = shift(first, days: index - leading)
            let p = parts(of: cellKey)!
            let inMonth = p.year == year && p.month == month
            return CalendarCell(key: cellKey, day: p.day, inMonth: inMonth, isToday: cellKey == todayKey)
        }
    }

    /// Dot for hand-overs; ring for returns due today or later; red square for returns due before today
    /// (those rentals are still out, so they are late)
    static func marks(for key: String, counts: CalendarMonthCounts?, todayKey: String) -> CalendarDayMarks {
        guard let day = counts?.byDate[key] else { return .none }
        let isPast = key < todayKey
        return CalendarDayMarks(handOver: day.pickups > 0,
                                returning: day.returns > 0 && !isPast,
                                lateReturn: day.returns > 0 && isPast)
    }

    /// Days a hand-over or return planned on `dayKey` is late on `todayKey`
    static func lateDays(dayKey: String, todayKey: String) -> Int {
        max(0, days(from: dayKey, to: todayKey))
    }

    /// Hand-overs first, then returns, in the API order. #938: on today, then the late returns (`late`, rentals still out
    /// past their return day) not listed yet, each with its own days late, as the web calendar; other days ignore `late`.
    static func rows(dayKey: String, todayKey: String, pickups: [CalendarDayOrder],
                     returns: [CalendarDayOrder], late lateReturns: [CalendarDayOrder] = [],
                     timeZone: TimeZone = Date.shopTimeZone) -> [CalendarDayRow] {
        let late = lateDays(dayKey: dayKey, todayKey: todayKey)
        // #1752: a rental whose items came back (#1744) is never late
        var rows = pickups.map { CalendarDayRow(kind: .handOver, order: $0, lateDays: late) }
            + returns.map { CalendarDayRow(kind: .takeBack, order: $0, lateDays: isItemsReceived($0) ? 0 : late) }
        guard dayKey == todayKey else { return rows }
        var seen = Set(rows.map(\.order.id))
        for order in lateReturns where seen.insert(order.id).inserted {
            let days = isItemsReceived(order) ? 0 : order.lateDays
                ?? order.returnPlanAt.map { lateDays(dayKey: DayFormatter.key($0, timeZone: timeZone), todayKey: todayKey) } ?? 0
            rows.append(CalendarDayRow(kind: .takeBack, order: order, lateDays: days))
        }
        return rows
    }

    /// #1752: items back, money still to settle (#1744): a PICKUPED rental with `itemsReceivedAt` (same rule as
    /// `OrdersHomeLogic.lateDays` and the web `isItemsReceived`)
    static func isItemsReceived(_ order: CalendarDayOrder) -> Bool {
        order.status?.uppercased() == "PICKUPED" && order.itemsReceivedAt != nil
    }

    /// #1752: the settle button of a received row says "Thu tiền" while the customer still pays, else "Hoàn tiền"
    static func settleCollects(_ row: CalendarDayRow) -> Bool {
        (row.order.amountDue ?? 0) > 0
    }

    /// Owner rule (#893): only a late order gets a note ("Trễ N ngày", plus the stored fee unless money is hidden).
    /// Never "còn thu" or a refund note; other rows show just the total.
    static func note(_ row: CalendarDayRow, hidesMoney: Bool) -> CalendarNote {
        guard row.lateDays > 0 else { return .none }
        let fee = row.order.lateFee.flatMap { $0 > 0 && !hidesMoney ? $0 : nil }
        return .late(days: row.lateDays, fee: fee)
    }

    /// #1740: a sale or a cancelled order keeps the tag; a RENT row shows the button while its task is open, then
    /// "✓ Đã giao" / "✓ Đã trả" (an older API without `status` keeps the tag)
    static func rowState(_ row: CalendarDayRow) -> CalendarRowState {
        if row.order.orderType?.uppercased() == "SALE" { return .tag }
        switch (row.kind, row.order.status?.uppercased()) {
        case (.handOver, "RESERVED"): return .action(.handOver)
        case (.handOver, "PICKUPED"), (.handOver, "RETURNED"), (.handOver, "COMPLETED"): return .handedOver
        case (.takeBack, "PICKUPED"): return isItemsReceived(row.order) ? .action(.settle) : .action(.takeReturn) // #1752
        case (.takeBack, "RETURNED"), (.takeBack, "COMPLETED"): return .returned
        default: return .tag
        }
    }

    /// Cancelled (or finished) orders: no ready chip, not "Chưa soạn đồ"
    static func isClosed(_ row: CalendarDayRow) -> Bool {
        ["CANCELLED", "RETURNED", "COMPLETED", "PICKUPED"].contains(row.order.status?.uppercased() ?? "")
    }

    /// "Chưa soạn đồ": a hand-over still to do whose items are not prepared
    static func isNotPrepared(_ row: CalendarDayRow) -> Bool {
        row.kind == .handOver && !isClosed(row) && row.order.isReadyToDeliver != true
    }

    static func matches(_ row: CalendarDayRow, _ filter: CalendarDayFilter) -> Bool {
        switch filter {
        case .all: return true
        case .handOver: return row.kind == .handOver
        case .takeBack: return row.kind == .takeBack
        case .notPrepared: return isNotPrepared(row)
        }
    }

    static func filter(_ rows: [CalendarDayRow], by filter: CalendarDayFilter) -> [CalendarDayRow] {
        rows.filter { matches($0, filter) }
    }

    /// The number on each chip, in `CalendarDayFilter.allCases` order
    static func filterCounts(_ rows: [CalendarDayRow]) -> [CalendarDayFilter: Int] {
        Dictionary(uniqueKeysWithValues: CalendarDayFilter.allCases.map { f in (f, rows.filter { matches($0, f) }.count) })
    }

    /// #1740: the Monday-first week holding `key` (7 keys)
    static func weekKeys(of key: String) -> [String] {
        guard let p = parts(of: key) else { return [] }
        let calendar = gregorian(TimeZone(identifier: "UTC")!)
        let date = calendar.date(from: DateComponents(year: p.year, month: p.month, day: p.day))!
        let back = (calendar.component(.weekday, from: date) + 5) % 7 // 1 = Sunday … 7 = Saturday → Monday 0
        let monday = shift(key, days: -back)
        return (0..<7).map { shift(monday, days: $0) }
    }

    /// #1740: the collapsed calendar: one week, every day tappable (days of the next month too)
    static func weekGrid(selectedKey: String, todayKey: String) -> [CalendarCell] {
        weekKeys(of: selectedKey).compactMap { key in
            guard let p = parts(of: key) else { return nil }
            return CalendarCell(key: key, day: p.day, inMonth: true, isToday: key == todayKey)
        }
    }

    /// #1740: "T2 07 – CN 13/12/2026"; "T2 29/12 – CN 04/01/2027" when the week spans two months
    static func weekTitle(selectedKey: String, weekdays: [String]) -> String {
        let keys = weekKeys(of: selectedKey)
        guard let first = keys.first.flatMap(parts(of:)), let last = keys.last.flatMap(parts(of:)), weekdays.count == 7 else {
            return selectedKey
        }
        let start: String
        if first.year != last.year {
            start = String(format: "%@ %02d/%02d/%04d", weekdays[0], first.day, first.month, first.year)
        } else if first.month != last.month {
            start = String(format: "%@ %02d/%02d", weekdays[0], first.day, first.month)
        } else {
            start = String(format: "%@ %02d", weekdays[0], first.day)
        }
        let end = String(format: "%@ %02d/%02d/%04d", weekdays[6], last.day, last.month, last.year)
        return start + " – " + end
    }

    /// Day selected when a month opens: today in its own month, else the first day
    static func defaultSelection(year: Int, month: Int, todayKey: String) -> String {
        if let t = parts(of: todayKey), t.year == year, t.month == month { return todayKey }
        return CalendarV2Logic.key(year: year, month: month, day: 1)
    }

    /// (year, month) moved by `delta` months
    static func addMonths(year: Int, month: Int, delta: Int) -> (year: Int, month: Int) {
        let index = year * 12 + (month - 1) + delta
        return (index / 12, index % 12 + 1)
    }

    /// Right side of the day header: "2 trễ · giao 3 · trả 2" ("N trễ" on today only)
    static func headerSummary(isToday: Bool, lateReturns: Int, pickups: Int, returns: Int)
        -> (late: String?, rest: String) {
        let late = isToday && lateReturns > 0 ? String(format: "calendar.v2.lateCount".localized(), lateReturns) : nil
        let rest = String(format: "calendar.v2.dayCounts".localized(), pickups, returns)
        return (late, rest)
    }
}
