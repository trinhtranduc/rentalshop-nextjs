//
//  StockValueLogicTests.swift
//  POS ADBDTests
//
//  #1745 Vốn hàng: who sees it, the query, the texts of the summary, the rows and the product detail box.
//  Example shop (mockup): 3 products · 17 units · cost 38.000.000 (1 missing) · earned 34.000.000.
//

import XCTest
@testable import POS_ADBD

final class StockValueLogicTests: XCTestCase {
    private let summary = StockValueSummary(productCount: 3, unitCount: 17, costTotal: 38_000_000, missingCostCount: 1, rentEarned: 34_000_000)
    private let dress = StockValueItem(id: 11, name: "Váy cưới trắng đuôi dài", image: nil, category: "Váy cưới", units: 2,
                                       costPrice: 15_000_000, costTotal: 30_000_000, rentEarned: 18_000_000)
    private let vest = StockValueItem(id: 13, name: "Vest nam xanh than", image: nil, category: "Vest", units: 5,
                                      costPrice: nil, costTotal: nil, rentEarned: 4_000_000)

    func testOwnerAndBranchManagerOnly() {
        XCTAssertTrue(StockValueLogic.isVisible(role: .merchant))
        XCTAssertTrue(StockValueLogic.isVisible(role: .outletAdmin))
        XCTAssertFalse(StockValueLogic.isVisible(role: .outletStaff))
        XCTAssertFalse(StockValueLogic.isVisible(role: .outletInventory))
        XCTAssertFalse(StockValueLogic.isVisible(role: nil))
        XCTAssertTrue(StockValueLogic.canPickBranch(role: .merchant, activeCount: 2))
        XCTAssertFalse(StockValueLogic.canPickBranch(role: .merchant, activeCount: 1))
        XCTAssertFalse(StockValueLogic.canPickBranch(role: .outletAdmin, activeCount: 3))
    }

    func testParameters() {
        let all = StockValueLogic.parameters(outletId: nil, productId: nil, page: 1)
        XCTAssertEqual(all["page"] as? Int, 1)
        XCTAssertEqual(all["limit"] as? Int, 50)
        XCTAssertNil(all["outletIds"])
        XCTAssertNil(all["productId"])
        let one = StockValueLogic.parameters(outletId: 2, productId: 11, page: 1, limit: 1)
        XCTAssertEqual(one["outletIds"] as? String, "2")
        XCTAssertEqual(one["productId"] as? Int, 11)
        XCTAssertEqual(one["limit"] as? Int, 1)
    }

    func testDetailBoxFollowsTheStockLine() {
        var product = Product()
        product.outletStock = [ProductOutletStock(outletId: 2, stock: 2, renting: 1, available: 1)]
        // Merchant: its working branch when the product has a row there (as ProductStock.counts), else the whole shop
        XCTAssertEqual(StockValueLogic.detailOutletId(role: .merchant, workingOutletId: 2, product: product), 2)
        XCTAssertNil(StockValueLogic.detailOutletId(role: .merchant, workingOutletId: 4, product: product))
        XCTAssertNil(StockValueLogic.detailOutletId(role: .merchant, workingOutletId: nil, product: product))
        // Outlet users: the API scopes them
        XCTAssertNil(StockValueLogic.detailOutletId(role: .outletAdmin, workingOutletId: 2, product: product))
    }

    func testSummaryTexts() {
        // #1756 tiles: "Sản phẩm" = "3 mẫu" over "17 cái"; Tổng vốn with the orange chip "1 mẫu chưa có giá vốn"
        let products = StockValueLogic.productsTile(summary)
        XCTAssertEqual(products.value, String(format: "stockValue.products".localized(), 3))
        XCTAssertEqual(products.note, String(format: "products.calendar.qty".localized(), 17))
        XCTAssertNotEqual("stockValue.products".localized(), "stockValue.products", "the key is in Localizable.strings")
        XCTAssertNotEqual("stockValue.missingChip".localized(), "stockValue.missingChip", "the key is in Localizable.strings")
        XCTAssertEqual(StockValueLogic.costTotalText(summary), MoneyFormatter.format(38_000_000))
        XCTAssertEqual(StockValueLogic.missingChip(summary), OverviewTileChip(tone: .warn, key: "stockValue.missingChip", count: 1))
        XCTAssertEqual(StockValueLogic.missingChip(summary)?.text, String(format: "stockValue.missingChip".localized(), 1))
        XCTAssertFalse(StockValueLogic.lacksEveryCost(summary))

        let full = StockValueSummary(productCount: 2, unitCount: 12, costTotal: 38_000_000, missingCostCount: 0, rentEarned: 30_000_000)
        XCTAssertNil(StockValueLogic.missingChip(full))

        // No product has a cost: "—", no chip, the box that says how to enter one
        let none = StockValueSummary(productCount: 2, unitCount: 7, costTotal: 0, missingCostCount: 2, rentEarned: 7_500_000)
        XCTAssertTrue(StockValueLogic.lacksEveryCost(none))
        XCTAssertEqual(StockValueLogic.costTotalText(none), "—")
        XCTAssertNil(StockValueLogic.missingChip(none))

        // An empty shop is not "every cost missing"
        XCTAssertFalse(StockValueLogic.lacksEveryCost(StockValueSummary()))
    }

    func testRowTexts() {
        let withCost = StockValueLogic.rowSubtitle(dress)
        XCTAssertEqual(withCost.text, String(format: "stockValue.row.units".localized(), 2, MoneyFormatter.format(15_000_000)))
        XCTAssertFalse(withCost.missing)
        XCTAssertEqual(StockValueLogic.rowCost(dress), MoneyFormatter.format(30_000_000))
        XCTAssertEqual(StockValueLogic.rowEarned(dress), String(format: "stockValue.row.earned".localized(), MoneyFormatter.format(18_000_000)))

        let noCost = StockValueLogic.rowSubtitle(vest)
        XCTAssertEqual(noCost.text, String(format: "stockValue.row.noCost".localized(), 5))
        XCTAssertTrue(noCost.missing)
        XCTAssertEqual(StockValueLogic.rowCost(vest), "—")
    }

    func testDetailBoxTexts() {
        let cost = StockValueLogic.detailCost(dress)
        XCTAssertEqual(cost.detail, String(format: "stockValue.row.units".localized(), 2, MoneyFormatter.format(15_000_000)))
        XCTAssertEqual(cost.value, MoneyFormatter.format(30_000_000))
        XCTAssertFalse(cost.missing)
        let missing = StockValueLogic.detailCost(vest)
        XCTAssertNil(missing.detail)
        XCTAssertEqual(missing.value, "stockValue.detail.noCost".localized())
        XCTAssertTrue(missing.missing)
    }

    func testPaging() {
        let first = StockValuePage(summary: summary, items: [], page: 1, limit: 50, total: 120, totalPages: 3)
        XCTAssertEqual(StockValueLogic.nextPage(loaded: 50, page: first), 2)
        let last = StockValuePage(summary: summary, items: [], page: 3, limit: 50, total: 120, totalPages: 3)
        XCTAssertNil(StockValueLogic.nextPage(loaded: 120, page: last))
    }

    func testDecodesTheApiAnswer() throws {
        let json = """
        {"success":true,"code":"STOCK_VALUE_SUCCESS","data":{"summary":{"productCount":3,"unitCount":17,"costTotal":38000000,
        "missingCostCount":1,"rentEarned":34000000},"items":[{"id":13,"name":"Vest nam xanh than","image":null,"category":"Vest",
        "units":5,"costPrice":null,"costTotal":null,"rentEarned":4000000}],"page":1,"limit":50,"total":3,"totalPages":1}}
        """
        let decoded = try JSONDecoder().decode(APIStockValueResponse.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.data?.summary, summary)
        XCTAssertEqual(decoded.data?.items.first, vest)
    }

    func testEveryKeyIsTranslated() {
        for key in ["settings.v2.stockValue", "stockValue.title", "stockValue.allBranches", "stockValue.count", "stockValue.costTotal",
                    "stockValue.missingCost", "stockValue.earned", "stockValue.earned.note", "stockValue.noCost.title",
                    "stockValue.noCost.body", "stockValue.list.products", "stockValue.list.money", "stockValue.row.units",
                    "stockValue.row.noCost", "stockValue.row.earned", "stockValue.detail.noCost", "stockValue.detail.note",
                    "stockValue.empty", "stockValue.error"] {
            XCTAssertNotEqual(key.localized(), key, key)
        }
    }
}
