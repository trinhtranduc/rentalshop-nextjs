package com.anyrent.pos.ui.common

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/**
 * #1767 the cart's range calendar on an edited rental ("Cho chọn ngày quá khứ" off): today onward, plus the pickup day the
 * order already has (`keepDate`). Today = 12/12/2026, the order was picked up on 05/12. Other screens pass no `keepDate`.
 */
class RangeSelectableDayTest {
    private val today = LocalDate.of(2026, 12, 12)
    private val own = LocalDate.of(2026, 12, 5)
    private fun can(day: LocalDate, keep: LocalDate? = own, max: LocalDate? = null) = isSelectableDay(day, today, max, keep)

    @Test
    fun `the order's own past pickup day and today onward are selectable`() {
        assertTrue(can(own))
        assertTrue(can(today))
        assertTrue(can(today.plusDays(30)))
    }

    @Test
    fun `any other day before today is not`() {
        assertFalse(can(LocalDate.of(2026, 12, 6)))
        assertFalse(can(LocalDate.of(2026, 12, 11)))
        assertFalse(can(LocalDate.of(2026, 12, 4)))
        assertFalse("a new order keeps no day", can(own, keep = null))
    }

    @Test
    fun `no minimum (sale, past days allowed) and the maximum are as before`() {
        assertTrue(isSelectableDay(LocalDate.of(2026, 12, 6), null, null))
        assertFalse(can(today.plusDays(2), max = today.plusDays(1)))
        assertFalse("the max holds for the kept day too", can(own, max = LocalDate.of(2026, 12, 1)))
    }
}
