//
//  RentedOrderEdit.swift
//  POS ADBD
//
//  #1762 "Sửa đơn đang thuê": the rules of editing a rental that is out (RENT, PICKUPED), as pure functions. The cart
//  screen, the date picker and the Nhận trả sheet read them; `EditRentedOrderTests` covers them. Days are Vietnam civil
//  days (`Date.shopTimeZone`), never the phone's.
//

import Foundation

extension Cart {
    /// The cart edits a rental that is out
    var isRentedEdit: Bool { RentedOrderEdit.isRented(self) }
}

enum RentedOrderEdit {
    /// RENT order loaded for edit while PICKUPED
    static func isRented(_ cart: Cart) -> Bool {
        cart.isEditMode && cart.orderType == .rent && cart.editOriginal?.status == .pickuped
    }

    /// The pickup day is the start of the range, grey and untappable (calendar and date row)
    static func pickupLocked(_ cart: Cart) -> Bool { isRented(cart) }

    /// "Cọc trả trước" is grey, has no pencil and does not react to taps; the save sends the loaded amount
    static func depositLocked(_ cart: Cart) -> Bool { isRented(cart) }

    /// Q3: points were used on the order. A customer change would give them back, although the discount was given
    static func customerLocked(_ cart: Cart) -> Bool {
        isRented(cart) && (cart.editOriginal?.loyaltyPointsRedeemed ?? 0) > 0
    }

    /// First return day that may be picked, as a `yyyy-MM-dd` key: the later of today and the pickup day (Vietnam days)
    static func floorKey(pickup: Date, now: Date = Date(), timeZone: TimeZone = Date.shopTimeZone) -> String {
        max(DayFormatter.key(pickup, timeZone: timeZone), DayFormatter.key(now, timeZone: timeZone))
    }

    /// Whether a day of the calendar may be picked as the return day. `devicePick` is the phone-zone midnight FSCalendar gives
    /// (`devicePickFromShopDay` of the day shown), so it is turned into the same civil day in the shop zone first.
    static func canPickReturn(_ devicePick: Date, pickup: Date, now: Date = Date(), timeZone: TimeZone = Date.shopTimeZone) -> Bool {
        DayFormatter.key(devicePick.shopDayFromDevicePick(), timeZone: timeZone) >= floorKey(pickup: pickup, now: now, timeZone: timeZone)
    }

    /// The return instant (last second of its shop day) for a tapped day; nil when it is the day the order already has, so
    /// the stored instant stays (a late order keeps its past return day when only items or prices change)
    static func newReturn(devicePick: Date, current: Date?, timeZone: TimeZone = Date.shopTimeZone) -> Date? {
        let day = devicePick.shopDayFromDevicePick()
        if let current, DayFormatter.key(current, timeZone: timeZone) == DayFormatter.key(day, timeZone: timeZone) { return nil }
        return day.endOfShopDay()
    }

    /// A return day newly picked before the floor. The picker does not offer one; this is the net at save time. The return
    /// day the order was loaded with is never "new", even when it is already past.
    static func returnDayInvalid(_ cart: Cart, now: Date = Date(), timeZone: TimeZone = Date.shopTimeZone) -> Bool {
        guard isRented(cart), let pickup = cart.pickupPlanAt, let returnAt = cart.returnPlanAt else { return false }
        if let loaded = cart.editOriginal?.returnPlanAt,
           DayFormatter.key(loaded, timeZone: timeZone) == DayFormatter.key(returnAt, timeZone: timeZone) { return false }
        return DayFormatter.key(returnAt, timeZone: timeZone) < floorKey(pickup: pickup, now: now, timeZone: timeZone)
    }

    /// Q4: where the cart checks stock for an order that is out: the start of the later of today and the pickup day, to the
    /// return day (the end of today at least, for a late order)
    static func availabilityWindow(pickup: Date, returnPlan: Date, now: Date = Date(),
                                   timeZone: TimeZone = Date.shopTimeZone) -> (start: Date, end: Date) {
        let start = (DayFormatter.key(pickup, timeZone: timeZone) >= DayFormatter.key(now, timeZone: timeZone) ? pickup : now).startOfShopDay()
        return (start, max(returnPlan, start.endOfShopDay()))
    }

    /// "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" under the money of Nhận trả, for whoever may edit this order
    static func showsReturnEditLink(canEdit: Bool, orderType: OrderType, status: OrderStatus) -> Bool {
        canEdit && orderType == .rent && status == .pickuped
    }
}
