package com.anyrent.pos.res

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/** #1762: the return row of Sửa đơn on a rental that is out, the Nhận trả link, and Gia hạn gone, in every language */
class Issue1762ResourcesTest {
    private fun app(path: String): File = listOf(path, "app/$path").map(::File).first { it.exists() }

    private val folders = listOf(
        "values", "values-vi", "values-de", "values-es", "values-fr", "values-in", "values-ja", "values-ko", "values-ru",
        "values-th", "values-zh", "values-zh-rTW",
    )

    private fun names(folder: String): Map<String, String> {
        val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(app("src/main/res/$folder/strings.xml"))
            .documentElement.childNodes
        return (0 until nodes.length).map { nodes.item(it) }.filterIsInstance<org.w3c.dom.Element>()
            .associate { it.getAttribute("name") to it.textContent }
    }

    private val added = listOf(
        "v2_edit_confirm_collect_at_return", "v2_edit_confirm_refund_at_return", "v2_edit_confirm_at_return",
        "v2_edit_confirm_nothing_to_settle", "detail_return_edit_link",
    )

    @Test
    fun theNewWordsExistInEveryLanguage() {
        folders.forEach { folder ->
            val strings = names(folder)
            added.forEach { key -> assertTrue("$folder $key", !strings[key].isNullOrBlank()) }
        }
    }

    @Test
    fun vietnameseWordsAreTheApprovedOnes() {
        val vi = names("values-vi")
        assertEquals("Thu thêm khi nhận trả", vi["v2_edit_confirm_collect_at_return"])
        assertEquals("Trả khách khi nhận trả", vi["v2_edit_confirm_refund_at_return"])
        assertEquals("Khi nhận trả", vi["v2_edit_confirm_at_return"])
        assertEquals("Không phát sinh", vi["v2_edit_confirm_nothing_to_settle"])
        assertEquals("Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›", vi["detail_return_edit_link"])
    }

    @Test
    fun giaHanIsGoneInEveryLanguage() {
        folders.forEach { folder ->
            val gone = names(folder).keys.filter { it.startsWith("extend_rental") || it == "order_sheet_extend" || it == "order_sheet_extend_hint" || it == "order_sheet_title_extend" }
            assertTrue("$folder $gone", gone.isEmpty())
        }
        assertFalse(names("values-vi").containsKey("extend_rental"))
    }
}
