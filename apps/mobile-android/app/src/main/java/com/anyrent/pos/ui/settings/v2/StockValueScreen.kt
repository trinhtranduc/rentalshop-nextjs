package com.anyrent.pos.ui.settings.v2

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.anyrent.pos.R
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.CurrentOutlet
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.domain.overview.OverviewChipTone
import com.anyrent.pos.domain.products.StockValueItem
import com.anyrent.pos.domain.products.StockValueLogic
import com.anyrent.pos.domain.products.StockValuePage
import com.anyrent.pos.domain.products.StockValueSummary
import com.anyrent.pos.ui.common.AppIcon
import com.anyrent.pos.ui.common.formatMoneyVnd
import com.anyrent.pos.ui.home.v2.ProductThumb
import com.anyrent.pos.ui.home.v2.SectionBand
import com.anyrent.pos.ui.home.v2.V2Colors
import com.anyrent.pos.ui.overview.v2.OV
import com.anyrent.pos.ui.overview.v2.OVTile
import com.anyrent.pos.ui.theme.DS
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val NoticeFill = Color(0xFFFFF7ED)
private val NoticeStroke = Color(0xFFFED7AA)
private val NoticeText = Color(0xFF9A3412)
private val NoticeIcon = Color(0xFFC2410C)

/** One page of `GET /api/analytics/stock-value` */
internal fun loadStockValue(outletId: Int?, productId: Int? = null, page: Int = 1, limit: Int = StockValueLogic.PAGE_SIZE): Result<StockValuePage> =
    runCatching {
        val json = ApiClient.get().authedGet(StockValueLogic.path(outletId, productId, page, limit))
        StockValueLogic.parse(json.optJSONObject("data") ?: org.json.JSONObject())
    }

/**
 * #1745 Vốn hàng (Cài đặt › Quản lý): the summary (products · units, cost total, missing costs, money earned from
 * rentals) and one row per product, cost total high first. An owner with 2+ branches picks "Tất cả chi nhánh" or one.
 * Tapping a row opens Chi tiết sản phẩm. Same screen as iOS `StockValueViewController`.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StockValueScreen(onOpenProduct: (Int) -> Unit, onBack: () -> Unit) {
    val role = SessionStore.role
    val scope = rememberCoroutineScope()
    /** null = the whole shop (owner) or the API's own scope (branch manager) */
    var outletId by remember { mutableStateOf<Int?>(null) }
    var page by remember { mutableStateOf<StockValuePage?>(null) }
    var items by remember { mutableStateOf<List<StockValueItem>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var reloadKey by remember { mutableIntStateOf(0) }
    var outlets by remember { mutableStateOf(CurrentOutlet.outlets) }

    LaunchedEffect(Unit) {
        // The owner's branches for the picker (already loaded for the Home header)
        CurrentOutlet.refresh()
        outlets = CurrentOutlet.outlets
    }
    LaunchedEffect(outletId, reloadKey) {
        withContext(Dispatchers.IO) { loadStockValue(outletId) }
            .onSuccess { page = it; items = it.items; error = null }
            .onFailure { if (page == null) error = it.message }
        refreshing = false
    }

    fun loadMore() {
        val current = page ?: return
        val next = StockValueLogic.nextPage(items.size, current) ?: return
        if (loadingMore) return
        loadingMore = true
        val asked = outletId
        scope.launch {
            withContext(Dispatchers.IO) { loadStockValue(asked, page = next) }.onSuccess {
                if (asked == outletId) {
                    page = it
                    items = items + it.items
                }
            }
            loadingMore = false
        }
    }

    Column(Modifier.fillMaxSize().background(DS.Colors.Surface).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 10.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                AppIcon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = stringResource(R.string.back), size = DS.Icon.Lg, tint = DS.Colors.Text)
            }
            Text(
                stringResource(R.string.stock_value_title),
                fontSize = 20.sp, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        HorizontalDivider(color = DS.Colors.Border)
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { refreshing = true; reloadKey += 1 },
            modifier = Modifier.fillMaxSize(),
        ) {
            val current = page
            when {
                current == null && error == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                }
                current == null -> StateText(error.orEmpty().ifBlank { stringResource(R.string.stock_value_error) })
                current.summary.productCount == 0 -> StateText(stringResource(R.string.stock_value_empty))
                else -> LazyColumn(Modifier.fillMaxSize().testTag("stockValue.list")) {
                    item(key = "summary") {
                        SummaryBlock(
                            summary = current.summary,
                            branch = if (StockValueLogic.canPickBranch(role, outlets.size)) {
                                BranchPick(outletId, outlets.map { it.id to it.name }) { id -> if (id != outletId) { outletId = id; page = null; items = emptyList() } }
                            } else {
                                null
                            },
                        )
                    }
                    if (items.isNotEmpty()) {
                        item(key = "band") {
                            SectionBand(stringResource(R.string.stock_value_list_products)) {
                                Text(
                                    stringResource(R.string.stock_value_list_money).uppercase(),
                                    fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = DS.Colors.TextMuted,
                                )
                            }
                        }
                    }
                    items(items, key = { it.id }) { item ->
                        StockValueRow(item) { onOpenProduct(item.id) }
                        if (item.id == items.getOrNull(items.size - 5)?.id || item.id == items.lastOrNull()?.id) {
                            LaunchedEffect(item.id, items.size) { loadMore() }
                        }
                    }
                }
            }
        }
    }
}

internal class BranchPick(val selected: Int?, val outlets: List<Pair<Int, String>>, val onPick: (Int?) -> Unit)

/**
 * Branch picker, then the summary as the Tổng quan tiles (#1756, `OVTile`): "Sản phẩm" and "Tổng vốn" side by side,
 * "Đã cho thuê được" on the next row; the orange box when no product has a cost. Same as iOS `StockValueSummaryCell`.
 */
@Composable
private fun SummaryBlock(summary: StockValueSummary, branch: BranchPick?) {
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (branch != null) BranchButton(branch)
        Column(Modifier.fillMaxWidth().testTag("stockValue.summary"), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val productsTitle = stringResource(R.string.stock_value_list_products)
                val products = stringResource(R.string.stock_value_products, summary.productCount)
                val units = stringResource(R.string.v2_calendar_quantity, summary.unitCount)
                OVTile(
                    productsTitle, products, loading = false, forecast = null, forecastText = null, pills = emptyList(),
                    description = listOf(productsTitle, products, units).joinToString(", "),
                    modifier = Modifier.weight(1f).fillMaxHeight().testTag("stockValue.count"), note = units,
                )
                val costTitle = stringResource(R.string.stock_value_cost_total)
                val cost = if (StockValueLogic.lacksEveryCost(summary)) "—" else formatMoneyVnd(summary.costTotal)
                val chip = StockValueLogic.missingCount(summary)?.let { stringResource(R.string.stock_value_missing_chip, it) }
                OVTile(
                    costTitle, cost, loading = false, forecast = null, forecastText = null,
                    pills = listOfNotNull(chip?.let { it to OverviewChipTone.WARN }),
                    description = listOfNotNull(costTitle, cost, chip).joinToString(", "),
                    modifier = Modifier.weight(1f).fillMaxHeight().testTag("stockValue.costTotal"),
                )
            }
            val earnedTitle = stringResource(R.string.stock_value_earned)
            val earned = formatMoneyVnd(summary.rentEarned)
            val earnedNote = stringResource(R.string.stock_value_earned_note)
            OVTile(
                earnedTitle, earned, loading = false, forecast = null, forecastText = null, pills = emptyList(),
                description = listOf(earnedTitle, earned, earnedNote).joinToString(", "),
                modifier = Modifier.fillMaxWidth().testTag("stockValue.earned"), valueColor = OV.Green, note = earnedNote,
            )
        }
        if (StockValueLogic.lacksEveryCost(summary)) NoCostNotice()
    }
}

@Composable
private fun BranchButton(branch: BranchPick) {
    var open by remember { mutableStateOf(false) }
    val all = stringResource(R.string.stock_value_all_branches)
    val title = branch.outlets.firstOrNull { it.first == branch.selected }?.second ?: all
    Box {
        OutlinedButton(
            onClick = { open = true },
            border = BorderStroke(1.dp, DS.Colors.Border),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.testTag("stockValue.branch"),
        ) {
            Text(title, fontSize = DS.TextSize.Secondary, color = DS.Colors.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.width(6.dp))
            Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, tint = DS.Colors.TextMuted, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text(all) }, onClick = { open = false; branch.onPick(null) })
            branch.outlets.forEach { (id, name) ->
                DropdownMenuItem(text = { Text(name) }, onClick = { open = false; branch.onPick(id) })
            }
        }
    }
}

@Composable
private fun NoCostNotice() {
    Row(
        Modifier
            .fillMaxWidth()
            .background(NoticeFill, RoundedCornerShape(12.dp))
            .border(1.dp, NoticeStroke, RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = NoticeIcon, modifier = Modifier.size(20.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(stringResource(R.string.stock_value_no_cost_title), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = NoticeText)
            Text(stringResource(R.string.stock_value_no_cost_body), fontSize = DS.TextSize.Secondary, color = NoticeText)
        }
    }
}

/** Photo · name (2 lines) · "2 cái × 15.000.000" or "5 cái · chưa nhập giá vốn" · cost total / "Thu 18.000.000" */
@Composable
private fun StockValueRow(item: StockValueItem, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).testTag("stockValue.row.${item.id}")) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            ProductThumb(item.image, size = 40.dp, radius = 8.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(item.name, fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val cost = item.costPrice
                if (cost == null) {
                    Text(stringResource(R.string.stock_value_row_no_cost, item.units), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = V2Colors.Warn, maxLines = 1)
                } else {
                    Text(stringResource(R.string.stock_value_row_units, item.units, formatMoneyVnd(cost)), fontSize = 13.sp, color = DS.Colors.TextMuted, maxLines = 1)
                }
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(item.costTotal?.let { formatMoneyVnd(it) } ?: "—", fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = DS.Colors.Text)
                Text(
                    stringResource(R.string.stock_value_row_earned, formatMoneyVnd(item.rentEarned)),
                    fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = V2Colors.Ok,
                )
            }
        }
        HorizontalDivider(color = DS.Colors.Divider, thickness = 1.dp, modifier = Modifier.padding(start = 66.dp))
    }
}

@Composable
private fun StateText(text: String) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Text(text, fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted, textAlign = TextAlign.Center)
    }
}

/**
 * #1745 product detail box: "Tổng vốn (n cái × giá vốn)" and "Đã cho thuê được", under the stock line, for the owner
 * and the branch manager; nothing until the API answers with this product.
 */
@Composable
fun ProductStockValueBox(item: StockValueItem, modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxWidth()
            .background(V2Colors.Section, RoundedCornerShape(10.dp))
            .border(1.dp, DS.Colors.Border, RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag("product.stockValue"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.stock_value_cost_total), fontSize = DS.TextSize.Secondary, color = DS.Colors.Text)
            val cost = item.costPrice
            if (cost != null) {
                Text(
                    stringResource(R.string.stock_value_row_units, item.units, formatMoneyVnd(cost)),
                    fontSize = 12.sp, color = DS.Colors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
            } else {
                Spacer(Modifier.weight(1f))
            }
            Text(
                item.costTotal?.let { formatMoneyVnd(it) } ?: stringResource(R.string.stock_value_detail_no_cost),
                fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.SemiBold,
                color = if (item.costTotal == null) V2Colors.Warn else DS.Colors.Text,
            )
        }
        Row(verticalAlignment = Alignment.Bottom) {
            Text(stringResource(R.string.stock_value_earned), fontSize = DS.TextSize.Secondary, color = DS.Colors.Text, modifier = Modifier.weight(1f))
            Text(formatMoneyVnd(item.rentEarned), fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = V2Colors.Ok)
        }
        Text(stringResource(R.string.stock_value_detail_note), fontSize = 12.sp, color = DS.Colors.TextMuted)
    }
}
