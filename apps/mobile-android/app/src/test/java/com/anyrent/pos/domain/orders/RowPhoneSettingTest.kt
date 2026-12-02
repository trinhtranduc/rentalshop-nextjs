package com.anyrent.pos.domain.orders

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1706 the phone after the customer name on an order row: masked unless the shop shows it in full */
class RowPhoneSettingTest {
    private fun read(text: String) = RowPhoneSetting.fromResponse(JSONObject(text))

    @Test fun `only a JSON true shows the full phone`() {
        assertTrue(read("{\"success\":true,\"data\":{\"allowPastDates\":false,\"showFullPhone\":true}}"))
        assertFalse(read("{\"data\":{\"showFullPhone\":false}}"))
        assertFalse(read("{\"data\":{\"allowPastDates\":true}}")) // an API before #1706
        assertFalse(read("{\"data\":{\"showFullPhone\":null}}"))
        assertFalse(read("{\"data\":{\"showFullPhone\":\"true\"}}"))
        assertFalse(read("{\"data\":{\"showFullPhone\":1}}"))
        assertFalse(read("{}"))
        assertFalse(RowPhoneSetting.fromResponse(null))
    }

    @Test fun `both switches come from one answer`() {
        assertEquals(
            ShopOrderSettings(allowPastDates = true, showFullPhone = true),
            ShopOrderSettings.fromResponse(JSONObject("{\"data\":{\"allowPastDates\":true,\"showFullPhone\":true}}")),
        )
        assertEquals(ShopOrderSettings(), ShopOrderSettings.fromResponse(null))
    }

    @Test fun `the save body carries the phone switch alone`() {
        assertEquals("{\"showFullPhone\":true}", RowPhoneSetting.body(true).toString())
        assertEquals("{\"showFullPhone\":false}", RowPhoneSetting.body(false).toString())
    }

    @Test fun `no phone shows nothing`() {
        assertNull(RowPhoneSetting.rowPhone(null, showFull = false))
        assertNull(RowPhoneSetting.rowPhone("", showFull = true))
        assertNull(RowPhoneSetting.rowPhone("   ", showFull = false))
    }

    @Test fun `off masks the middle like the rest of the app`() {
        assertEquals("09xxxx099", RowPhoneSetting.rowPhone("0901234099", showFull = false))
        assertEquals("09xxxx099", RowPhoneSetting.rowPhone(" 0901234099 ", showFull = false))
        assertEquals("09xxxx678", RowPhoneSetting.rowPhone("0912345678", showFull = false))
    }

    @Test fun `a short value stays as it is`() {
        assertEquals("12345", RowPhoneSetting.rowPhone("12345", showFull = false))
        assertEquals("0901", RowPhoneSetting.rowPhone("0901", showFull = false))
    }

    @Test fun `on shows the trimmed number`() {
        assertEquals("0901234099", RowPhoneSetting.rowPhone(" 0901234099 ", showFull = true))
        assertEquals("+84 901 234 099", RowPhoneSetting.rowPhone("+84 901 234 099", showFull = true))
    }
}
