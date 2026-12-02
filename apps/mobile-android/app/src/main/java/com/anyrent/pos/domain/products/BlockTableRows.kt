package com.anyrent.pos.domain.products

/**
 * #1710 the full day-block table on the product detail ("BẢNG GIÁ BLOCK NGÀY"), in place of the "Khối ngày" tile that only
 * showed the first price: one row per tier ("`startDay + i` ngày — price"), then "Quá `last` ngày": "+X / ngày" or
 * "Giữ giá khối cuối". Pure and unit tested.
 */
object BlockTableRows {
    data class Row(val days: Int, val price: Double)

    fun rows(table: BlockTable): List<Row> = table.tiers.mapIndexed { index, price -> Row(table.startDay + index, price) }

    /** The last day the table names; past it the beyond row applies */
    fun lastDay(table: BlockTable): Int = table.lastTierDay

    /** The amount added per day past the table; null when the last price holds */
    fun extraPerDay(table: BlockTable): Double? =
        if (table.extraMode == BlockTable.EXTRA_PER_DAY) (table.extraPrice ?: 0.0) else null
}
