//
//  ScheduleConflict.swift
//  POS ADBD
//
//  #518 "Cho tạo đơn khi trùng lịch" (boards CD-trung-lich, GH-trung-bat, GH-trung-tat): the shop setting and the
//  cart lines that are booked out for the chosen dates. Day math is in Vietnam civil days, like the API check
//  (`apps/api/lib/schedule-conflict.ts`): a line is short on a day when stock − units other rentals hold that day
//  is less than the quantity asked for.
//

import Foundation

/// One cart line the chosen dates cannot cover
struct CartScheduleConflict: Equatable {
    let productId: Int
    let productName: String
    /// Units missing on the worst day
    let shortBy: Int
    /// Vietnam civil days (`yyyy-MM-dd`) on which the line is short, ascending
    let dayKeys: [String]
    /// Orders that hold the item on those days, as shown in the app ("482113", "0057")
    let orderNumbers: [String]
}

/// Another rental of the same product (from batch availability `conflicts`)
struct ScheduleBooking: Equatable {
    let orderNumber: String?
    let quantity: Int
    let pickup: Date
    let returnDate: Date
}

enum ScheduleConflictLogic {
    static var timeZone: TimeZone { Date.shopTimeZone }

    /// The shop setting; a merchant cached before #518 (field missing) reads ON, the old behaviour
    static func allowsOverlap(_ merchant: Merchant?) -> Bool {
        merchant?.allowOverlappingOrders ?? true
    }

    /// Only the shop owner changes the setting (the API also refuses other roles)
    static func canEditSetting(role: Role?) -> Bool {
        role == .merchant
    }

    /// What "Tạo đơn" does with the current conflicts
    enum CtaState: Equatable {
        /// No conflict (or a sale): as before
        case normal
        /// Setting ON: the confirm sheet warns and its button reads "Vẫn tạo đơn"
        case warnBeforeCreate
        /// Setting OFF: "Tạo đơn" is disabled with a notice
        case blocked
    }

    static func ctaState(isRent: Bool, conflicts: [CartScheduleConflict], allowOverlap: Bool) -> CtaState {
        guard isRent, !conflicts.isEmpty else { return .normal }
        return allowOverlap ? .warnBeforeCreate : .blocked
    }

    /// Civil day keys from the start day to the end day, inclusive (a same-day rental is one day)
    static func dayKeys(from start: Date, to end: Date, timeZone: TimeZone = ScheduleConflictLogic.timeZone) -> [String] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        var day = calendar.startOfDay(for: start)
        let last = calendar.startOfDay(for: max(start, end))
        var keys: [String] = []
        // 400 days is far beyond any rental; it only guards against a broken date
        while day <= last && keys.count < 400 {
            keys.append(DayFormatter.key(day, timeZone: timeZone))
            guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            day = next
        }
        return keys
    }

    /// Days of the window that other bookings hold and on which `stock` minus those bookings is below `requested`.
    /// A day no other order holds is never a conflict (same rule as the API: shops that keep stock at 0 are not blocked).
    /// Without a stock figure, `available` (units free for the whole window) decides for every day, but only when
    /// other orders hold the product (`heldByOthers`, defaulting to "some booking was read").
    static func conflict(productId: Int, productName: String, requested: Int, stock: Int?, available: Int?,
                         bookings: [ScheduleBooking], pickup: Date, returnDate: Date,
                         heldByOthers: Bool? = nil,
                         timeZone: TimeZone = ScheduleConflictLogic.timeZone) -> CartScheduleConflict? {
        guard requested > 0 else { return nil }
        guard heldByOthers ?? !bookings.isEmpty else { return nil }
        let window = dayKeys(from: pickup, to: returnDate, timeZone: timeZone)
        guard !window.isEmpty else { return nil }
        let held = bookings.map { (booking: $0, days: Set(dayKeys(from: $0.pickup, to: $0.returnDate, timeZone: timeZone))) }

        var shortDays: [String] = []
        var worst = 0
        if let stock {
            for key in window {
                let booked = held.filter { $0.days.contains(key) }.reduce(0) { $0 + max(0, $1.booking.quantity) }
                let free = max(0, stock - booked)
                if booked > 0 && free < requested {
                    shortDays.append(key)
                    worst = max(worst, requested - free)
                }
            }
        } else if let available, available < requested {
            shortDays = window
            worst = requested - max(0, available)
        }
        guard !shortDays.isEmpty else { return nil }

        let short = Set(shortDays)
        var numbers: [String] = []
        for entry in held where !entry.days.isDisjoint(with: short) {
            guard let raw = entry.booking.orderNumber?.trimmingCharacters(in: .whitespaces), !raw.isEmpty else { continue }
            let number = OrdersHomeLogic.shortNumber(raw)
            if !numbers.contains(number) { numbers.append(number) }
        }
        return CartScheduleConflict(productId: productId, productName: productName, shortBy: worst,
                                    dayKeys: shortDays, orderNumbers: numbers)
    }

    /// The conflict of one batch availability result (the call the cart already makes); nil when it fits
    static func conflict(from result: BatchProductAvailabilityResult, productName: String?, pickup: Date, returnDate: Date,
                         timeZone: TimeZone = ScheduleConflictLogic.timeZone) -> CartScheduleConflict? {
        let outlet = result.availabilityByOutlet?.first
        let available = outlet?.effectivelyAvailable ?? result.totalAvailableStock
        // Same "fits" rule as the cart's availability tag: nothing to explain
        if result.isAvailable, let available, available >= result.requestedQuantity { return nil }
        let bookings: [ScheduleBooking] = (outlet?.conflicts ?? []).compactMap { conflict in
            guard let pickup = conflict.pickupDate.flatMap(ISOInstant.parse),
                  let back = conflict.returnDate.flatMap(ISOInstant.parse) else { return nil }
            return ScheduleBooking(orderNumber: conflict.orderNumber, quantity: conflict.quantity ?? 0, pickup: pickup, returnDate: back)
        }
        let name = (productName?.isEmpty == false ? productName : result.productName) ?? ""
        return conflict(productId: result.productId, productName: name, requested: result.requestedQuantity,
                        stock: outlet?.stock ?? result.totalStock, available: available, bookings: bookings,
                        pickup: pickup, returnDate: returnDate,
                        heldByOthers: !(outlet?.conflicts ?? []).isEmpty, timeZone: timeZone)
    }

    // MARK: Texts

    /// "03/10/26", "03/10/26–05/10/26" (#888 dd/mm/yy: first and last day)
    static func dayRange(_ keys: [String]) -> String {
        func dmy(_ key: String) -> String? {
            let bits = key.split(separator: "-")
            guard bits.count == 3, let year = Int(bits[0]) else { return nil }
            return "\(bits[2])/\(bits[1])/" + String(format: "%02d", year % 100)
        }
        guard let firstKey = keys.first, let first = dmy(firstKey) else { return "" }
        guard let lastKey = keys.last, lastKey != firstKey, let last = dmy(lastKey) else { return first }
        return "\(first)–\(last)"
    }

    /// "#482113, #0057"
    static func orderList(_ numbers: [String]) -> String {
        numbers.map { "#" + $0 }.joined(separator: ", ")
    }

    /// Red tag on the cart line (#684): "Hết hàng ngày 03/10" or "Hết hàng từ 03/10 → 05/10"; a tap opens Lịch trống
    /// on [focusDay]. The orders are on that screen, not on the tag
    static func tagText(_ conflict: CartScheduleConflict) -> String {
        guard let first = conflict.dayKeys.first, let last = conflict.dayKeys.last else { return "" }
        if first == last { return String(format: "cart.overlap.tagOneDay".localized(), dayRange([first])) }
        return String(format: "cart.overlap.tagRange".localized(), dayRange([first]), dayRange([last]))
    }

    /// The day Lịch trống opens on from the tag: the first clashing day
    static func focusDay(_ conflict: CartScheduleConflict) -> String? {
        conflict.dayKeys.first
    }

    /// Line of the orange "Trùng lịch" block: "Vest đen slim fit thiếu 1 bộ ngày 03–05/10 (đã thuê ở #482113)."
    static func warningLine(_ conflict: CartScheduleConflict) -> String {
        let range = dayRange(conflict.dayKeys)
        if conflict.orderNumbers.isEmpty {
            return String(format: "cart.overlap.line.noOrders".localized(), conflict.productName, conflict.shortBy, range)
        }
        return String(format: "cart.overlap.line".localized(), conflict.productName, conflict.shortBy, range,
                      orderList(conflict.orderNumbers))
    }
}

/// The #518 setting cached on the signed-in user (login / profile payload), changed by the shop owner in Cài đặt
enum OverlapSetting {
    /// ON unless the cached merchant says OFF
    static var isAllowed: Bool { ScheduleConflictLogic.allowsOverlap(User.account()?.merchant) }

    /// A toggle save is on its way: a profile refresh must not overwrite the optimistic value
    static var saving = false
    private static var lastRefresh: Date?

    /// Writes the value into the cached user
    static func store(_ allowed: Bool) {
        guard let user = User.account(), user.merchant != nil else { return }
        guard user.merchant?.allowOverlappingOrders != allowed else { return }
        user.merchant?.allowOverlappingOrders = allowed
        User.save(user: user)
    }

    /// Reads the shop's current value (GET /api/users/profile), at most once a minute unless forced, so staff see
    /// a change the owner made after they signed in. Completion runs on the main queue with the value in effect.
    static func refresh(force: Bool = false, completion: ((Bool) -> Void)? = nil) {
        if !force, let lastRefresh, Date().timeIntervalSince(lastRefresh) < 60 {
            completion?(isAllowed)
            return
        }
        lastRefresh = Date()
        TabsV2APIService.shared.allowOverlappingOrders { allowed, _ in
            DispatchQueue.main.async {
                if let allowed, !saving { store(allowed) }
                completion?(isAllowed)
            }
        }
    }
}

// MARK: - Order settings (#1698)

/// The answer of GET / PUT /api/settings/orders. A missing key or a wrong type is off, like the API.
struct OrderSettings: Decodable, Equatable {
    var allowPastDates: Bool
    /// #1706 "Hiện đủ số điện thoại ở danh sách đơn": off = order rows show the masked phone
    var showFullPhone: Bool

    enum CodingKeys: String, CodingKey { case allowPastDates, showFullPhone }

    init(allowPastDates: Bool = false, showFullPhone: Bool = false) {
        self.allowPastDates = allowPastDates
        self.showFullPhone = showFullPhone
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        allowPastDates = ((try? c.decodeIfPresent(Bool.self, forKey: .allowPastDates)) ?? nil) ?? false
        showFullPhone = ((try? c.decodeIfPresent(Bool.self, forKey: .showFullPhone)) ?? nil) ?? false
    }
}

enum OrderSettingsLogic {
    /// Only the shop owner changes the order settings (the API answers 403 to every other role)
    static func canEdit(role: Role?) -> Bool { role == .merchant }

    /// Cài đặt › "Đơn hàng": every role that has a shop opens it (the others see the switches dimmed). ADMIN has no shop.
    static func showsRow(role: Role?) -> Bool { role != nil && role != .admin }

    /// A switch is live for the owner while no save is on its way
    static func switchEnabled(role: Role?, saving: Bool) -> Bool { canEdit(role: role) && !saving }

    static func body(allowPastDates: Bool) -> [String: Any] { ["allowPastDates": allowPastDates] }

    /// #1706: only the key that changes (the API writes only the keys it is sent)
    static func body(showFullPhone: Bool) -> [String: Any] { ["showFullPhone": showFullPhone] }
}

/// #1706 "Hiện đủ số điện thoại ở danh sách đơn", read with the same GET /api/settings/orders as `PastDatesSetting`.
/// Not read yet, a failed read and OFF all mean the masked phone (09xxxx099) in order rows.
enum RowPhoneSetting {
    /// nil until the shop's value was read
    private(set) static var cached: Bool?
    static var showsFull: Bool { cached ?? false }

    /// A toggle save is on its way: a read must not overwrite the optimistic value
    static var saving = false

    static func store(_ full: Bool) { cached = full }

    /// An answer of the API (`PastDatesSetting.apply`)
    static func apply(_ settings: OrderSettings) {
        guard !saving else { return }
        cached = settings.showFullPhone
    }

    /// Sign-out: the next shop reads its own value
    static func reset() {
        cached = nil
        saving = false
    }
}

/// "Cho chọn ngày quá khứ" read from GET /api/settings/orders. Kept in memory for this sign-in; not read yet, a failed
/// read and OFF all mean the #1685 rule (a new rental cannot start before today).
enum PastDatesSetting {
    /// nil until the shop's value was read
    private(set) static var cached: Bool?
    static var isAllowed: Bool { cached ?? false }

    /// A toggle save is on its way: a read must not overwrite the optimistic value
    static var saving = false
    private static var lastRefresh: Date?

    static func store(_ allowed: Bool) { cached = allowed }

    /// An answer of the API; nil (the read failed) changes nothing
    static func apply(_ settings: OrderSettings?) {
        guard let settings else { return }
        RowPhoneSetting.apply(settings) // #1706: the same answer carries the order-row phone switch
        guard !saving else { return }
        cached = settings.allowPastDates
    }

    /// Sign-out: the next shop reads its own value
    static func reset() {
        cached = nil
        saving = false
        lastRefresh = nil
    }

    /// Reads the shop's value, at most once a minute unless forced (the owner may change it on another device).
    /// A failed read is tried again at the next call. Completion runs on the main queue with the value in effect.
    static func refresh(force: Bool = false, completion: ((Bool) -> Void)? = nil) {
        guard let user = User.account(), user.merchant != nil, user.role != .admin else {
            completion?(isAllowed)
            return
        }
        if !force, let lastRefresh, Date().timeIntervalSince(lastRefresh) < 60 {
            completion?(isAllowed)
            return
        }
        lastRefresh = Date()
        TabsV2APIService.shared.orderSettings { settings, _ in
            DispatchQueue.main.async {
                if settings == nil { lastRefresh = nil }
                apply(settings)
                completion?(isAllowed)
            }
        }
    }
}

// MARK: - Public shop page price (#1710)

/// "Cách tính giá" of the public shop page (`merchant.publicPriceMode`). nil = the owner has not chosen: the page as before.
/// `allCases` is the order of the rows on the settings screen.
enum PublicPriceMode: String, CaseIterable {
    /// "Theo lần": one price per rental
    case perRental = "FIXED"
    /// "Theo ngày": the customer picks the days, price = the product's per-day price × days
    case perDay = "DAILY"
    /// "Theo block ngày": the customer picks the days, the price comes from the product's day-block table
    case block = "BLOCK"
}

/// The shop's public-page price settings: "Hiện giá trên trang shop" and "Cách tính giá"
struct PublicPriceSettings: Equatable {
    var showPublicPrice: Bool
    var mode: PublicPriceMode?

    init(showPublicPrice: Bool = true, mode: PublicPriceMode? = nil) {
        self.showPublicPrice = showPublicPrice
        self.mode = mode
    }
}

/// The shop object of GET /api/users/profile (`merchant`) or of the PUT /api/settings/merchant answer.
/// Like the API: `showPublicPrice` missing or not a boolean = on; `publicPriceMode` other than exactly FIXED / DAILY / BLOCK = not chosen.
struct PublicPriceShop: Decodable, Equatable {
    let showPublicPrice: Bool?
    let publicPriceMode: String?

    enum CodingKeys: String, CodingKey { case showPublicPrice, publicPriceMode }

    init(showPublicPrice: Bool? = nil, publicPriceMode: String? = nil) {
        self.showPublicPrice = showPublicPrice
        self.publicPriceMode = publicPriceMode
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        showPublicPrice = (try? c.decodeIfPresent(Bool.self, forKey: .showPublicPrice)) ?? nil
        publicPriceMode = (try? c.decodeIfPresent(String.self, forKey: .publicPriceMode)) ?? nil
    }

    var settings: PublicPriceSettings {
        PublicPriceSettings(showPublicPrice: showPublicPrice ?? true,
                            mode: publicPriceMode.flatMap { PublicPriceMode(rawValue: $0) })
    }
}

/// GET /api/users/profile: only the shop part this screen needs; nil without a shop (ADMIN)
struct PublicPriceProfile: Decodable {
    let merchant: PublicPriceShop?
    var settings: PublicPriceSettings? { merchant?.settings }
}

enum PublicPriceSettingsLogic {
    /// Only the shop owner changes them (the API also lets ADMIN, who has no shop in the app)
    static func canEdit(role: Role?) -> Bool { role == .merchant }

    /// Cài đặt › "Trang công khai": every role that has a shop opens it; the others see the controls dimmed
    static func showsRow(role: Role?) -> Bool { role != nil && role != .admin }

    /// A control is live for the owner while no save is on its way
    static func controlEnabled(role: Role?, saving: Bool) -> Bool { canEdit(role: role) && !saving }

    /// "Cách tính giá" shows only while prices are shown on the page
    static func showsModeChoice(_ settings: PublicPriceSettings) -> Bool { settings.showPublicPrice }

    /// Only the key that changes (the API keeps the other shop settings)
    static func body(showPublicPrice: Bool) -> [String: Any] { ["showPublicPrice": showPublicPrice] }
    static func body(mode: PublicPriceMode) -> [String: Any] { ["publicPriceMode": mode.rawValue] }

    /// Footer under the choice: always "no price of this kind = Liên hệ", plus "not chosen = as before" while none is chosen
    static func footerKeys(mode: PublicPriceMode?) -> [String] {
        var keys = ["settings.v2.publicPage.mode.footer"]
        if mode == nil { keys.append("settings.v2.publicPage.mode.unset") }
        return keys
    }
}

/// The shop's public-page price settings, read from GET /api/users/profile and kept in memory for this sign-in.
/// nil until read: the product detail shows no "Trang shop đang hiện" line.
enum PublicPriceSetting {
    private(set) static var cached: PublicPriceSettings?

    /// A save is on its way: a read must not overwrite the optimistic value
    static var saving = false
    private static var lastRefresh: Date?

    static func store(_ settings: PublicPriceSettings) { cached = settings }

    /// An answer of the API; nil (the read failed) changes nothing
    static func apply(_ settings: PublicPriceSettings?) {
        guard let settings, !saving else { return }
        cached = settings
    }

    /// Sign-out: the next shop reads its own value
    static func reset() {
        cached = nil
        saving = false
        lastRefresh = nil
    }

    /// Reads the shop's values, at most once a minute unless forced (the owner may change them on the web).
    /// Completion runs on the main queue with the values in effect (nil while still unknown).
    static func refresh(force: Bool = false, completion: ((PublicPriceSettings?) -> Void)? = nil) {
        guard let user = User.account(), user.merchant != nil, user.role != .admin else {
            completion?(cached)
            return
        }
        if !force, let lastRefresh, Date().timeIntervalSince(lastRefresh) < 60 {
            completion?(cached)
            return
        }
        lastRefresh = Date()
        TabsV2APIService.shared.publicPriceSettings { settings, _ in
            DispatchQueue.main.async {
                if settings == nil { lastRefresh = nil }
                apply(settings)
                completion?(cached)
            }
        }
    }
}

/// #1856: a sale may only take the units that rentals already booked for today or later do not need. The API answers
/// `saleAvailable` (batch availability with `forSale`), or nothing when no rental holds the product; it refuses an
/// over-sale with 409 `ORDER_SCHEDULE_CONFLICT`, whatever the overlap setting is.
enum SaleReservationLogic {
    /// The number the sale line's pill shows: `saleAvailable` when a rental holds the product, else today's stock
    static func available(saleAvailable: Int?, todayAvailable: Int) -> Int {
        saleAvailable ?? todayAvailable
    }

    /// Products whose units over all their sale lines exceed what is left for a sale. A rent cart is never limited.
    /// Editing a sale (`saved` = its units by product), like the API: only a COMPLETED sale, and only a product raised
    /// above what the saved sale has (`limits` already count the sale's own units as free).
    static func blockedProductIds(items: [(productId: Int, quantity: Int)], limits: [Int: Int], isRent: Bool,
                                  saved: [Int: Int]? = nil, savedStatus: OrderStatus? = nil) -> Set<Int> {
        guard !isRent else { return [] }
        if saved != nil && savedStatus != .completed { return [] }
        var asked: [Int: Int] = [:]
        for item in items { asked[item.productId, default: 0] += item.quantity }
        return Set(asked.compactMap { productId, units in
            guard let limit = limits[productId], units > limit else { return nil }
            if let saved, units <= saved[productId, default: 0] { return nil }
            return productId
        })
    }

    /// "Tạo đơn" / "Lưu" on a sale: locked while a line takes units a rental needs
    static func ctaState(isRent: Bool, blocked: Set<Int>) -> ScheduleConflictLogic.CtaState {
        !isRent && !blocked.isEmpty ? .blocked : .normal
    }

    /// A refused create or save of a sale shows the sale sentence instead of the rental one
    static func showsSaleNotice(isRent: Bool, apiCode: String?) -> Bool {
        !isRent && apiCode == APIErrorCode.orderScheduleConflict.rawValue
    }
}
