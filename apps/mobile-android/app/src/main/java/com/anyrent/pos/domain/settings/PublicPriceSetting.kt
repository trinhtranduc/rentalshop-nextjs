package com.anyrent.pos.domain.settings

import com.anyrent.pos.data.model.Product
import com.anyrent.pos.domain.products.BlockTable
import com.anyrent.pos.domain.products.ProductPricing
import org.json.JSONObject

/** #1710 "Cách tính giá" of the public shop page (`Merchant.settings.publicPriceMode`), in the order the settings screen lists them */
enum class PublicPriceMode(val api: String) {
    /** Theo lần: one price per rental */
    FIXED("FIXED"),
    /** Theo ngày: per-day price × days */
    DAILY("DAILY"),
    /** Theo block ngày: the day-block table, else per-day price × days */
    BLOCK("BLOCK");

    companion object {
        /** Exactly "FIXED" / "DAILY" / "BLOCK", as the API and iOS; JSON null, a missing key or anything else = not chosen */
        fun from(raw: Any?): PublicPriceMode? {
            val text = raw as? String ?: return null
            return entries.firstOrNull { it.api == text }
        }
    }
}

/** "Hiện giá trên trang shop" (on unless the API says `false`, as the API reads it) and "Cách tính giá" (null = not chosen) */
data class PublicPriceSettings(val showPublicPrice: Boolean = true, val mode: PublicPriceMode? = null)

/**
 * #1710 Cài đặt › Trang công khai (iOS is the reference): read from `merchant.showPublicPrice` / `merchant.publicPriceMode`
 * of GET /api/users/profile, saved with PUT /api/settings/merchant `{ "showPublicPrice": Boolean }` or
 * `{ "publicPriceMode": "FIXED" | "DAILY" | "BLOCK" }` (shop owner; others get 403). Pure and unit tested.
 */
object PublicPriceSetting {
    const val PATH = "/api/settings/merchant"
    const val PROFILE_PATH = "/api/users/profile"
    const val SHOW_FIELD = "showPublicPrice"
    const val MODE_FIELD = "publicPriceMode"

    /** Only the shop owner changes them; every other role sees the screen dimmed */
    fun canEdit(role: String?): Boolean = OverlapSetting.canEdit(role)

    /** Prices are on unless the field is an explicit `false` (missing on an older API = on, as the API answers it) */
    fun fromMerchant(merchant: JSONObject): PublicPriceSettings = PublicPriceSettings(
        showPublicPrice = merchant.opt(SHOW_FIELD) != false,
        mode = PublicPriceMode.from(merchant.opt(MODE_FIELD)),
    )

    /**
     * GET /api/users/profile (`{ data: user }` with `merchant`) or the PUT /api/settings/merchant answer (`{ data: merchant }`);
     * null when the answer carries no merchant (ADMIN): keep what is cached.
     */
    fun fromResponse(json: JSONObject): PublicPriceSettings? {
        val data = json.optJSONObject("data") ?: json
        val user = data.optJSONObject("user") ?: data
        user.optJSONObject("merchant")?.let { return fromMerchant(it) }
        if (data.has(SHOW_FIELD) || data.has(MODE_FIELD)) return fromMerchant(data)
        return null
    }

    fun showBody(on: Boolean): JSONObject = JSONObject().put(SHOW_FIELD, on)

    fun modeBody(mode: PublicPriceMode): JSONObject = JSONObject().put(MODE_FIELD, mode.api)
}

/** #1710 the "Trang shop đang hiện: …" line of the product detail; [amount] is the price it names, if any */
data class PublicPriceLine(val kind: Kind, val amount: Double? = null) {
    enum class Kind {
        /** "Liên hệ" · "Đang tắt Hiện giá." */
        PRICES_OFF,
        /** "Theo lần · 500.000 / lần" */
        PER_RENTAL,
        /** "Liên hệ" · the shop prices per rental, the product has no per-rental price */
        NO_PER_RENTAL,
        /** "Theo block ngày · từ 300.000" (the first price of the table) */
        BLOCK,
        /** "Theo ngày · 100.000 / ngày" (day mode, or block mode for a product with only a per-day price) */
        PER_DAY,
        /** "Liên hệ" · the shop prices per day, the product has no per-day price (a block table does not count) */
        NO_DAILY,
        /** "Liên hệ" · the shop prices by day block, the product has neither a table nor a per-day price */
        NO_BLOCK,
    }

    /** Orange (the public page shows "Liên hệ"); else green */
    val isWarning: Boolean get() = kind in WARNINGS

    private companion object {
        val WARNINGS = setOf(Kind.PRICES_OFF, Kind.NO_PER_RENTAL, Kind.NO_DAILY, Kind.NO_BLOCK)
    }
}

/** #1710 what the public shop page shows for one product (spec table "Shop-side product detail"). Pure and unit tested. */
object PublicPriceStatus {
    /** null while the setting is unknown, or when prices are on and the shop has not chosen (the page is as before) */
    fun line(settings: PublicPriceSettings?, perRental: Double?, perDay: Double?, block: BlockTable?): PublicPriceLine? {
        settings ?: return null
        if (!settings.showPublicPrice) return PublicPriceLine(PublicPriceLine.Kind.PRICES_OFF)
        val rental = perRental?.takeIf { it > 0 }
        val daily = perDay?.takeIf { it > 0 }
        return when (settings.mode) {
            null -> null
            PublicPriceMode.FIXED ->
                if (rental != null) PublicPriceLine(PublicPriceLine.Kind.PER_RENTAL, rental) else PublicPriceLine(PublicPriceLine.Kind.NO_PER_RENTAL)
            PublicPriceMode.DAILY ->
                if (daily != null) PublicPriceLine(PublicPriceLine.Kind.PER_DAY, daily) else PublicPriceLine(PublicPriceLine.Kind.NO_DAILY)
            PublicPriceMode.BLOCK -> when {
                block != null && block.tiers.isNotEmpty() -> PublicPriceLine(PublicPriceLine.Kind.BLOCK, block.tiers.first())
                daily != null -> PublicPriceLine(PublicPriceLine.Kind.PER_DAY, daily)
                else -> PublicPriceLine(PublicPriceLine.Kind.NO_BLOCK)
            }
        }
    }

    /** [seesPrices]: the line is for the roles that see price fields (`ProductAccess.showsPriceFields`), never OUTLET_STAFF */
    fun line(settings: PublicPriceSettings?, product: Product, seesPrices: Boolean): PublicPriceLine? =
        if (!seesPrices) null
        else line(settings, ProductPricing.perRental(product), ProductPricing.perDay(product), ProductPricing.block(product))
}
