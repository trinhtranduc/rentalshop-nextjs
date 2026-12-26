//
//  ProductVariants.swift
//  POS ADBD
//
//  #1305 child products (sản phẩm con / loại). Pure rules of the product list, the "Chọn loại" sheet, the product form's
//  "Sản phẩm con" block, the loại screen and the detail. No UIKit here; the screens read these and the unit tests cover them.
//  Everything is behind the `productVariants` flag (off = the screens as they were). A main product is the first loại of
//  `GET /api/products?grouped=1` with `group { id, name, variants[] }`; a plain product has no `group`.
//

import Foundation

// MARK: - A main product and its loại

extension Notification.Name {
    /// A loại was deleted on its screen: the list reloads and an open product page closes (its first loại may be gone)
    static let productVariantsDidChange = Notification.Name("productVariantsDidChange")
}

enum ProductVariants {
    /// Spec rule 6
    static let maxNameLength = 40
    static let maxVariants = 50

    static var isOn: Bool { FeatureFlags.shared.isOn(.productVariants) }

    /// A row of the grouped list that stands for a main product (the flag is the caller's business)
    static func isMain(_ product: Product) -> Bool { product.group != nil }

    /// One loại of a main product (a row of `group.variants`, or of a flat list)
    static func isVariant(_ product: Product) -> Bool { product.groupId != nil }

    static func variants(of product: Product) -> [Product] { product.group?.variants ?? [] }

    static func id(_ product: Product) -> Int { product.id ?? product.product_id }

    static func ids(of product: Product) -> [Int] {
        let list = variants(of: product)
        return list.isEmpty ? [id(product)] : list.map(id)
    }

    /// The name a screen shows for the row: the main name of a group ("Áo dài cưới đỏ"), else the product's own
    static func displayName(_ product: Product) -> String {
        product.group.map { $0.name.isEmpty ? (product.name ?? "") : $0.name } ?? (product.name ?? "")
    }

    /// "S" of "Áo dài cưới đỏ · S"; a plain product shows its name
    static func variantLabel(_ product: Product) -> String {
        let own = product.variantName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return own.isEmpty ? (product.name ?? "") : own
    }

    // MARK: Stock

    /// Units in the shop (or at `outletId`) and out on rent, read from the loại's own numbers. A loại without `renting` (the
    /// group endpoint sends only the branch rows) is summed from its branch rows.
    static func counts(_ variant: Product, outletId: Int?) -> ProductStockCounts {
        if outletId == nil, variant.renting == nil, variant.available == nil, let rows = variant.outletStock, !rows.isEmpty {
            let stock = rows.reduce(0) { $0 + ($1.stock ?? 0) }
            let rented = rows.reduce(0) { $0 + ($1.renting ?? max(0, ($1.stock ?? 0) - ($1.available ?? ($1.stock ?? 0)))) }
            return ProductStockCounts(total: stock, rented: rented, free: max(0, stock - rented))
        }
        return ProductStock.counts(variant, outletId: outletId)
    }

    /// "Còn x/y hôm nay": x = today's free units of all loại, y = their units (spec rule 7, 17)
    static func todayTotals(_ product: Product, outletId: Int? = nil) -> (free: Int, total: Int) {
        let list = variants(of: product)
        guard !list.isEmpty else {
            return (ProductStock.freeToday(product), ProductStock.counts(product, outletId: outletId).total)
        }
        return (list.reduce(0) { $0 + ProductStock.freeToday($1) }, list.reduce(0) { $0 + counts($1, outletId: outletId).total })
    }

    /// Units of the main product's loại in the cart (rule 17: the row's count)
    static func cartCount(of product: Product, in items: [CartItem]) -> Int {
        let wanted = Set(ids(of: product))
        return items.filter { wanted.contains($0.productId) }.reduce(0) { $0 + $1.quantity }
    }

    // MARK: Words

    /// "3 loại"
    static func countLabel(_ count: Int) -> String {
        PluralText.format("products.variants.count", count: count, count)
    }

    /// "Còn 5/8 hôm nay"; "Hết hôm nay" when nothing is free
    static func todayLabel(free: Int, total: Int) -> String {
        free > 0 ? String(format: "products.variants.freeToday".localized(), free, total) : "products.stock.noneToday".localized()
    }

    /// "Sản phẩm con (3)"
    static func sectionTitle(_ count: Int) -> String {
        String(format: "products.variants.titleCount".localized(), count)
    }

    // MARK: Price (spec rule 5)

    /// Which loại the main product's price is read from, and whether the price says "từ": the shared price comes from a loại
    /// without "Giá riêng"; when every loại has its own price, the lowest one is shown with "từ".
    static func priceSource(_ product: Product) -> (product: Product, isFrom: Bool) {
        let list = variants(of: product)
        guard !list.isEmpty else { return (product, false) }
        if let shared = list.first(where: { $0.ownPrice != true }) { return (shared, false) }
        let lowest = list.min { (ProductRowLogic.price($0)?.main ?? .greatestFiniteMagnitude) < (ProductRowLogic.price($1)?.main ?? .greatestFiniteMagnitude) }
        return (lowest ?? product, true)
    }

    // MARK: Barcode

    /// The loại (or plain product) whose barcode equals the scanned code, looking inside the groups of a grouped list
    static func exactBarcode(_ code: String, in products: [Product]) -> Product? {
        let wanted = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !wanted.isEmpty else { return nil }
        let rows = products.flatMap { variants(of: $0).isEmpty ? [$0] : variants(of: $0) }
        return BarcodeMatch.exact(wanted, in: rows)
    }
}

// MARK: - "Chọn loại" sheet (spec rule 18)

enum VariantPickLogic {
    /// Most one loại can take: its free units, or 99 where the shop allows overlapping orders (and while the count is unknown)
    static let looseMaximum = 99

    static func maximum(free: Int?, overlapAllowed: Bool) -> Int {
        if overlapAllowed { return looseMaximum }
        guard let free else { return looseMaximum }
        return max(0, free)
    }

    /// A loại with nothing free is dimmed, unless the shop allows overlapping orders
    static func isDimmed(free: Int?, overlapAllowed: Bool) -> Bool {
        guard let free else { return false }
        return free <= 0 && !overlapAllowed
    }

    static func total(_ quantities: [Int: Int]) -> Int { quantities.values.reduce(0, +) }

    /// "Thêm vào giỏ · 3 món"
    static func buttonTitle(total: Int) -> String {
        PluralText.format("products.variants.addToCart", count: total, total)
    }

    /// Free units of each loại from one batch-availability answer (the branch in use, else the product total)
    static func free(from results: [BatchProductAvailabilityResult]) -> [Int: Int] {
        var out: [Int: Int] = [:]
        for result in results {
            out[result.productId] = max(0, result.availabilityByOutlet?.first?.effectivelyAvailable ?? result.totalAvailableStock ?? 0)
        }
        return out
    }
}

// MARK: - The product form's "Sản phẩm con" block (spec rules 21, 22)

/// One loại in the form. `id == nil` is not saved yet; `isExisting` is the first loại of a plain product, which is the product
/// being edited (it keeps its id, stock, barcode and orders, rule 10).
struct VariantDraft {
    var id: Int?
    var name: String
    /// Units at the branch in use (single-branch view); the loại screen edits every branch
    var quantity: Int
    var barcode: String
    var ownPrice: Bool
    var ownPerRental: Double?
    var ownPerDay: Double?
    var isExisting: Bool
    var renting: Int
    /// The loại as saved (nil for a new one), to see what changed
    var saved: Product?
    /// Branch stock typed on the loại screen (nil = not touched)
    var branchStock: [OutletStockItem]?

    init(id: Int? = nil, name: String = "", quantity: Int = 1, barcode: String = "", ownPrice: Bool = false,
         ownPerRental: Double? = nil, ownPerDay: Double? = nil, isExisting: Bool = false, renting: Int = 0,
         saved: Product? = nil, branchStock: [OutletStockItem]? = nil) {
        self.id = id
        self.name = name
        self.quantity = quantity
        self.barcode = barcode
        self.ownPrice = ownPrice
        self.ownPerRental = ownPerRental
        self.ownPerDay = ownPerDay
        self.isExisting = isExisting
        self.renting = renting
        self.saved = saved
        self.branchStock = branchStock
    }

    /// A saved loại as the form opens it
    init(variant: Product, outletId: Int?) {
        let counts = ProductVariants.counts(variant, outletId: outletId)
        self.init(id: ProductVariants.id(variant), name: ProductVariants.variantLabel(variant), quantity: counts.total,
                  barcode: variant.barcode ?? "", ownPrice: variant.ownPrice == true,
                  ownPerRental: ProductPricing.perRental(variant), ownPerDay: ProductPricing.perDay(variant),
                  isExisting: false, renting: counts.rented, saved: variant)
    }

    /// The plain product being edited, as the first loại ("Loại đầu tiên = sản phẩm đang có")
    init(existing product: Product, quantity: Int, renting: Int) {
        self.init(id: ProductVariants.id(product), name: "", quantity: quantity, barcode: product.barcode ?? "",
                  isExisting: true, renting: renting, saved: product)
    }

    var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    var isSaved: Bool { id != nil && !isExisting }
}

enum VariantNameIssue: Equatable {
    case required, duplicate, limit

    /// The API's error code for the same case (the same words as the server)
    var code: String {
        switch self {
        case .required: return "PRODUCT_VARIANT_NAME_REQUIRED"
        case .duplicate: return "PRODUCT_VARIANT_NAME_DUPLICATE"
        case .limit: return "PRODUCT_VARIANT_LIMIT"
        }
    }

    var message: String { code.localized() }
}

enum VariantFormLogic {
    /// "+ Thêm loại" on a product without loại: the product being edited becomes the first loại and one new loại follows
    /// (an edit of a plain product), or two empty loại start a new product's block
    static func startDrafts(existing: Product?, quantity: Int, renting: Int) -> [VariantDraft] {
        if let existing, !ProductVariants.isVariant(existing) {
            return [VariantDraft(existing: existing, quantity: quantity, renting: renting), VariantDraft()]
        }
        return [VariantDraft(quantity: max(1, quantity)), VariantDraft()]
    }

    /// The main Số lượng is the sum of the loại and cannot be typed (rule 21)
    static func total(_ drafts: [VariantDraft]) -> Int { drafts.reduce(0) { $0 + max(0, $1.quantity) } }

    static func isQuantityLocked(_ drafts: [VariantDraft]) -> Bool { !drafts.isEmpty }

    /// ✕ only on a loại that is not saved and is not the product being edited (rule 21)
    static func canRemove(_ draft: VariantDraft) -> Bool { draft.id == nil && !draft.isExisting }

    /// The band "Loại đầu tiên = sản phẩm đang có": a plain product with a quantity gets its first loại (rule 21)
    static func showsFirstNote(_ drafts: [VariantDraft]) -> Bool { drafts.first?.isExisting == true }

    /// Rule 6, same order as the API's `checkVariantNames`: empty or over 40 characters, then more than 50, then a name
    /// used twice (case-insensitive). nil = fine.
    static func nameIssue(_ drafts: [VariantDraft]) -> VariantNameIssue? {
        for draft in drafts where draft.trimmedName.isEmpty || draft.trimmedName.count > ProductVariants.maxNameLength {
            return .required
        }
        if drafts.count > ProductVariants.maxVariants { return .limit }
        var seen = Set<String>()
        for draft in drafts where !seen.insert(draft.trimmedName.lowercased()).inserted { return .duplicate }
        return nil
    }

    /// The loại to send with "+ Thêm loại" saved on an existing product: the new rows (not the product being edited, not saved)
    static func newRows(_ drafts: [VariantDraft]) -> [VariantDraft] {
        drafts.filter { $0.id == nil && !$0.isExisting }
    }

    /// Saved loại whose quantity at the branch in use changed on the form (or whose branch stock the loại screen set)
    static func stockChanged(_ drafts: [VariantDraft], outletId: Int?) -> [VariantDraft] {
        drafts.filter { draft in
            guard draft.isSaved, let saved = draft.saved else { return false }
            if draft.branchStock != nil { return true }
            return draft.quantity != ProductVariants.counts(saved, outletId: outletId).total
        }
    }

    /// Saved loại whose barcode or price was edited on the loại screen
    static func detailsChanged(_ drafts: [VariantDraft]) -> [VariantDraft] {
        drafts.filter { draft in
            guard draft.isSaved, let saved = draft.saved else { return false }
            return draft.barcode != (saved.barcode ?? "") || draft.ownPrice != (saved.ownPrice == true)
                || (draft.ownPrice && (draft.ownPerRental != ProductPricing.perRental(saved) || draft.ownPerDay != ProductPricing.perDay(saved)))
        }
    }

    /// What the loại row says under its name: "Đang cho thuê 2 · còn trống 3" like the product form
    static func rowCaption(_ draft: VariantDraft) -> String? {
        guard draft.isSaved || draft.isExisting else { return nil }
        return String(format: "products.form.stockNote".localized(), draft.renting, max(0, draft.quantity - draft.renting))
    }

    /// The loại screen may not set a quantity under what is on rent (rule 8): the stepper's floor
    static func quantityFloor(_ draft: VariantDraft) -> Int { draft.renting }

    /// Only a role that sees prices sees "Giá riêng" (rule 25)
    static func showsOwnPrice(showsPrices: Bool) -> Bool { showsPrices }

    // MARK: Request bodies

    /// One loại of `POST /api/products` (`variants`) or `POST /api/products/{id}/variants`
    static func body(_ draft: VariantDraft, stock: [OutletStockItem], showsPrices: Bool) -> [String: Any] {
        var out: [String: Any] = ["variantName": draft.trimmedName, "outletStock": stock.map { $0.formObject }]
        let code = draft.barcode.trimmingCharacters(in: .whitespacesAndNewlines)
        if !code.isEmpty { out["barcode"] = code }
        if showsPrices, draft.ownPrice {
            out["ownPrice"] = true
            out["rentPrice"] = draft.ownPerRental ?? draft.ownPerDay ?? 0
        }
        return out
    }

    /// `POST /api/products/{id}/variants` for a plain product: the first loại's name goes in `variantName`
    static func addBody(drafts: [VariantDraft], stockFor: (VariantDraft) -> [OutletStockItem], showsPrices: Bool) -> [String: Any] {
        var out: [String: Any] = [:]
        if let first = drafts.first, first.isExisting { out["variantName"] = first.trimmedName }
        out["variants"] = newRows(drafts).map { body($0, stock: stockFor($0), showsPrices: showsPrices) }
        return out
    }

    /// "+ Thêm loại" removed a row: a block that is left with fewer than two new rows (nothing saved yet) is no block at all
    static func normalized(_ drafts: [VariantDraft]) -> [VariantDraft] {
        let hasSaved = drafts.contains { $0.isSaved }
        return (!hasSaved && drafts.count < 2) ? [] : drafts
    }

    /// `PUT /api/products/{id}` of one saved loại: what its row or its screen changed (stock at the branch in use or per
    /// branch, barcode, "Giá riêng" and its prices); nil = nothing to send. The name is never sent: the API keeps it.
    static func updateBody(_ draft: VariantDraft, outletId: Int?, showsPrices: Bool) -> [String: Any]? {
        guard draft.isSaved, let saved = draft.saved else { return nil }
        var out: [String: Any] = [:]
        if let rows = draft.branchStock {
            out["outletStock"] = rows.map { $0.formObject }
        } else if let outletId, draft.quantity != ProductVariants.counts(saved, outletId: outletId).total {
            out["outletStock"] = [OutletStockItem(outletId: outletId, stock: draft.quantity).formObject]
        }
        let code = draft.barcode.trimmingCharacters(in: .whitespacesAndNewlines)
        if code != (saved.barcode ?? "") && !code.isEmpty { out["barcode"] = code }
        if showsPrices {
            let was = saved.ownPrice == true
            let priceMoved = draft.ownPrice && (draft.ownPerRental != ProductPricing.perRental(saved) || draft.ownPerDay != ProductPricing.perDay(saved))
            if draft.ownPrice != was || priceMoved {
                out["ownPrice"] = draft.ownPrice
                if draft.ownPrice {
                    let options = ProductPricing.options(perRental: draft.ownPerRental, perDay: draft.ownPerDay, defaultMode: .perRental)
                    if let main = options.first(where: { $0.isDefault }) {
                        out["rentPrice"] = main.price
                        out["pricingOptions"] = options.map { $0.formDictionary }
                        out["pricingSchemaVersion"] = ProductPricingSchema.version
                    }
                }
            }
        }
        return out.isEmpty ? nil : out
    }

    /// The price part of `PUT /api/product-groups/{id}`, only when a price box changed; nil = leave the group price as it is.
    /// The API takes "Theo lần" and "Theo ngày" there (no day-block table).
    static func groupPrice(perRental: Double?, perDay: Double?, sale: Double?, cost: Double?,
                           original: (perRental: Double?, perDay: Double?, sale: Double?, cost: Double?)) -> [String: Any]? {
        let costChanged = cost != original.cost && !(cost == nil && original.cost == nil)
        guard perRental != original.perRental || perDay != original.perDay || sale != original.sale || costChanged else { return nil }
        var out: [String: Any] = [:]
        let options = ProductPricing.options(perRental: perRental, perDay: perDay, defaultMode: .perRental)
        if let main = options.first(where: { $0.isDefault }) {
            out["rentPrice"] = main.price
            out["pricingOptions"] = options.map { ["type": $0.type, "price": $0.price, "isDefault": $0.isDefault] as [String: Any] }
        }
        if sale != original.sale { out["salePrice"] = sale ?? 0 }
        if costChanged { out["costPrice"] = cost ?? 0 }
        return out.isEmpty ? nil : out
    }

    /// `PUT /api/product-groups/{id}`: only what the main form changed (the API writes it to every loại)
    static func groupBody(name: String, originalName: String, deposit: Double?, originalDeposit: Double?,
                          categoryId: Int?, originalCategoryId: Int?,
                          price: [String: Any]?) -> [String: Any] {
        var out: [String: Any] = [:]
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty, trimmed != originalName { out["name"] = trimmed }
        if let deposit, deposit != (originalDeposit ?? 0) { out["deposit"] = deposit }
        if let categoryId, categoryId != originalCategoryId { out["categoryId"] = categoryId }
        if let price { for (key, value) in price { out[key] = value } }
        return out
    }
}

// MARK: - Detail of a main product (spec rule 23)

/// The 7-day strip's chooser: "Tất cả" (the sum of the loại) or one loại
enum VariantStripChoice: Equatable {
    case all
    case variant(Int)

    /// The loại whose calendar is asked: all of them, or the chosen one
    static func ids(_ choice: VariantStripChoice, in product: Product) -> [Int] {
        switch choice {
        case .all: return ProductVariants.ids(of: product)
        case .variant(let id): return [id]
        }
    }

    /// Per-day free units of each asked loại, summed ("Tất cả" = sum); a missing day counts as 0
    static func sum(_ perVariant: [[String: Int]]) -> [String: Int] {
        var out: [String: Int] = [:]
        for days in perVariant { for (key, free) in days { out[key, default: 0] += free } }
        return out
    }
}
