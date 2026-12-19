package com.anyrent.pos.data

import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #1305 — `parseProduct` reads groupId, variantName, ownPrice and `group { id, name, variants[] }` with opt* (a JSON null is
 * "none", never 0 or the text "null"), and an API from before sản phẩm con reads exactly as it did.
 */
class ProductVariantsParseTest {
    private fun api() = ApiClient(
        baseUrl = "https://example.test", tokenProvider = { "token" }, onUnauthorized = {},
        client = OkHttpClient.Builder().build(), appVersion = "0.2.0",
    )

    private fun row(id: Int, extra: String = "") = JSONObject(
        """{"id":$id,"name":"Áo dài · S","barcode":"B$id","rentPrice":300000,"salePrice":null,"stock":2,"available":2,"renting":0$extra}""",
    )

    @Test
    fun `a row from an API without loại has no group, name or own price`() {
        val p = api().parseProduct(row(5))
        assertNull(p.groupId)
        assertNull(p.variantName)
        assertFalse(p.ownPrice)
        assertNull(p.group)
        assertEquals(5, p.id)
    }

    @Test
    fun `JSON nulls on the three keys read as none`() {
        val p = api().parseProduct(row(5, ""","groupId":null,"variantName":null,"ownPrice":null,"group":null"""))
        assertNull(p.groupId)
        assertNull(p.variantName)
        assertFalse(p.ownPrice)
        assertNull(p.group)
        // the text "null", which a device's org.json gives for a JSON null read as a string, is no name either
        assertNull(api().parseProduct(row(5, ""","variantName":"null"""")).variantName)
    }

    @Test
    fun `a loại row of the old list carries the three keys`() {
        val p = api().parseProduct(row(7, ""","groupId":3,"variantName":"M","ownPrice":true"""))
        assertEquals(3, p.groupId)
        assertEquals("M", p.variantName)
        assertTrue(p.ownPrice)
        assertNull(p.group)
    }

    @Test
    fun `a grouped row carries its group with every loại shaped as a row`() {
        val json = row(
            10,
            ""","groupId":3,"variantName":"S","ownPrice":false,"group":{"id":3,"name":"Áo dài","variants":[
            {"id":10,"name":"Áo dài · S","variantName":"S","barcode":"B10","ownPrice":false,"rentPrice":300000,"stock":2,"available":2,"renting":0},
            {"id":11,"name":"Áo dài · M","variantName":"M","barcode":"B11","ownPrice":true,"rentPrice":350000,"stock":3,"available":1,"renting":2,"groupId":3}
            ]}""",
        )
        val p = api().parseProduct(json)
        val group = p.group!!
        assertEquals(3, group.id)
        assertEquals("Áo dài", group.name)
        assertEquals(listOf(10, 11), group.variants.map { it.id })
        assertEquals(listOf("S", "M"), group.variants.map { it.variantName })
        assertEquals(listOf(false, true), group.variants.map { it.ownPrice })
        assertEquals(350_000.0, group.variants[1].rentPrice, 0.0)
        assertEquals(2, group.variants[1].renting)
        assertNull(group.variants[0].group)
    }

    @Test
    fun `a create answer with a group and no top-level groupId still reads the group id`() {
        val p = api().parseProduct(row(9, ""","group":{"id":4,"name":"Áo","variants":[{"id":9,"name":"Áo · S","variantName":"S"}]}"""))
        assertEquals(4, p.groupId)
        assertEquals(4, p.group!!.id)
    }

    @Test
    fun `a group without an id or without loại is ignored, the row stays a plain one`() {
        assertNull(api().parseProduct(row(1, ""","group":{"id":null,"name":"x","variants":[{"id":1,"name":"a"}]}""")).group)
        assertNull(api().parseProduct(row(1, ""","group":{"id":3,"name":"x","variants":[]}""")).group)
        assertNull(api().parseProduct(row(1, ""","group":{"id":3,"name":"x"}""")).group)
    }

    @Test
    fun `GET product-groups answers read as loại with stock per branch and a null price`() {
        val data = JSONObject(
            """{"id":3,"name":"Áo dài","variants":[{"id":10,"name":"Áo dài · S","variantName":"S","barcode":"B10","ownPrice":false,
            "rentPrice":300000,"salePrice":null,"deposit":500000,"totalStock":4,
            "outletStock":[{"outletId":7,"stock":3,"available":3,"renting":0,"isListed":true},{"outletId":8,"stock":1,"available":0,"renting":1,"isListed":null}]}]}""",
        )
        val group = api().parseProductGroup(data)!!
        val v = group.variants.single()
        assertNull(v.salePrice)
        assertEquals(4, v.stock)
        assertEquals(listOf(7 to 3, 8 to 1), v.outletStock.map { it.outletId to it.stock })
        assertTrue(v.outletStock[1].isListed) // null reads as listed
    }
}
