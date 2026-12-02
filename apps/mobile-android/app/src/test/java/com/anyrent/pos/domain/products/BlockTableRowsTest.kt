package com.anyrent.pos.domain.products

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** #1710 — the full day-block table on the product detail */
class BlockTableRowsTest {
    @Test fun `one row per tier from the start day, then the beyond row`() {
        val table = BlockTable(tiers = listOf(300_000.0, 550_000.0, 750_000.0), startDay = 1, extraMode = BlockTable.EXTRA_PER_DAY, extraPrice = 100_000.0)
        assertEquals(
            listOf(BlockTableRows.Row(1, 300_000.0), BlockTableRows.Row(2, 550_000.0), BlockTableRows.Row(3, 750_000.0)),
            BlockTableRows.rows(table),
        )
        assertEquals(3, BlockTableRows.lastDay(table))
        assertEquals(100_000.0, BlockTableRows.extraPerDay(table)!!, 0.0)
    }

    @Test fun `a table that starts later counts from its start day`() {
        val table = BlockTable(tiers = listOf(500_000.0, 650_000.0), startDay = 3, extraMode = BlockTable.HOLD_LAST)
        assertEquals(listOf(3, 4), BlockTableRows.rows(table).map { it.days })
        assertEquals(4, BlockTableRows.lastDay(table))
        assertNull("the last block price holds", BlockTableRows.extraPerDay(table))
    }

    @Test fun `extra per day without an amount reads as 0`() {
        assertEquals(0.0, BlockTableRows.extraPerDay(BlockTable(tiers = listOf(1.0), extraMode = BlockTable.EXTRA_PER_DAY))!!, 0.0)
    }
}
