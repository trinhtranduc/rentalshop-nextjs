package com.anyrent.pos.domain.orders

import java.text.BreakIterator

/**
 * #1708 (owner): a long customer name on an order row is cut in the middle ("Nguyễn Thị Th…h Hương") so the given name
 * at the end stays visible (iOS: `.byTruncatingMiddle`). Compose UI 1.7 has no `TextOverflow.MiddleEllipsis`, so the
 * row asks [shorten] for the longest text that [fits] its width. Pure and unit tested.
 */
object MiddleEllipsis {
    const val MARK = "…"

    /**
     * [text] itself when it fits; else about half of the characters from the start and half from the end joined by [MARK],
     * as many as fit (just [MARK] when none do). Never splits a letter from its accent marks; drops spaces next to [MARK].
     */
    fun shorten(text: String, fits: (String) -> Boolean): String {
        if (fits(text)) return text
        val bounds = graphemeBounds(text)
        var low = 1
        var high = bounds.size - 2 // keep at most every character but one
        var best = MARK
        while (low <= high) {
            val keep = (low + high) / 2
            val candidate = candidate(text, bounds, keep)
            if (fits(candidate)) {
                best = candidate
                low = keep + 1
            } else {
                high = keep - 1
            }
        }
        return best
    }

    /** [keep] characters (grapheme clusters): the extra one goes to the start */
    internal fun candidate(text: String, bounds: List<Int>, keep: Int): String {
        val count = bounds.size - 1
        val head = (keep + 1) / 2
        val tail = keep / 2
        return text.substring(0, bounds[head]).trimEnd() + MARK + text.substring(bounds[count - tail]).trimStart()
    }

    /** Start offsets of each user-perceived character, then `text.length` */
    internal fun graphemeBounds(text: String): List<Int> {
        val iterator = BreakIterator.getCharacterInstance()
        iterator.setText(text)
        val bounds = mutableListOf(iterator.first())
        var next = iterator.next()
        while (next != BreakIterator.DONE) {
            bounds.add(next)
            next = iterator.next()
        }
        return bounds
    }
}
