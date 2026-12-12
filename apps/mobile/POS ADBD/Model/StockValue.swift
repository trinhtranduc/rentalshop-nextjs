//
//  StockValue.swift
//  POS ADBD
//
//  #1745 Vốn hàng: GET /api/analytics/stock-value. Products, units, cost total (cost × units) and the money earned
//  from rentals that were handed over, from the shop's start. Owner (whole shop or one branch) and branch manager
//  (own branch); staff never see it (same as the cost price). #1756: the screen is Cài đặt › Quản lý › Sản phẩm, and
//  product detail no longer shows a Vốn hàng box.
//

import Foundation

struct StockValueSummary: Codable, Equatable {
    var productCount: Int = 0
    var unitCount: Int = 0
    /// Σ cost × units of the products that have a cost
    var costTotal: Double = 0
    var missingCostCount: Int = 0
    var rentEarned: Double = 0
}

struct StockValueItem: Codable, Equatable {
    var id: Int
    var name: String
    var image: String?
    var category: String?
    var units: Int = 0
    /// nil = no cost entered
    var costPrice: Double?
    var costTotal: Double?
    var rentEarned: Double = 0
}

struct StockValuePage: Codable, Equatable {
    var summary: StockValueSummary
    var items: [StockValueItem]
    var page: Int = 1
    var limit: Int = 50
    var total: Int = 0
    var totalPages: Int = 1
}

struct APIStockValueResponse: Codable {
    let success: Bool
    let code: String?
    let message: String?
    let data: StockValuePage?
    let error: String?
}

/// Pure rules, unit tested
enum StockValueLogic {
    static let pageSize = 50

    /// The Cài đặt › Quản lý row: owner and branch manager only
    static func isVisible(role: Role?) -> Bool {
        role == .merchant || role == .outletAdmin
    }

    /// Branch picker on the screen: an owner with two or more active branches (same rule as the Home header)
    static func canPickBranch(role: Role?, activeCount: Int) -> Bool {
        CurrentOutletLogic.canSwitch(role: role, activeCount: activeCount)
    }

    static func parameters(outletId: Int?, page: Int, limit: Int = pageSize) -> [String: Any] {
        var params: [String: Any] = ["page": page, "limit": limit]
        if let outletId { params["outletIds"] = String(outletId) }
        return params
    }

    // MARK: Texts

    /// #1756 "Số mẫu" tile: "30 mẫu", with "849 cái" under it
    static func productsTile(_ summary: StockValueSummary) -> (value: String, note: String) {
        (String(format: "stockValue.products".localized(), summary.productCount),
         String(format: "products.calendar.qty".localized(), summary.unitCount))
    }

    /// Every listed product lacks a cost: the total is "—" and the screen shows how to enter one
    static func lacksEveryCost(_ summary: StockValueSummary) -> Bool {
        summary.productCount > 0 && summary.missingCostCount >= summary.productCount
    }

    static func costTotalText(_ summary: StockValueSummary) -> String {
        lacksEveryCost(summary) ? "—" : MoneyFormatter.format(summary.costTotal)
    }

    /// #1756 The orange chip of the Tổng vốn tile, "n mẫu chưa có giá vốn", when some (not all) products lack a cost.
    /// When none has a cost the value is "—" and the notice under the tiles says how to enter one.
    static func missingChip(_ summary: StockValueSummary) -> OverviewTileChip? {
        guard summary.missingCostCount > 0, !lacksEveryCost(summary) else { return nil }
        return OverviewTileChip(tone: .warn, key: "stockValue.missingChip", count: summary.missingCostCount)
    }

    static func rowSubtitle(_ item: StockValueItem) -> (text: String, missing: Bool) {
        guard let cost = item.costPrice else {
            return (String(format: "stockValue.row.noCost".localized(), item.units), true)
        }
        return (String(format: "stockValue.row.units".localized(), item.units, MoneyFormatter.format(cost)), false)
    }

    static func rowCost(_ item: StockValueItem) -> String {
        item.costTotal.map { MoneyFormatter.format($0) } ?? "—"
    }

    static func rowEarned(_ item: StockValueItem) -> String {
        String(format: "stockValue.row.earned".localized(), MoneyFormatter.format(item.rentEarned))
    }

    /// Next page to ask for, or nil when every row is loaded
    static func nextPage(loaded: Int, page: StockValuePage) -> Int? {
        loaded < page.total && page.page < page.totalPages ? page.page + 1 : nil
    }
}
