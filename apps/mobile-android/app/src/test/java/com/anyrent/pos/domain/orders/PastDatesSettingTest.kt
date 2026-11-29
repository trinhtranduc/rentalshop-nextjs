package com.anyrent.pos.domain.orders

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1698 "Cho chọn ngày quá khứ": OFF unless the API says a JSON true; only the shop owner changes it */
class PastDatesSettingTest {
    private fun read(text: String) = PastDatesSetting.fromResponse(JSONObject(text))

    @Test fun onlyAnExplicitTrueTurnsItOn() {
        assertTrue(read("{\"success\":true,\"data\":{\"allowPastDates\":true}}"))
        assertFalse(read("{\"success\":true,\"data\":{\"allowPastDates\":false}}"))
    }

    @Test fun missingNullOrOddAnswersReadAsOff() {
        assertFalse(PastDatesSetting.fromResponse(null))
        assertFalse(read("{\"success\":true}"))
        assertFalse(read("{\"data\":null}"))
        assertFalse(read("{\"data\":{}}"))
        // org.json: JSONObject.NULL is not Kotlin null and must not turn the switch on
        assertFalse(read("{\"data\":{\"allowPastDates\":null}}"))
        assertFalse(read("{\"data\":{\"allowPastDates\":\"true\"}}"))
        assertFalse(read("{\"data\":{\"allowPastDates\":1}}"))
        assertFalse(read("{\"data\":[]}"))
    }

    @Test fun onlyTheOwnerEditsIt() {
        assertTrue(PastDatesSetting.canEdit("MERCHANT"))
        listOf("ADMIN", "OPS", "OUTLET_ADMIN", "OUTLET_STAFF", "OUTLET_INVENTORY", null).forEach {
            assertFalse(it.toString(), PastDatesSetting.canEdit(it))
        }
    }

    @Test fun bodyAndPathMatchTheApi() {
        assertEquals("{\"allowPastDates\":true}", PastDatesSetting.body(true).toString())
        assertEquals("{\"allowPastDates\":false}", PastDatesSetting.body(false).toString())
        assertEquals("/api/settings/orders", PastDatesSetting.PATH)
    }
}
