package com.anyrent.pos.ui.calendar.v2

import androidx.compose.foundation.ExperimentalFoundationApi
import android.widget.Toast
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.testTag
import com.anyrent.pos.data.PermissionManager
import com.anyrent.pos.domain.calendar.CalendarDayFilter
import com.anyrent.pos.domain.calendar.CalendarRowState
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.orders.RowQuickAction
import com.anyrent.pos.ui.orders.v2.ReadyToggleChip
import com.anyrent.pos.ui.orders.v2.RowActionButton
import com.anyrent.pos.ui.orders.v2.RowItemsBoxIfOpen
import com.anyrent.pos.ui.orders.v2.RowItemsChip
import com.anyrent.pos.ui.orders.v2.RowItemsExpansion
import com.anyrent.pos.ui.orders.v2.rememberItemsOpen
import com.anyrent.pos.ui.orders.v2.rememberRowItemsExpansion
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.anyrent.pos.R
import com.anyrent.pos.domain.calendar.CalendarCell
import com.anyrent.pos.domain.calendar.CalendarDayMarks
import com.anyrent.pos.domain.calendar.CalendarDayRow
import com.anyrent.pos.domain.calendar.CalendarLogic
import com.anyrent.pos.domain.calendar.CalendarNote
import com.anyrent.pos.domain.calendar.CalendarRowKind
import com.anyrent.pos.domain.orders.OrderRowDates
import com.anyrent.pos.ui.common.formatDayShort
import com.anyrent.pos.ui.common.formatMoneyVnd
import com.anyrent.pos.ui.home.v2.ThinDivider
import com.anyrent.pos.ui.home.v2.V2Colors
import com.anyrent.pos.ui.navigation.OrdersChanged
import com.anyrent.pos.ui.orders.v2.OrderRowMetaColor
import com.anyrent.pos.ui.orders.v2.OrdersBoardLogic
import com.anyrent.pos.ui.orders.v2.RowWarning
import com.anyrent.pos.ui.orders.v2.RowWarningText
import com.anyrent.pos.ui.orders.v2.orderRowTexts
import com.anyrent.pos.ui.theme.DS
import java.time.LocalDate
import kotlinx.coroutines.flow.drop

private val ReturnRing = Color(0xFF6D28D9)
private val OtherMonth = Color(0xFF94A3B8)

/** Redesigned calendar tab (#374, board Lich), shown when `newCalendar` is on */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun CalendarV2Screen(
    onOpenOrder: (Int) -> Unit,
    /** #1740: Giao đồ / Nhận trả on a day row: the new detail opens its sheet at once; null keeps the tag */
    onStartAction: ((Int, RowQuickAction) -> Unit)? = null,
    viewModel: CalendarV2ViewModel = viewModel(factory = CalendarV2ViewModel.Factory()),
) {
    val state by viewModel.state.collectAsState()
    val todayKey = viewModel.todayKey
    val context = LocalContext.current
    val canToggleReady = remember { PermissionManager.canUpdateOrders() }
    val weekdays = stringResource(R.string.calendar_v2_weekdays).split(",")
    // #1740: the rows whose "N món" box is open (one state per order: a tap recomposes only that row)
    val itemsExpansion = rememberRowItemsExpansion()
    // On every show, but it reloads only when an order changed or the day is 5 minutes old (#674)
    LaunchedEffect(Unit) { viewModel.onShown() }
    LaunchedEffect(Unit) { OrdersChanged.version.drop(1).collect { viewModel.onShown() } }
    // #1740 (owner, 07/12): one week while collapsed; every day of the week row is tappable
    val grid = if (state.collapsed) CalendarLogic.weekGrid(state.selectedKey, todayKey) else CalendarLogic.monthGrid(state.month, todayKey)

    PullToRefreshBox(
        isRefreshing = state.refreshing,
        onRefresh = viewModel::refresh,
        modifier = Modifier.fillMaxSize().background(DS.Colors.Surface),
    ) {
        LazyColumn(Modifier.fillMaxSize()) {
            item(key = "header") {
                Row(
                    Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 16.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        stringResource(R.string.calendar_v2_title), fontSize = DS.TextSize.Title, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                    // #1740: ‹ › move by a week while collapsed, by a month while the month shows
                    IconButton(onClick = { viewModel.move(-1) }) {
                        Icon(
                            Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                            contentDescription = stringResource(if (state.collapsed) R.string.calendar_v2_prev_week else R.string.calendar_v2_prev_month),
                            tint = DS.Colors.Text, modifier = Modifier.size(DS.Icon.Md),
                        )
                    }
                    Text(
                        if (state.collapsed) CalendarLogic.weekTitle(state.selectedKey, weekdays)
                        else stringResource(R.string.calendar_v2_month, state.month.monthValue, state.month.year),
                        fontSize = if (state.collapsed) DS.TextSize.Body else DS.TextSize.Name, fontWeight = FontWeight.SemiBold,
                        color = DS.Colors.Text, textAlign = TextAlign.Center, maxLines = 1, softWrap = false,
                        modifier = Modifier.widthIn(min = 108.dp).testTag("calendar.title"),
                    )
                    IconButton(onClick = { viewModel.move(1) }) {
                        Icon(
                            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                            contentDescription = stringResource(if (state.collapsed) R.string.calendar_v2_next_week else R.string.calendar_v2_next_month),
                            tint = DS.Colors.Text, modifier = Modifier.size(DS.Icon.Md),
                        )
                    }
                }
            }
            item(key = "grid") {
                Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        stringResource(R.string.calendar_v2_weekdays).split(",").forEach {
                            Text(it, fontSize = DS.TextSize.Pill, color = DS.Colors.TextMuted, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
                        }
                    }
                    grid.chunked(7).forEach { week ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 1.dp)) {
                            week.forEach { cell ->
                                DayCell(
                                    cell = cell,
                                    marks = CalendarLogic.marks(cell.key, state.counts, todayKey),
                                    selected = cell.key == state.selectedKey,
                                    onClick = { viewModel.select(cell.key) },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                    if (!state.collapsed) {
                        Row(
                            Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 2.dp),
                            horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally),
                        ) {
                            Legend(MarkKind.HAND_OVER, stringResource(R.string.calendar_v2_legend_hand_over))
                            Legend(MarkKind.RETURN, stringResource(R.string.calendar_v2_legend_return))
                            Legend(MarkKind.LATE, stringResource(R.string.calendar_v2_legend_late))
                        }
                    }
                    ExpandButton(collapsed = state.collapsed, onClick = viewModel::toggleCollapsed)
                }
                Spacer(Modifier.fillMaxWidth().height(8.dp).background(DS.Colors.Background))
            }
            stickyHeader(key = "day") {
                DayHeader(
                    state.selectedKey, todayKey, state.counts,
                    // #1740: Tất cả · Giao · Trả · Chưa soạn đồ with their counts, when the day has orders
                    filterCounts = if (!state.dayLoading && state.dayError == null && state.rows.isNotEmpty()) CalendarLogic.filterCounts(state.rows) else null,
                    filter = state.filter,
                    onFilter = viewModel::setFilter,
                )
            }
            when {
                state.dayLoading -> item(key = "loading") {
                    Box(Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(28.dp))
                    }
                }
                state.dayError != null -> item(key = "error") {
                    Text(
                        (state.dayError?.takeIf { it.isNotBlank() } ?: stringResource(R.string.calendar_v2_error)) + "\n" + stringResource(R.string.retry),
                        color = DS.Colors.TextMuted, fontSize = DS.TextSize.Body, textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.retryDay() }.padding(28.dp),
                    )
                }
                state.visibleRows.isEmpty() -> item(key = "empty") {
                    Text(
                        // #1740: the day has orders, only not of the chosen kind
                        stringResource(if (state.rows.isEmpty()) R.string.calendar_v2_empty else R.string.calendar_v2_filter_empty),
                        color = DS.Colors.TextMuted, fontSize = DS.TextSize.Body,
                        textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(28.dp),
                    )
                }
                else -> items(state.visibleRows, key = { "${it.kind}-${it.order.id}" }) { row ->
                    val rowState = CalendarLogic.rowState(row)
                    DayRow(
                        row,
                        state = rowState,
                        // #1740: the row's Giao đồ / Nhận trả (new detail only) and the tappable ready chip (orders.update)
                        onQuickAction = onStartAction?.let { start -> { action -> start(row.order.id, action) } },
                        onToggleReady = if (canToggleReady && rowState == CalendarRowState.Action(RowQuickAction.HAND_OVER)) {
                            { ready ->
                                viewModel.setReady(row.order.id, ready) {
                                    Toast.makeText(context, AppError.from(it).message, Toast.LENGTH_SHORT).show()
                                }
                            }
                        } else {
                            null
                        },
                        expansion = itemsExpansion,
                    ) { onOpenOrder(row.order.id) }
                    ThinDivider()
                }
            }
            item(key = "bottom") { Spacer(Modifier.height(24.dp)) }
        }
    }
}

private enum class MarkKind { HAND_OVER, RETURN, LATE }

@Composable
private fun Mark(kind: MarkKind) {
    val base = Modifier.size(7.dp)
    when (kind) {
        MarkKind.HAND_OVER -> Box(base.clip(CircleShape).background(DS.Colors.Primary))
        MarkKind.RETURN -> Box(base.border(2.dp, ReturnRing, CircleShape))
        MarkKind.LATE -> Box(base.clip(RoundedCornerShape(2.dp)).background(V2Colors.Danger))
    }
}

@Composable
private fun Legend(kind: MarkKind, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Mark(kind)
        Text(label, fontSize = DS.TextSize.Pill, color = DS.Colors.TextMuted)
    }
}

@Composable
private fun DayCell(cell: CalendarCell, marks: CalendarDayMarks, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val label = formatDayShort(LocalDate.parse(cell.key))
    val (fill, textColor) = when {
        cell.isToday && cell.inMonth -> DS.Colors.Text to Color.White
        selected && cell.inMonth -> DS.Status.HandOver.fill to DS.Status.HandOver.text
        cell.inMonth -> Color.Transparent to DS.Colors.Text
        else -> Color.Transparent to OtherMonth
    }
    Column(
        modifier
            .padding(horizontal = 2.dp)
            .height(46.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(fill)
            .then(
                if (cell.inMonth) Modifier.clickable(onClick = onClick).semantics {
                    role = Role.Button
                    this.selected = selected
                    contentDescription = label
                } else Modifier,
            ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            cell.day.toString(), fontSize = DS.TextSize.Body, color = textColor,
            fontWeight = if ((cell.isToday || selected) && cell.inMonth) FontWeight.Bold else FontWeight.Normal,
        )
        Spacer(Modifier.height(3.dp))
        Row(Modifier.height(7.dp), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
            if (cell.inMonth) {
                if (marks.handOver) Mark(MarkKind.HAND_OVER)
                if (marks.returning) Mark(MarkKind.RETURN)
                if (marks.lateReturn) Mark(MarkKind.LATE)
            }
        }
    }
}

/** #1740: "Xem cả tháng ⌄" under the week, "Thu gọn ⌃" under the month */
@Composable
private fun ExpandButton(collapsed: Boolean, onClick: () -> Unit) {
    val title = stringResource(if (collapsed) R.string.calendar_v2_show_month else R.string.calendar_v2_collapse)
    val color = Color(0xFF475569)
    Row(
        Modifier.fillMaxWidth().height(36.dp).clickable(onClick = onClick)
            .semantics(mergeDescendants = true) {
                testTag = "calendar.expand"
                role = Role.Button
            },
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = color)
        Spacer(Modifier.width(4.dp))
        Icon(
            if (collapsed) Icons.Outlined.KeyboardArrowDown else Icons.Outlined.KeyboardArrowUp,
            contentDescription = null, tint = color, modifier = Modifier.size(16.dp),
        )
    }
}

/** #1740: one chip per filter, "Tất cả 5" (selected: dark fill); scrolls sideways when the words are long */
@Composable
private fun FilterChips(counts: Map<CalendarDayFilter, Int>, selected: CalendarDayFilter, onSelect: (CalendarDayFilter) -> Unit) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CalendarDayFilter.entries.forEachIndexed { index, kind ->
            val label = stringResource(
                when (kind) {
                    CalendarDayFilter.ALL -> R.string.calendar_v2_filter_all
                    CalendarDayFilter.HAND_OVER -> R.string.calendar_v2_legend_hand_over
                    CalendarDayFilter.TAKE_BACK -> R.string.calendar_v2_legend_return
                    CalendarDayFilter.NOT_PREPARED -> R.string.orders_v2_not_prepared
                },
            )
            val isSelected = kind == selected
            Row(
                Modifier
                    .height(32.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(if (isSelected) DS.Colors.Text else DS.Colors.Surface)
                    .then(if (isSelected) Modifier else Modifier.border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(16.dp)))
                    .clickable { if (!isSelected) onSelect(kind) }
                    .padding(horizontal = 12.dp)
                    .semantics(mergeDescendants = true) {
                        testTag = "calendar.filter.$index"
                        role = Role.Button
                        this.selected = isSelected
                    },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.Medium, color = if (isSelected) Color.White else DS.Colors.Text)) { append("$label ") }
                        withStyle(SpanStyle(color = if (isSelected) Color.White.copy(alpha = 0.8f) else DS.Colors.TextMuted)) { append("${counts[kind] ?: 0}") }
                    },
                    fontSize = DS.TextSize.Secondary, maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun DayHeader(
    selectedKey: String,
    todayKey: String,
    counts: com.anyrent.pos.domain.calendar.CalendarMonthCounts?,
    filterCounts: Map<CalendarDayFilter, Int>? = null,
    filter: CalendarDayFilter = CalendarDayFilter.ALL,
    onFilter: (CalendarDayFilter) -> Unit = {},
) {
    val isToday = selectedKey == todayKey
    val dayLabel = formatDayShort(LocalDate.parse(selectedKey))
    val title = if (isToday) "${stringResource(R.string.calendar_v2_today).uppercase()} · $dayLabel" else dayLabel.uppercase()
    val day = counts?.byDate?.get(selectedKey)
    val late = counts?.lateReturns ?: 0
    val lateText = if (isToday && late > 0) stringResource(R.string.calendar_v2_late_count, late) else null
    val rest = stringResource(R.string.calendar_v2_day_counts, day?.pickups ?: 0, day?.returns ?: 0)
    Column(Modifier.fillMaxWidth().background(V2Colors.Section)) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = Color(0xFF334155), modifier = Modifier.weight(1f))
            Text(
                buildAnnotatedString {
                    if (lateText != null) {
                        withStyle(SpanStyle(color = V2Colors.Danger, fontWeight = FontWeight.SemiBold)) { append(lateText) }
                        append(" · ")
                    }
                    append(rest)
                },
                fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
            )
        }
        filterCounts?.let {
            FilterChips(it, filter, onFilter)
            Spacer(Modifier.height(10.dp))
        }
        ThinDivider()
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun DayRow(
    row: CalendarDayRow,
    state: CalendarRowState,
    onQuickAction: ((RowQuickAction) -> Unit)?,
    onToggleReady: ((Boolean) -> Unit)?,
    expansion: RowItemsExpansion?,
    onClick: () -> Unit,
) {
    var itemsOpen by rememberItemsOpen(row.order.id, expansion)
    val items = row.order.items
    // #891 (owner): the day-task tag keeps its light colours (a task, not an order status)
    val pill = if (row.kind == CalendarRowKind.HAND_OVER) DS.Status.HandOver else DS.Status.Return
    val tag = stringResource(if (row.kind == CalendarRowKind.HAND_OVER) R.string.orders_hand_over else R.string.calendar_v2_tag_return)
    val (pickupLabel, returnLabel) = com.anyrent.pos.ui.orders.v2.chipLabels()
    val ready = stringResource(R.string.calendar_v2_ready)
    val notPrepared = stringResource(R.string.orders_v2_not_prepared)
    val received = stringResource(R.string.orders_v2_status_items_received)
    // #893 (owner, mockup "Lịch"): lean row like Việc cần làm: line 1 name + the tag; line 2 the day task's date chip
    // and, on hand-overs, "Sẵn sàng giao" / "Chưa soạn đồ"; right the total and the note under it. No "#code · tạo".
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = DS.TouchTarget).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(DS.Gap.OrderRowLine)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    row.order.customerName?.takeIf { it.isNotBlank() } ?: row.order.orderNumber,
                    fontSize = DS.TextSize.Name, fontWeight = FontWeight.Medium, color = DS.Colors.Text, maxLines = 1,
                    overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                // #1740 (owner, 07/12): the Giao đồ / Nhận trả button where the tag was; "✓ Đã giao" / "✓ Đã trả" once done
                when {
                    state is CalendarRowState.Action && onQuickAction != null ->
                        RowActionButton(state.action, collect = CalendarLogic.settleCollects(row)) { onQuickAction(state.action) }
                    state == CalendarRowState.HandedOver || state == CalendarRowState.Returned -> Text(
                        "✓ " + stringResource(if (state == CalendarRowState.HandedOver) R.string.calendar_v2_handed_over else R.string.calendar_v2_returned),
                        fontSize = DS.TextSize.Pill, fontWeight = FontWeight.Bold, color = DS.Status.Done.text, maxLines = 1,
                        modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(DS.Status.Done.fill).padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                    else -> Text(
                        tag, fontSize = DS.TextSize.Pill, fontWeight = FontWeight.Bold, color = pill.text,
                        modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(pill.fill).padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                androidx.compose.foundation.layout.FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    CalendarLogic.rowChips(row, canToggleReady = onToggleReady != null).forEach { chip ->
                        // #1740: the tappable "Chưa soạn đồ" / "Sẵn sàng giao" (same look, only the tap is new)
                        if (chip.tappable && onToggleReady != null) {
                            ReadyToggleChip(chip.kind == CalendarLogic.RowChipKind.READY, onToggleReady)
                            return@forEach
                        }
                        // #1008 (owner): the date chip shows its icon then the date (the shared order-row chip)
                        val (text, colors) = when (chip.kind) {
                            CalendarLogic.RowChipKind.NOT_PREPARED -> {
                                // #1032 (owner): the order-row warning: box icon + orange text, no box
                                RowWarningText(notPrepared, RowWarning.NOT_PREPARED)
                                return@forEach
                            }
                            CalendarLogic.RowChipKind.PICKUP -> {
                                com.anyrent.pos.ui.orders.v2.DateChip(OrderRowDates.ChipKind.PICKUP, chip.date.orEmpty(), "$pickupLabel ${chip.date}", DS.TextSize.Secondary, FontWeight.Medium)
                                return@forEach
                            }
                            CalendarLogic.RowChipKind.RETURN -> {
                                com.anyrent.pos.ui.orders.v2.DateChip(OrderRowDates.ChipKind.RETURN, chip.date.orEmpty(), "$returnLabel ${chip.date}", DS.TextSize.Secondary, FontWeight.Medium)
                                return@forEach
                            }
                            CalendarLogic.RowChipKind.READY -> ready to DS.Status.Done
                            CalendarLogic.RowChipKind.RECEIVED -> received to DS.Status.Done // #1752
                        }
                        Text(
                            text, fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Medium, color = colors.text, maxLines = 1,
                            modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(colors.fill).padding(horizontal = 8.dp, vertical = 4.dp),
                        )
                    }
                    // #1740: "N món ⌄" after the chips
                    if (items.isNotEmpty()) RowItemsChip(items.size, itemsOpen) { itemsOpen = !itemsOpen }
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(formatMoneyVnd(row.order.totalAmount), fontSize = DS.TextSize.Name, fontWeight = FontWeight.Medium, color = DS.Colors.Text)
                    // Board Lich: late days (+ stored fee), else what to give back or still to collect (#390)
                    val note = when (val n = CalendarLogic.note(row)) {
                        is CalendarNote.Late -> {
                            // #1032 (owner, mockup "Lịch › đơn trễ: icon"): the order-row late warning (clock, small red
                            // text, not bold, no box), then " · phí N" in grey; TalkBack reads "Trễ N ngày · phí N" as before
                            val late = pluralStringResource(R.plurals.orders_late_days, n.days, n.days)
                            val fee = n.fee?.let { RowWarning.feeSuffix(stringResource(R.string.calendar_v2_fee, formatMoneyVnd(it))) }
                            RowWarningText(late, RowWarning.LATE, suffix = fee, padded = false)
                            null
                        }
                        is CalendarNote.Refund -> stringResource(R.string.orders_v2_pay_refund, formatMoneyVnd(n.amount)) to DS.Status.Return.text
                        is CalendarNote.Due -> stringResource(R.string.orders_v2_pay_due, formatMoneyVnd(n.amount)) to DS.Status.Waiting.text
                        CalendarNote.None -> null
                    }
                    note?.let { (text, color) ->
                        Text(text, fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.SemiBold, color = color, maxLines = 1)
                    }
                }
            }
        }
        RowItemsBoxIfOpen(items, itemsOpen, DS.Gap.OrderRowLine)
    }
}
