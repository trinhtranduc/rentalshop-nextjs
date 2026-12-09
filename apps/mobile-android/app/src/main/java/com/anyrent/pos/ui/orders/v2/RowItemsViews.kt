package com.anyrent.pos.ui.orders.v2

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.ArrowOutward
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.anyrent.pos.R
import com.anyrent.pos.domain.orders.RowItem
import com.anyrent.pos.domain.orders.RowQuickAction
import com.anyrent.pos.ui.theme.DS

/** #1740 (mockup "Bản trước · A"): colours of the "N món" chip and box (iOS RowItemsChip / RowItemsBox) */
internal object RowItemsColors {
    val ClosedFill = Color(0xFFF1F5F9)
    val ClosedText = Color(0xFF334155)
    val OpenFill = Color(0xFFDBEAFE)
    val OpenText = Color(0xFF1D4ED8)
    val BoxFill = Color(0xFFF8FAFC)
    val BoxBorder = Color(0xFFE2E8F0)
    /** "↩ Nhận trả" (the hand-over button is the primary blue) */
    val ReturnFill = Color(0xFF6D28D9)
}

/**
 * #1740: the rows whose "N món" box is open, by order id, held by the screen (iOS `RowItemsExpansion`). One state per
 * order: a tap recomposes only that row, never the whole list. Saved with the screen (back from a detail keeps it).
 */
class RowItemsExpansion(openIds: Collection<Int> = emptyList()) {
    private val states = HashMap<Int, MutableState<Boolean>>().apply { openIds.forEach { put(it, mutableStateOf(true)) } }

    /** The row's own state; read it only inside the row */
    fun state(orderId: Int): MutableState<Boolean> = states.getOrPut(orderId) { mutableStateOf(false) }

    fun isOpen(orderId: Int): Boolean = states[orderId]?.value == true

    fun toggle(orderId: Int) {
        val state = state(orderId)
        state.value = !state.value
    }

    val openIds: List<Int> get() = states.filterValues { it.value }.keys.sorted()

    companion object {
        val Saver: Saver<RowItemsExpansion, List<Int>> = Saver(save = { it.openIds }, restore = { RowItemsExpansion(it) })
    }
}

/** #1740: one expansion per screen */
@Composable
fun rememberRowItemsExpansion(): RowItemsExpansion = rememberSaveable(saver = RowItemsExpansion.Saver) { RowItemsExpansion() }

/** #1740: the open state of a row's box: the screen's [expansion], else the row's own (a list without one) */
@Composable
internal fun rememberItemsOpen(orderId: Int, expansion: RowItemsExpansion? = null): MutableState<Boolean> {
    val own = rememberSaveable(orderId) { mutableStateOf(false) }
    return expansion?.state(orderId) ?: own
}

/** #1740: "3 món ⌄": grey while closed, blue while open; the chevron turns; the touch area grows to 48dp (Compose touch bounds) */
@Composable
internal fun RowItemsChip(count: Int, open: Boolean, onToggle: () -> Unit) {
    val text = pluralStringResource(R.plurals.orders_row_items, count, count)
    val state = stringResource(if (open) R.string.orders_row_items_open else R.string.orders_row_items_closed)
    val spec = tween<Color>(RowItemsMotion.MILLIS)
    val color by animateColorAsState(if (open) RowItemsColors.OpenText else RowItemsColors.ClosedText, spec, label = "itemsChipText")
    val fill by animateColorAsState(if (open) RowItemsColors.OpenFill else RowItemsColors.ClosedFill, spec, label = "itemsChipFill")
    val turn by animateFloatAsState(if (open) 180f else 0f, tween(RowItemsMotion.MILLIS), label = "itemsChevron")
    val iconSize = with(LocalDensity.current) { 13.sp.toDp() }
    Row(
        Modifier
            .clip(RoundedCornerShape(7.dp))
            .background(fill)
            .clickable(onClick = onToggle)
            .padding(start = 8.dp, end = 6.dp, top = 3.dp, bottom = 3.dp)
            .clearAndSetSemantics {
                testTag = "order.row.items"
                contentDescription = text
                stateDescription = state
                role = Role.Button
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(text, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = color, maxLines = 1)
        Icon(
            Icons.Outlined.KeyboardArrowDown,
            contentDescription = null, tint = color, modifier = Modifier.size(iconSize).rotate(turn),
        )
    }
}

/** #1740 (owner: smooth): the box grows with the row and fades in; the rows below slide with it */
internal object RowItemsMotion {
    const val MILLIS = 280
}

/** #1740: the opened box: one line per item, "× qty" on the right, the item note in grey under the name. No price. */
@Composable
internal fun RowItemsBox(items: List<RowItem>, modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(RowItemsColors.BoxFill)
            .border(1.dp, RowItemsColors.BoxBorder, RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .testTag("order.row.itemsBox"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items.forEach { item ->
            val spoken = listOfNotNull(item.name, "× ${item.quantity}", item.note).joinToString(", ")
            Column(Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = spoken }, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        item.name, fontSize = DS.TextSize.Body, color = DS.Colors.Text, maxLines = 1,
                        overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                    Text("× ${item.quantity}", fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Medium, color = DS.Colors.Text, maxLines = 1)
                }
                item.note?.let {
                    Text(it, fontSize = 13.sp, color = OrderRowMetaColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** #1740: the box under a row while its chip is open: it grows with the row (clipped inside it) and fades */
@Composable
internal fun RowItemsBoxIfOpen(items: List<RowItem>, open: Boolean, topGap: androidx.compose.ui.unit.Dp) {
    AnimatedVisibility(
        visible = open && items.isNotEmpty(),
        enter = expandVertically(tween(RowItemsMotion.MILLIS), expandFrom = Alignment.Top) + fadeIn(tween(RowItemsMotion.MILLIS)),
        exit = shrinkVertically(tween(RowItemsMotion.MILLIS), shrinkTowards = Alignment.Top) + fadeOut(tween(RowItemsMotion.MILLIS)),
    ) {
        // The gap above the box is part of it, so nothing jumps when it appears
        RowItemsBox(items, Modifier.padding(top = topGap))
    }
}

/**
 * #1740 (owner, 07/12): "↗ Giao đồ" (blue) / "↩ Nhận trả" (purple) where the task tag was (Việc cần làm, Lịch thuê).
 * #1744 (owner 09/12): "Hoàn tiền" (blue) of a rental whose items came back, "Thu tiền" when [collect] (the customer pays more).
 */
@Composable
internal fun RowActionButton(action: RowQuickAction, collect: Boolean = false, onClick: () -> Unit) {
    val title = stringResource(
        when (action) {
            RowQuickAction.HAND_OVER -> R.string.detail_hand_over
            RowQuickAction.TAKE_RETURN -> R.string.detail_take_return
            RowQuickAction.SETTLE -> if (collect) R.string.orders_v2_tag_settle_collect else R.string.orders_v2_tag_settle
        },
    )
    val iconSize = with(LocalDensity.current) { DS.TextSize.Secondary.toDp() }
    Row(
        Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (action == RowQuickAction.TAKE_RETURN) RowItemsColors.ReturnFill else DS.Colors.Primary)
            .clickable(onClick = onClick)
            .padding(start = 10.dp, end = 12.dp, top = 6.dp, bottom = 6.dp)
            .clearAndSetSemantics {
                testTag = "order.row.action"
                contentDescription = title
                role = Role.Button
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(
            when (action) {
                RowQuickAction.HAND_OVER -> Icons.Outlined.ArrowOutward
                RowQuickAction.TAKE_RETURN -> Icons.AutoMirrored.Outlined.Undo
                RowQuickAction.SETTLE -> Icons.Outlined.Payments
            },
            contentDescription = null, tint = Color.White, modifier = Modifier.size(iconSize),
        )
        Text(title, fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = Color.White, maxLines = 1)
    }
}

/**
 * #1740 (owner 08/12, spec 10): the tappable "Chưa soạn đồ" / "Sẵn sàng giao". Each keeps its old look ("Chưa soạn đồ":
 * box icon + orange text, no box; "Sẵn sàng giao": the green chip); only the tap is new. A tap sends the other value.
 */
@Composable
internal fun ReadyToggleChip(ready: Boolean, onToggle: (Boolean) -> Unit) {
    val text = stringResource(if (ready) R.string.calendar_v2_ready else R.string.orders_v2_not_prepared)
    val tag = if (ready) "order.row.ready" else "order.row.notPrepared"
    if (ready) {
        Text(
            text, fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Medium, color = DS.Status.Done.text, maxLines = 1,
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(DS.Status.Done.fill)
                .clickable { onToggle(false) }
                .padding(horizontal = 8.dp, vertical = 4.dp)
                .semantics {
                    testTag = tag
                    role = Role.Button
                },
        )
    } else {
        Box(
            Modifier
                .clickable { onToggle(true) }
                .semantics(mergeDescendants = true) {
                    testTag = tag
                    role = Role.Button
                },
        ) { RowWarningText(text, RowWarning.NOT_PREPARED) }
    }
}
