package com.anyrent.pos.domain.products

import com.anyrent.pos.data.model.Product
import com.anyrent.pos.data.model.ProductGroup
import org.json.JSONArray
import org.json.JSONObject

/*
 * #1305 sản phẩm con (loại): pure rules of the list row, the "Chọn loại" sheet, the form block and the detail.
 * Same rules as iOS (spec rules 17 to 25). A loại is a full product (own id, barcode, stock per branch) that belongs
 * to a main product (`group`); the app shows them only while the `productVariants` flag is on.
 */
object ProductVariants {
    /** Spec rule 6: a loại name has at most 40 characters, and a main product at most 50 loại */
    const val NAME_MAX = 40
    const val MAX_PER_GROUP = 50

    /** Stock of a draft made before the form knew its branch; [resolveOutlet] puts it on the branch once known */
    const val UNSET_OUTLET = -1

    // ---- List and cart rows (rules 17, 18) ----

    /** A grouped list row that stands for a main product */
    fun isMain(product: Product): Boolean = product.group != null

    /** The loại a row stands for: the row's group, else the product itself */
    fun variantsOf(product: Product): List<Product> = product.group?.variants ?: listOf(product)

    /** "Áo dài cưới đỏ" for a main product row, the product's own name otherwise */
    fun displayName(product: Product): String = product.group?.name?.takeIf { it.isNotBlank() } ?: product.name

    /** The loại name of a loại of a group; its full name when it has none */
    fun variantLabel(variant: Product): String = variant.variantName?.takeIf { it.isNotBlank() } ?: variant.name

    /** Units of this row in the cart: every loại of a main product counts */
    fun cartCount(product: Product, cartQuantityByProduct: Map<Int, Int>): Int =
        variantsOf(product).sumOf { cartQuantityByProduct[it.id] ?: 0 }

    /** "N loại" and "Còn x/y hôm nay" of a main product row; null for a plain product */
    data class RowSummary(val count: Int, val free: Int, val total: Int)

    fun rowSummary(product: Product, outletId: Int?): RowSummary? {
        val group = product.group ?: return null
        return RowSummary(
            count = group.variants.size,
            free = group.variants.sumOf { ProductStock.freeToday(it) },
            total = group.variants.sumOf { ProductStock.counts(it, outletId).total },
        )
    }

    // ---- "Chọn loại" sheet (rule 18) ----

    /** A − / + press: the free count of the cart's days stops it, unless the shop lets orders overlap */
    fun canRaise(free: Int?, picked: Int, allowOverlap: Boolean): Boolean =
        allowOverlap || free == null || picked < free

    /** A loại with nothing free for the days is dimmed, unless the shop lets orders overlap */
    fun isDimmed(free: Int?, allowOverlap: Boolean): Boolean = !allowOverlap && free != null && free <= 0

    /** "Thêm vào giỏ · N món": the picked units, the loại with 0 not counted */
    fun pickedUnits(picked: Map<Int, Int>): Int = picked.values.sumOf { it.coerceAtLeast(0) }

    /** The loại to add, in the sheet's order, each with its units (above 0) */
    fun picks(variants: List<Product>, picked: Map<Int, Int>): List<Pair<Product, Int>> =
        variants.mapNotNull { v -> picked[v.id]?.takeIf { it > 0 }?.let { v to it } }

    /** Barcode of a scan against the loại of a grouped row: that loại, so the cart gets it without the sheet (rule 19) */
    fun scanned(rows: List<Product>, code: String): Product? {
        val wanted = code.trim()
        if (wanted.isEmpty()) return null
        for (row in rows) {
            row.group?.variants?.firstOrNull { it.barcode?.trim().equals(wanted, ignoreCase = true) }?.let { return it }
        }
        return null
    }

    // ---- Names (rule 6) ----

    enum class NameIssue { REQUIRED, TOO_LONG, DUPLICATE }

    /** The first problem of a loại name against the other names of its main product (case-insensitive) */
    fun nameIssue(name: String, others: List<String>): NameIssue? {
        val trimmed = name.trim()
        return when {
            trimmed.isEmpty() -> NameIssue.REQUIRED
            trimmed.length > NAME_MAX -> NameIssue.TOO_LONG
            others.any { it.trim().equals(trimmed, ignoreCase = true) } -> NameIssue.DUPLICATE
            else -> null
        }
    }

    // ---- The form's "Sản phẩm con" block (rules 21, 22) ----

    /**
     * One row of the block. [id] is the loại's product id, null while unsaved (✕ removes it). [stock] is the units per
     * branch (outlet id to units); a one-branch shop has one entry.
     */
    data class VariantDraft(
        val key: String,
        val id: Int? = null,
        val name: String = "",
        val stock: Map<Int, Int> = emptyMap(),
        val barcode: String? = null,
        val ownPrice: Boolean = false,
        /** Price of a loại with "Giá riêng"; null while the field is empty */
        val price: Double? = null,
        /** Units on rent now (saved loại): the quantity may not go below it */
        val renting: Int = 0,
    ) {
        val isSaved: Boolean get() = id != null
        val total: Int get() = stock.values.sum()
    }

    /** A saved loại as a draft, with the stock of every branch it has */
    fun draftOf(variant: Product, key: String = "v${variant.id}"): VariantDraft = VariantDraft(
        key = key,
        id = variant.id,
        name = variantLabel(variant),
        stock = variant.outletStock.associate { it.outletId to it.stock },
        barcode = variant.barcodeText,
        ownPrice = variant.ownPrice,
        price = if (variant.ownPrice) ProductPricing.perRental(variant) ?: ProductPricing.perDay(variant) else null,
        renting = variant.outletStock.sumOf { it.renting }.takeIf { it > 0 } ?: variant.renting,
    )

    fun resolveOutlet(draft: VariantDraft, outletId: Int?): VariantDraft {
        if (outletId == null || UNSET_OUTLET !in draft.stock) return draft
        val units = draft.stock.getValue(UNSET_OUTLET)
        return draft.copy(stock = (draft.stock - UNSET_OUTLET) + (outletId to ((draft.stock[outletId] ?: 0) + units)))
    }

    /** The main "Số lượng" while loại exist: locked, the sum of every loại (spec rule 7) */
    fun mainQuantity(drafts: List<VariantDraft>, outletId: Int? = null): Int =
        drafts.sumOf { if (outletId == null) it.total else it.stock[outletId] ?: 0 }

    /** Units at one branch (the form's stepper edits the branch in use) */
    fun quantityAt(draft: VariantDraft, outletId: Int?): Int =
        if (outletId == null) draft.total else draft.stock[outletId] ?: 0

    fun withQuantity(draft: VariantDraft, outletId: Int, quantity: Int): VariantDraft =
        draft.copy(stock = draft.stock + (outletId to quantity.coerceAtLeast(0)))

    /**
     * The first "+ Thêm loại" of a saved plain product with units: its row is the product itself, the note says so
     * (rule 21: "Loại đầu tiên = sản phẩm đang có")
     */
    fun showsFirstVariantNote(isSavedPlainWithQuantity: Boolean, drafts: List<VariantDraft>): Boolean =
        isSavedPlainWithQuantity && drafts.isNotEmpty() && drafts.first().isSaved &&
            drafts.firstOrNull { !it.isSaved } != null && drafts.count { it.isSaved } == 1

    /** Names of the other rows, for [nameIssue] */
    fun othersOf(drafts: List<VariantDraft>, index: Int): List<String> =
        drafts.filterIndexed { i, _ -> i != index }.map { it.name }

    /** The first row with a problem: its index and the problem; null when every name is fine and the count fits */
    fun firstIssue(drafts: List<VariantDraft>): Pair<Int, NameIssue>? {
        drafts.forEachIndexed { i, d -> nameIssue(d.name, othersOf(drafts, i))?.let { return i to it } }
        return null
    }

    fun canAddMore(drafts: List<VariantDraft>): Boolean = drafts.size < MAX_PER_GROUP

    /** A row below its units on rent is refused (#1788 per loại): the quantity of the branch against the loại's rented */
    fun belowRented(draft: VariantDraft, outletId: Int?, savedQuantity: Int?): Boolean {
        val now = quantityAt(draft, outletId)
        return draft.renting > 0 && now < draft.renting && now < (savedQuantity ?: Int.MAX_VALUE)
    }

    // ---- What a save sends ----

    /** `variants[]` of `POST /api/products` and `POST /api/products/{id}/variants` for the unsaved rows */
    fun newVariantsJson(drafts: List<VariantDraft>, fallbackOutletId: Int?, canSetPrice: Boolean): JSONArray =
        JSONArray(drafts.filter { !it.isSaved }.map { variantJson(it, fallbackOutletId, canSetPrice) })

    fun variantJson(draft: VariantDraft, fallbackOutletId: Int?, canSetPrice: Boolean): JSONObject {
        val o = JSONObject().put("variantName", draft.name.trim())
        draft.barcode?.trim()?.takeIf { it.isNotEmpty() }?.let { o.put("barcode", it) }
        if (canSetPrice && draft.ownPrice) {
            o.put("ownPrice", true)
            draft.price?.let { o.put("rentPrice", it) }
        }
        val rows = draft.stock.map { (outletId, units) -> JSONObject().put("outletId", outletId).put("stock", units) }
            .ifEmpty { listOfNotNull(fallbackOutletId?.let { JSONObject().put("outletId", it).put("stock", 0) }) }
        o.put("outletStock", JSONArray(rows))
        return o
    }

    /**
     * What one saved loại changed since the form opened, as the body of `PUT /api/products/{id}`: stock only for the
     * branches that moved, the barcode when it changed, "Giá riêng" and its price when they changed (only for a role that
     * sets prices). Empty = nothing to send.
     */
    fun changesJson(was: VariantDraft, now: VariantDraft, priceType: String, canSetPrice: Boolean): JSONObject {
        val stock = now.stock.filter { (outlet, units) -> was.stock[outlet] != units }
        val barcodeChanged = !now.barcode.isNullOrBlank() && now.barcode.trim() != was.barcode?.trim()
        val priceChanged = canSetPrice && (now.ownPrice != was.ownPrice || (now.ownPrice && now.price != was.price))
        return variantUpdateJson(
            stockChanges = stock.ifEmpty { null },
            barcode = if (barcodeChanged) now.barcode else null,
            ownPrice = if (priceChanged) now.ownPrice else null,
            price = now.price,
            priceType = priceType,
        )
    }

    /**
     * Body of `PUT /api/products/{id}` for one loại's own data (its name is ignored by the API). [priceType] is the type of
     * the price ("FIXED" or "DAILY"). "Giá riêng" off sends only `ownPrice: false`; the API gives the group price back.
     */
    fun variantUpdateJson(
        stockChanges: Map<Int, Int>?,
        barcode: String?,
        ownPrice: Boolean?,
        price: Double?,
        priceType: String,
    ): JSONObject {
        val o = JSONObject()
        stockChanges?.takeIf { it.isNotEmpty() }?.let { changes ->
            o.put("outletStock", JSONArray(changes.map { (outletId, units) -> JSONObject().put("outletId", outletId).put("stock", units) }))
        }
        barcode?.trim()?.takeIf { it.isNotEmpty() }?.let { o.put("barcode", it) }
        if (ownPrice != null) {
            o.put("ownPrice", ownPrice)
            if (ownPrice && price != null) {
                o.put("rentPrice", price)
                o.put("pricingOptions", JSONArray().put(JSONObject().put("type", priceType).put("price", price).put("isDefault", true)))
            }
        }
        return o
    }

    // ---- Product detail (rule 23) ----

    /** "Tất cả" = the sum of every loại's free units per day key */
    fun sumFree(perVariant: List<Map<String, Int>>): Map<String, Int> {
        val out = linkedMapOf<String, Int>()
        perVariant.forEach { days -> days.forEach { (key, free) -> out[key] = (out[key] ?: 0) + free } }
        return out
    }

    /** The loại of a group read from the API, in the group's order, as drafts for the form */
    fun draftsOf(group: ProductGroup): List<VariantDraft> = group.variants.map { draftOf(it) }

    /** The price a main product shows: the first loại without "Giá riêng", else the first loại (spec rule 5) */
    fun sharedPriceSource(group: ProductGroup): Product = priceSource(group).first

    /**
     * Which loại the list row reads its price from, and whether it says "từ": the shared price comes from a loại without
     * "Giá riêng"; when every loại has its own price, the lowest one is shown with "từ" (iOS `priceSource`)
     */
    fun priceSource(group: ProductGroup): Pair<Product, Boolean> {
        val shared = group.variants.firstOrNull { !it.ownPrice }
        if (shared != null) return shared to false
        val lowest = group.variants.minByOrNull { it.rentPrice } ?: group.variants.first()
        return lowest to true
    }

    /**
     * Orders of several loại in one list (the detail's "Tất cả"): each order once, in the chip's order (newest first by the
     * key the chip sorts by), at most [limit]
     */
    fun mergeOrders(lists: List<List<com.anyrent.pos.data.model.OrderSummary>>, key: (com.anyrent.pos.data.model.OrderSummary) -> String?, limit: Int = 20): List<com.anyrent.pos.data.model.OrderSummary> =
        lists.flatten().distinctBy { it.id }.sortedByDescending { key(it).orEmpty() }.take(limit)
}
