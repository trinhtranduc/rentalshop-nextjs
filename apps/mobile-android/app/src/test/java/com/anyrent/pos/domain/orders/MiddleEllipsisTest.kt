package com.anyrent.pos.domain.orders

import java.text.Normalizer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1708: a long customer name is cut in the middle so the given name at the end stays */
class MiddleEllipsisTest {
    /** One width unit per user-perceived character, like a monospaced row */
    private fun fitsIn(max: Int): (String) -> Boolean = { MiddleEllipsis.graphemeBounds(it).size - 1 <= max }

    @Test
    fun aNameThatFitsIsUnchanged() {
        assertEquals("Nguyễn Thị Mai", MiddleEllipsis.shorten("Nguyễn Thị Mai", fitsIn(14)))
        assertEquals("Nguyễn Thị Mai", MiddleEllipsis.shorten("Nguyễn Thị Mai", fitsIn(40)))
    }

    @Test
    fun aLongNameKeepsTheStartAndTheGivenName() {
        val shown = MiddleEllipsis.shorten("Nguyễn Thị Thanh Hương", fitsIn(18))
        assertEquals("Nguyễn Th…nh Hương", shown)
        assertTrue(shown.endsWith("Hương"))
        assertTrue(fitsIn(18)(shown))
    }

    @Test
    fun theWidestTextThatFitsIsChosen() {
        val name = "Trần Hoàng Bảo Ngọc"
        for (max in 3..18) {
            val shown = MiddleEllipsis.shorten(name, fitsIn(max))
            assertTrue("$max: $shown", fitsIn(max)(shown))
            assertTrue("$max: $shown", shown.contains(MiddleEllipsis.MARK))
            assertTrue("$max: $shown", MiddleEllipsis.graphemeBounds(shown).size - 1 >= max - 1) // one more character would not fit
        }
    }

    @Test
    fun anAccentIsNeverSplitFromItsLetter() {
        // Typed on some keyboards as base letters + combining marks (NFD)
        val decomposed = Normalizer.normalize("Nguyễn Thị Thanh Hương", Normalizer.Form.NFD)
        val shown = MiddleEllipsis.shorten(decomposed, fitsIn(18))
        assertEquals("Nguyễn Th…nh Hương", Normalizer.normalize(shown, Normalizer.Form.NFC))
    }

    @Test
    fun noRoomAtAllLeavesTheMark() {
        assertEquals("…", MiddleEllipsis.shorten("Nguyễn Thị Thanh Hương") { it == "…" })
    }
}
