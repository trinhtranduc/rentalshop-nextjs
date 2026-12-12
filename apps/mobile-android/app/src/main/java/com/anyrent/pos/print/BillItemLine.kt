package com.anyrent.pos.print

/**
 * #1738 (iOS `BillItemLine`): an item's price line on the paper bill, "x2" then the line total in a 13-character
 * column (at least 2 spaces between), so the "x" lines up: "x1      650,000", "x1  125,000,000".
 * Never the unit price, the days or the day-block formula.
 */
object BillItemLine {
    fun text(quantity: Int, total: String): String = "x$quantity" + " ".repeat(maxOf(2, 13 - total.length)) + total
}
