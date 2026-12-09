package com.anyrent.pos.domain.settings

import com.anyrent.pos.R
import com.anyrent.pos.domain.error.ApiErrorMessages
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #374 — settings rows by role, plan parsing, initials, password rules */
class SettingsRowsTest {
    @Test
    fun rowsByRole() {
        // #1270 plan B: 12 rows for the owner (+ the Đơn hàng row (#1698) + Trang công khai (#1710) = 14) plus the name card and the bell; #1313: Tiền tệ moved into Thông tin cửa hàng
        val merchant = SettingsRows.sections("MERCHANT", hasPlan = true)
        assertEquals(listOf(SettingsGroup.STORE, SettingsGroup.MANAGEMENT, SettingsGroup.ACCOUNT), merchant.map { it.group })
        assertEquals(
            listOf(
                SettingsItem.STORE_INFO, SettingsItem.BANK_ACCOUNTS, SettingsItem.DEPOSIT, SettingsItem.PRINTING, SettingsItem.ORDERS,
                SettingsItem.PUBLIC_PAGE,
            ),
            merchant[0].items,
        )
        // #1745 Vốn hàng last of QUẢN LÝ (15 rows)
        assertEquals(
            listOf(SettingsItem.CATEGORIES, SettingsItem.CUSTOMERS, SettingsItem.USERS, SettingsItem.EXPORT, SettingsItem.STOCK_VALUE),
            merchant[1].items,
        )
        assertEquals(listOf(SettingsItem.PLAN, SettingsItem.LANGUAGE, SettingsItem.WIDGET, SettingsItem.ADVANCED), merchant[2].items)
        assertEquals(15, merchant.sumOf { it.items.size })

        // Outlet admin: bank accounts yes
        val outletAdmin = SettingsRows.sections("OUTLET_ADMIN", hasPlan = false)
        assertEquals(
            listOf(SettingsItem.STORE_INFO, SettingsItem.BANK_ACCOUNTS, SettingsItem.PRINTING, SettingsItem.ORDERS, SettingsItem.PUBLIC_PAGE),
            outletAdmin[0].items,
        )
        assertEquals(
            listOf(SettingsItem.CATEGORIES, SettingsItem.CUSTOMERS, SettingsItem.USERS, SettingsItem.EXPORT, SettingsItem.STOCK_VALUE),
            outletAdmin[1].items,
        )
        assertEquals(listOf(SettingsItem.LANGUAGE, SettingsItem.WIDGET, SettingsItem.ADVANCED), outletAdmin[2].items)

        // Staff: no currency, no bank accounts; no Thu cọc (#1310)
        val staff = SettingsRows.sections("OUTLET_STAFF", hasPlan = true)
        assertEquals(listOf(SettingsItem.STORE_INFO, SettingsItem.PRINTING, SettingsItem.ORDERS, SettingsItem.PUBLIC_PAGE), staff[0].items)
        assertEquals(listOf(SettingsItem.CUSTOMERS), staff[1].items)
        // #1745 staff never see cost prices; ADMIN has no shop
        assertFalse(SettingsRows.sections("ADMIN", hasPlan = true).flatMap { it.items }.contains(SettingsItem.STOCK_VALUE))
        assertEquals(SettingsItem.PLAN, staff[2].items.first())

        // ADMIN has no plan of its own
        assertFalse(SettingsRows.sections("ADMIN", hasPlan = true).flatMap { it.items }.contains(SettingsItem.PLAN))
    }

    /** #1310: Thu cọc is the owner's only; the store group is first (the bell is not a row) and In & phiếu stays */
    @Test
    fun depositRowOwnerOnly() {
        for (role in listOf("ADMIN", "MERCHANT", "OUTLET_ADMIN", "OUTLET_STAFF", "OUTLET_INVENTORY", null)) {
            val first = SettingsRows.sections(role, hasPlan = false).first()
            assertEquals(role, SettingsGroup.STORE, first.group)
            assertEquals(role, SettingsItem.STORE_INFO, first.items.first())
            assertEquals(role, role == "MERCHANT", SettingsItem.DEPOSIT in first.items)
            assertTrue(role, SettingsItem.PRINTING in first.items)
        }
    }

    /**
     * #1698: one "Đơn hàng" row for every role (the overlap switch no longer sits loose in the list); #1710: then one
     * "Trang công khai" row for every role, last in CỬA HÀNG
     */
    @Test
    fun ordersThenPublicPageForEveryRoleLastInTheStoreGroup() {
        for (role in listOf("ADMIN", "MERCHANT", "OUTLET_ADMIN", "OUTLET_STAFF", "OUTLET_INVENTORY", null)) {
            val store = SettingsRows.sections(role, hasPlan = false).first()
            assertEquals(role, SettingsGroup.STORE, store.group)
            assertEquals(role, listOf(SettingsItem.ORDERS, SettingsItem.PUBLIC_PAGE), store.items.takeLast(2))
            for (item in listOf(SettingsItem.ORDERS, SettingsItem.PUBLIC_PAGE)) {
                assertEquals(role, 1, SettingsRows.sections(role, hasPlan = true).sumOf { s -> s.items.count { it == item } })
            }
        }
        assertEquals(null, SettingsRows.countPath(SettingsItem.ORDERS))
        assertEquals(null, SettingsRows.countPath(SettingsItem.PUBLIC_PAGE))
    }

    @Test
    fun depositCanViewOwnerOnly() {
        assertTrue(DepositSetting.canView("MERCHANT"))
        for (role in listOf("ADMIN", "OUTLET_ADMIN", "OUTLET_STAFF", "OUTLET_INVENTORY", null)) assertFalse(role, DepositSetting.canView(role))
    }

    /** #1270: the second text of a row shows the value in force */
    @Test
    fun rowValues() {
        assertEquals("80 mm", SettingsRows.printingValue(true, 80, "chưa chọn máy in"))
        assertEquals("80 mm · chưa chọn máy in", SettingsRows.printingValue(false, 80, "chưa chọn máy in"))
        assertTrue(SettingsRows.depositStagesDimmed(staged = false))
        assertFalse(SettingsRows.depositStagesDimmed(staged = true))
    }

    /** #937: the row's badge is the unread count, capped at 99, hidden at 0 */
    @Test
    fun notificationsRowUnreadBadge() {
        assertNull(SettingsRows.unreadBadge(0))
        assertNull(SettingsRows.unreadBadge(-1))
        assertEquals("2", SettingsRows.unreadBadge(2))
        assertEquals("99", SettingsRows.unreadBadge(250))
    }

    @Test
    fun planParsing() {
        val trial = SettingsRows.planFromJson(JSONObject("""{"status":"ACTIVE","planName":"Trial","daysRemaining":43,"dbStatus":"TRIAL"}"""))
        assertEquals(SettingsPlan("Trial", isTrial = true, isExpired = false, daysRemaining = 43), trial)
        val expired = SettingsRows.planFromJson(JSONObject("""{"status":"EXPIRED","planName":"Basic","daysRemaining":null}"""))
        assertEquals(SettingsPlan("Basic", isTrial = false, isExpired = true, daysRemaining = null), expired)
        assertEquals("—", SettingsRows.planFromJson(JSONObject("{}")).name)
    }

    @Test
    fun initialsAndPasswordRules() {
        assertEquals("MT", SettingsRows.initials("Merchant Tran"))
        assertEquals("NL", SettingsRows.initials("Nguyễn Thị Lan"))
        assertEquals("L", SettingsRows.initials("lan"))
        assertEquals("?", SettingsRows.initials("  "))
        assertEquals(PasswordProblem.MISSING_CURRENT, SettingsRows.validatePassword("", "abcdef", "abcdef"))
        assertEquals(PasswordProblem.TOO_SHORT, SettingsRows.validatePassword("old", "abc", "abc"))
        assertEquals(PasswordProblem.MISMATCH, SettingsRows.validatePassword("old", "abcdef", "abcdeg"))
        assertNull(SettingsRows.validatePassword("old", "abcdef", "abcdef"))
    }

    @Test
    fun passwordErrorCodesAreTranslated() {
        assertEquals(R.string.api_error_current_password_incorrect, ApiErrorMessages.stringId("CURRENT_PASSWORD_INCORRECT"))
        assertEquals(R.string.api_error_password_min_length, ApiErrorMessages.stringId("PASSWORD_MIN_LENGTH"))
    }
}
