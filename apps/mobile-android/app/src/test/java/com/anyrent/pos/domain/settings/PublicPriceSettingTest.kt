package com.anyrent.pos.domain.settings

import com.anyrent.pos.data.model.PricingOption
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.domain.products.BlockTable
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1710 — "Hiện giá trên trang shop" / "Cách tính giá": reading the profile and the PUT answer, the bodies, who edits */
class PublicPriceSettingTest {
    @Test fun `only the shop owner edits`() {
        assertTrue(PublicPriceSetting.canEdit("MERCHANT"))
        for (role in listOf("ADMIN", "OPS", "OUTLET_ADMIN", "OUTLET_STAFF", "OUTLET_INVENTORY", "", null)) {
            assertFalse(role.toString(), PublicPriceSetting.canEdit(role))
        }
    }

    @Test fun `profile with both fields`() {
        val json = JSONObject("""{"success":true,"data":{"id":1,"merchant":{"id":2,"showPublicPrice":false,"publicPriceMode":"BLOCK"}}}""")
        assertEquals(PublicPriceSettings(showPublicPrice = false, mode = PublicPriceMode.BLOCK), PublicPriceSetting.fromResponse(json))
    }

    @Test fun `an older API without the fields reads as prices on and no mode`() {
        val json = JSONObject("""{"success":true,"data":{"user":{"merchant":{"id":2,"name":"Shop"}}}}""")
        assertEquals(PublicPriceSettings(showPublicPrice = true, mode = null), PublicPriceSetting.fromResponse(json))
    }

    @Test fun `the three exact values are a mode`() {
        for ((raw, mode) in listOf("FIXED" to PublicPriceMode.FIXED, "DAILY" to PublicPriceMode.DAILY, "BLOCK" to PublicPriceMode.BLOCK)) {
            val json = JSONObject("""{"success":true,"data":{"merchant":{"showPublicPrice":true,"publicPriceMode":"$raw"}}}""")
            assertEquals(raw, PublicPriceSettings(true, mode), PublicPriceSetting.fromResponse(json))
        }
    }

    @Test fun `JSON null and any other value read as not chosen, as the API and iOS`() {
        val others = listOf("null", "\"\"", "\"HOURLY\"", "\"daily\"", "\"Daily\"", "\"DAY\"", "\"PER_DAY\"", "\"fixed\"", "\"block\"", "\" DAILY\"", "1", "true")
        for (raw in others) {
            val merchant = JSONObject("""{"showPublicPrice":true,"publicPriceMode":$raw}""")
            assertNull(raw, PublicPriceSetting.fromMerchant(merchant).mode)
        }
    }

    @Test fun `the three choices in their order`() {
        assertEquals(listOf(PublicPriceMode.FIXED, PublicPriceMode.DAILY, PublicPriceMode.BLOCK), PublicPriceMode.entries)
        assertEquals(listOf("FIXED", "DAILY", "BLOCK"), PublicPriceMode.entries.map { it.api })
    }

    @Test fun `only an explicit false turns prices off`() {
        assertTrue(PublicPriceSetting.fromMerchant(JSONObject("""{"showPublicPrice":null}""")).showPublicPrice)
        assertTrue(PublicPriceSetting.fromMerchant(JSONObject("""{"showPublicPrice":true}""")).showPublicPrice)
        assertFalse(PublicPriceSetting.fromMerchant(JSONObject("""{"showPublicPrice":false}""")).showPublicPrice)
    }

    @Test fun `the PUT answer is the merchant itself`() {
        val json = JSONObject("""{"success":true,"data":{"id":2,"showPublicPrice":true,"publicPriceMode":"FIXED"}}""")
        assertEquals(PublicPriceSettings(true, PublicPriceMode.FIXED), PublicPriceSetting.fromResponse(json))
    }

    @Test fun `an answer without a merchant keeps what is cached`() {
        assertNull(PublicPriceSetting.fromResponse(JSONObject("""{"success":true,"data":{"id":1,"role":"ADMIN"}}""")))
    }

    @Test fun `each save sends one field`() {
        assertEquals("""{"showPublicPrice":false}""", PublicPriceSetting.showBody(false).toString())
        assertEquals("""{"publicPriceMode":"FIXED"}""", PublicPriceSetting.modeBody(PublicPriceMode.FIXED).toString())
        assertEquals("""{"publicPriceMode":"DAILY"}""", PublicPriceSetting.modeBody(PublicPriceMode.DAILY).toString())
        assertEquals("""{"publicPriceMode":"BLOCK"}""", PublicPriceSetting.modeBody(PublicPriceMode.BLOCK).toString())
        assertEquals("/api/settings/merchant", PublicPriceSetting.PATH)
    }
}

/** #1710 — the "Trang shop đang hiện: …" line, one test per row of the spec table */
class PublicPriceStatusTest {
    private val table = BlockTable(tiers = listOf(300_000.0, 550_000.0), startDay = 1)
    private val on = { mode: PublicPriceMode? -> PublicPriceSettings(showPublicPrice = true, mode = mode) }

    private fun product(
        rentPrice: Double = 0.0,
        pricingType: String = "FIXED",
        options: List<PricingOption> = emptyList(),
    ) = Product(
        id = 1, name = "Áo dài", barcode = null, rentPrice = rentPrice, salePrice = null, stock = 1, available = 1, renting = 0,
        categoryId = null, categoryName = null, imageUrl = null, pricingType = pricingType, pricingOptions = options,
    )

    @Test fun `unknown setting shows no line`() {
        assertNull(PublicPriceStatus.line(null, 500_000.0, null, null))
    }

    @Test fun `prices off is Lien he whatever the mode and product`() {
        for (mode in listOf(null, PublicPriceMode.FIXED, PublicPriceMode.DAILY, PublicPriceMode.BLOCK)) {
            val line = PublicPriceStatus.line(PublicPriceSettings(false, mode), 500_000.0, 100_000.0, table)
            assertEquals(PublicPriceLine(PublicPriceLine.Kind.PRICES_OFF), line)
            assertTrue(line!!.isWarning)
        }
    }

    @Test fun `prices on and no mode chosen shows no line`() {
        assertNull(PublicPriceStatus.line(on(null), 500_000.0, 100_000.0, table))
    }

    @Test fun `per rental mode`() {
        val ok = PublicPriceStatus.line(on(PublicPriceMode.FIXED), 500_000.0, 100_000.0, table)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_RENTAL, 500_000.0), ok)
        assertFalse(ok!!.isWarning)
        // A block table or a per-day price does not stand in for the per-rental price; neither does 0
        for (rental in listOf(null, 0.0)) {
            val warn = PublicPriceStatus.line(on(PublicPriceMode.FIXED), rental, 100_000.0, table)
            assertEquals(PublicPriceLine(PublicPriceLine.Kind.NO_PER_RENTAL), warn)
            assertTrue(warn!!.isWarning)
        }
    }

    @Test fun `day mode shows the per-day price`() {
        val ok = PublicPriceStatus.line(on(PublicPriceMode.DAILY), 500_000.0, 100_000.0, table)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_DAY, 100_000.0), ok)
        assertFalse(ok!!.isWarning)
    }

    @Test fun `day mode without a per-day price is Lien he, and neither a block table nor a per-rental price counts`() {
        for (daily in listOf(null, 0.0)) {
            val warn = PublicPriceStatus.line(on(PublicPriceMode.DAILY), 500_000.0, daily, table)
            assertEquals(PublicPriceLine(PublicPriceLine.Kind.NO_DAILY), warn)
            assertTrue(warn!!.isWarning)
        }
    }

    @Test fun `block mode uses the table first, then the per-day price`() {
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.BLOCK, 300_000.0), PublicPriceStatus.line(on(PublicPriceMode.BLOCK), 500_000.0, 100_000.0, table))
        val daily = PublicPriceStatus.line(on(PublicPriceMode.BLOCK), 500_000.0, 100_000.0, null)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_DAY, 100_000.0), daily)
        assertFalse(daily!!.isWarning)
        val none = PublicPriceStatus.line(on(PublicPriceMode.BLOCK), 500_000.0, 0.0, null)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.NO_BLOCK), none)
        assertTrue(none!!.isWarning)
    }

    @Test fun `from a product - options and bare rentPrice`() {
        val withOptions = product(
            options = listOf(
                PricingOption(id = 1, type = "FIXED", price = 500_000.0),
                PricingOption(id = 2, type = "BLOCK", price = 300_000.0, blockTable = table),
            ),
        )
        assertEquals(PublicPriceLine.Kind.PER_RENTAL, PublicPriceStatus.line(on(PublicPriceMode.FIXED), withOptions, seesPrices = true)?.kind)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.BLOCK, 300_000.0), PublicPriceStatus.line(on(PublicPriceMode.BLOCK), withOptions, seesPrices = true))

        // No options: rentPrice is per rental unless the product is priced per day
        val bareFixed = product(rentPrice = 200_000.0)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_RENTAL, 200_000.0), PublicPriceStatus.line(on(PublicPriceMode.FIXED), bareFixed, true))
        assertEquals(PublicPriceLine.Kind.NO_BLOCK, PublicPriceStatus.line(on(PublicPriceMode.BLOCK), bareFixed, true)?.kind)
        val bareDaily = product(rentPrice = 100_000.0, pricingType = "DAILY")
        assertEquals(PublicPriceLine.Kind.NO_PER_RENTAL, PublicPriceStatus.line(on(PublicPriceMode.FIXED), bareDaily, true)?.kind)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_DAY, 100_000.0), PublicPriceStatus.line(on(PublicPriceMode.BLOCK), bareDaily, true))
    }

    @Test fun `day mode from a product - per-day option, block-only, bare rentPrice`() {
        val daily = product(options = listOf(PricingOption(id = 1, type = "DAILY", price = 120_000.0)))
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.PER_DAY, 120_000.0), PublicPriceStatus.line(on(PublicPriceMode.DAILY), daily, true))

        val blockOnly = product(options = listOf(PricingOption(id = 2, type = "BLOCK", price = 300_000.0, blockTable = table)))
        val warn = PublicPriceStatus.line(on(PublicPriceMode.DAILY), blockOnly, true)
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.NO_DAILY), warn)
        assertTrue(warn!!.isWarning)
        // The same product in block mode shows its table
        assertEquals(PublicPriceLine(PublicPriceLine.Kind.BLOCK, 300_000.0), PublicPriceStatus.line(on(PublicPriceMode.BLOCK), blockOnly, true))

        assertEquals(PublicPriceLine.Kind.NO_DAILY, PublicPriceStatus.line(on(PublicPriceMode.DAILY), product(rentPrice = 200_000.0), true)?.kind)
        assertEquals(
            PublicPriceLine(PublicPriceLine.Kind.PER_DAY, 100_000.0),
            PublicPriceStatus.line(on(PublicPriceMode.DAILY), product(rentPrice = 100_000.0, pricingType = "DAILY"), true),
        )
    }

    @Test fun `no line for a role that does not see prices`() {
        assertNull(PublicPriceStatus.line(PublicPriceSettings(false, null), product(rentPrice = 200_000.0), seesPrices = false))
    }
}
