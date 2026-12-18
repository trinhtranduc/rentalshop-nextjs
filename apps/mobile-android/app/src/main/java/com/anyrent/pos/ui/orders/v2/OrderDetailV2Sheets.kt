package com.anyrent.pos.ui.orders.v2

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.anyrent.pos.R
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.domain.orders.ItemsReceivedLogic
import com.anyrent.pos.domain.orders.OrderDetailLogic
import com.anyrent.pos.ui.common.formatMoneyVnd
import com.anyrent.pos.ui.theme.DS

/** Hand-over sheet (board Giao-do): what to collect now by the API rule, then PICKUPED */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HandOverSheet(
    detail: OrderDetail,
    busy: Boolean,
    onDismiss: () -> Unit,
    /** "Hủy": drops the photos chosen. Tapping outside keeps them for when the sheet opens again */
    onCancel: () -> Unit,
    onConfirm: (papers: String, securityDeposit: Double) -> Unit,
    photoBlock: @Composable () -> Unit,
) {
    val s = detail.summary
    // Optional papers and security deposit, prefilled from the order (#427)
    var papers by remember { mutableStateOf(detail.collateralDetails.orEmpty()) }
    var depositText by remember { mutableStateOf(detail.securityDeposit.toLong().takeIf { it > 0 }?.toString().orEmpty()) }
    val securityDeposit = depositText.toDoubleOrNull() ?: 0.0
    val money = OrderDetailLogic.handOver(s.totalAmount, s.depositAmount, securityDeposit, detail.balancePayments())
    val working = busy
    SheetFrame(onDismiss = { if (!working) onDismiss() }) {
        OrderSheetTitle(
            stringResource(R.string.order_sheet_title_hand_over),
            stringResource(
                R.string.detail_hand_over_subtitle,
                s.customerName.orEmpty(),
                "#${s.orderNumber}",
                "${shortDay(s.pickupPlanAt)} → ${shortDay(s.returnPlanAt)}",
            ),
        )
        // #1418 layout A: the photo block is always there, above the fields
        photoBlock()
        OutlinedTextField(
            value = papers,
            onValueChange = { papers = it.take(200) },
            label = { Text(stringResource(R.string.detail_hand_over_papers)) },
            placeholder = { Text(stringResource(R.string.detail_hand_over_papers_hint)) },
            singleLine = true,
            // Same id as iOS `accessibilityIdentifier` so one Maestro flow taps it on both apps (#448)
            modifier = Modifier.fillMaxWidth().testTag("handOver.papers"),
        )
        FeeField(
            stringResource(R.string.detail_hand_over_deposit), depositText, { depositText = it },
            Modifier.fillMaxWidth().testTag("handOver.securityDeposit"),
        )
        MoneyBox {
            MoneyRow(stringResource(R.string.total), formatMoneyVnd(money.total))
            if (money.deposit > 0) MoneyRow(stringResource(R.string.detail_deposit_paid), formatMoneyVnd(-money.deposit))
            if (money.collateralMoney > 0) MoneyRow(stringResource(R.string.detail_collateral_money), "+" + formatMoneyVnd(money.collateralMoney))
            if (money.paidBefore > 0) MoneyRow(stringResource(R.string.detail_paid_before), formatMoneyVnd(-money.paidBefore))
            MoneyRow(stringResource(R.string.detail_collect_now), formatMoneyVnd(money.collectNow), total = true)
        }
        // No payment method: like iOS, hand-over records no payment; the API works the balance out (#448)
        SheetButtons(
            confirm = if (money.collectNow > 0) {
                stringResource(R.string.detail_handed_over_collect, formatMoneyVnd(money.collectNow))
            } else {
                stringResource(R.string.detail_handed_over)
            },
            enabled = !working,
            onDismiss = onCancel,
            onConfirm = { onConfirm(papers, securityDeposit) },
        )
    }
}

/** #1279 edit sheet (mockup G36-G39): papers and collateral of a picked-up order; status stays PICKUPED */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CollateralEditSheet(
    detail: OrderDetail,
    busy: Boolean,
    onDismiss: () -> Unit,
    onSave: (papers: String, securityDeposit: Double) -> Unit,
) {
    val s = detail.summary
    var papers by remember { mutableStateOf(detail.collateralDetails.orEmpty()) }
    var depositText by remember { mutableStateOf(detail.securityDeposit.toLong().takeIf { it > 0 }?.toString().orEmpty()) }
    SheetFrame(onDismiss = { if (!busy) onDismiss() }) {
        OrderSheetTitle(
            stringResource(R.string.order_sheet_title_collateral),
            "#${s.orderNumber} · ${s.customerName.orEmpty()}",
        )
        OutlinedTextField(
            value = papers,
            onValueChange = { papers = it.take(200) },
            label = { Text(stringResource(R.string.detail_hand_over_papers)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("collateralEdit.papers"),
        )
        FeeField(
            stringResource(R.string.detail_hand_over_deposit), depositText, { depositText = it },
            Modifier.fillMaxWidth().testTag("collateralEdit.securityDeposit"),
        )
        Text(
            stringResource(R.string.detail_collateral_edit_warning),
            fontSize = DS.TextSize.Secondary, color = Color(0xFFB45309),
        )
        SheetButtons(
            confirm = stringResource(R.string.save),
            enabled = !busy,
            onDismiss = onDismiss,
            onConfirm = { onSave(papers, depositText.toDoubleOrNull() ?: 0.0) },
        )
    }
}

/**
 * Return sheet (board Nhan-tra): late and damage fees, what to give back or collect, then RETURNED.
 * #1744: the tick "Đã nhận đủ đồ", the note (required when the tick is off) and "Nhận đồ, trả sau" above Huỷ | Trả khách;
 * on an order whose items are already back ("Trả tiền") a green line says who took them and when, and the sheet only settles.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ReturnSheet(
    detail: OrderDetail,
    busy: Boolean,
    /** #1419 the hand-over photos, to compare; null shows the sheet as it was */
    comparePhotos: (@Composable () -> Unit)? = null,
    onDismiss: () -> Unit,
    /** [note]: the return note typed in the sheet (#1744, "" when none or when the sheet only settles) */
    onConfirm: (lateFee: Double, damageFee: Double, note: String, onError: (String) -> Unit) -> Unit,
    /** #1744 "Nhận đồ, trả sau": everything came back (tick), the note, the surcharge typed */
    onReceive: (complete: Boolean, note: String, surcharge: Double) -> Unit = { _, _, _ -> },
    /** #1762 "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" under the money box: closes the sheet and opens Sửa đơn; null = no link */
    onEdit: (() -> Unit)? = null,
) {
    val s = detail.summary
    // #1494 one "Phụ thu" instead of "Phí trễ" + "Phụ phí": it starts at the saved total and is sent as damageFee with lateFee 0
    var surchargeText by remember { mutableStateOf((detail.lateFee + detail.damageFee).toLong().takeIf { it > 0 }?.toString().orEmpty()) }
    var error by remember { mutableStateOf<String?>(null) }
    val surcharge = surchargeText.toDoubleOrNull() ?: 0.0
    val money = OrderDetailLogic.returnMoney(
        0.0, surcharge, detail.securityDeposit, detail.balancePayments(), s.depositAmount, s.totalAmount, detail.pickupTotalAmount,
    )
    // #1744: a received order is never late
    val lateDays = OrdersHomeLogic.lateDays(
        s.orderType, s.status, OrdersHomeLogic.parseInstant(s.pickupPlanAt), OrdersHomeLogic.parseInstant(s.returnPlanAt),
        itemsReceivedAt = s.itemsReceivedAt,
    )
    // #1744: the items are back already ("Trả tiền"): the sheet only settles the money; else it offers "Nhận đồ, trả sau"
    val settlesOnly = s.itemsReceived
    var itemsComplete by remember { mutableStateOf(true) }
    var noteText by remember { mutableStateOf(detail.returnNotes.orEmpty()) }
    val canReceive = ItemsReceivedLogic.canReceive(itemsComplete, noteText)
    val working = busy
    SheetFrame(onDismiss = { if (!working) onDismiss() }) {
        OrderSheetTitle(
            stringResource(R.string.order_sheet_title_return),
            if (lateDays > 0) {
                pluralStringResource(R.plurals.detail_return_late_subtitle, lateDays, s.customerName.orEmpty(), "#${s.orderNumber}", lateDays)
            } else {
                stringResource(
                    R.string.detail_hand_over_subtitle,
                    s.customerName.orEmpty(),
                    "#${s.orderNumber}",
                    "${shortDay(s.pickupPlanAt)} → ${shortDay(s.returnPlanAt)}",
                )
            },
        )
        SheetItems(detail)
        comparePhotos?.let { Column { it() } }
        if (settlesOnly) {
            ReceivedSummary(detail)
        } else {
            ReceiveBox(
                complete = itemsComplete,
                onToggle = { itemsComplete = !itemsComplete },
                note = noteText,
                onNote = { noteText = it.take(500) },
                showHint = !canReceive,
            )
        }
        FeeField(stringResource(R.string.surcharge), surchargeText, { surchargeText = it }, Modifier.fillMaxWidth())
        MoneyBox {
            MoneyRow(stringResource(R.string.surcharge), formatMoneyVnd(money.fees))
            // #1750: a Gia hạn's extra rent (+) or a total lowered after hand-over (−)
            if (money.rentChange != 0.0) {
                MoneyRow(
                    stringResource(R.string.detail_rent_change),
                    if (money.rentChange > 0) "+" + formatMoneyVnd(money.rentChange) else formatMoneyVnd(money.rentChange),
                )
            }
            if (money.collateralMoney > 0) MoneyRow(stringResource(R.string.detail_collateral_held), formatMoneyVnd(-money.collateralMoney))
            if (money.settledBefore > 0) MoneyRow(stringResource(R.string.detail_settled_before), formatMoneyVnd(-money.settledBefore))
            if (money.excessDeposit > 0) MoneyRow(stringResource(R.string.detail_excess_deposit), formatMoneyVnd(-money.excessDeposit))
            if (money.refund > 0) {
                MoneyRow(stringResource(R.string.detail_give_back), formatMoneyVnd(money.refund), total = true, valueColor = DS.Status.Done.text)
            } else {
                MoneyRow(stringResource(R.string.detail_collect_more), formatMoneyVnd(money.collect), total = true)
            }
        }
        if (onEdit != null) {
            Text(
                stringResource(R.string.detail_return_edit_link),
                fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary,
                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).clickable(enabled = !working, onClick = onEdit)
                    .testTag("order.return.editLink").padding(vertical = 10.dp),
            )
        }
        detail.collateralDetails?.takeIf { it.isNotBlank() }?.let {
            Text("${stringResource(R.string.collateral)}: $it", fontSize = DS.TextSize.Body, color = DS.Colors.Text)
        }
        // No payment method: like iOS, the return records no payment (#448)
        error?.let { Text(it, color = DS.Status.Late.text, fontSize = DS.TextSize.Secondary) }
        // #1744 "Nhận đồ, trả sau" above Huỷ | Trả khách; off while the tick is off and the note empty
        if (!settlesOnly) {
            OutlinedButton(
                onClick = { onReceive(itemsComplete, noteText.trim(), surcharge) },
                enabled = !working && canReceive,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("order.return.later"),
                shape = RoundedCornerShape(14.dp),
                border = androidx.compose.foundation.BorderStroke(1.dp, if (canReceive) DS.Colors.Primary else DS.Colors.Border),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = DS.Colors.Primary),
            ) {
                Text(stringResource(R.string.order_receive_later), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold)
            }
        }
        SheetButtons(
            confirm = when {
                money.refund > 0 -> stringResource(R.string.detail_received_refund, formatMoneyVnd(money.refund))
                money.collect > 0 -> stringResource(R.string.detail_received_collect, formatMoneyVnd(money.collect))
                else -> stringResource(R.string.detail_received)
            },
            enabled = !working,
            onDismiss = onDismiss,
            onConfirm = {
                error = null
                onConfirm(0.0, surcharge, if (settlesOnly) "" else noteText.trim()) { error = it }
            },
        )
    }
}

/** #1744 "☑ Đã nhận đủ đồ" and the note under it; unticked, the note says what is missing and is required */
@Composable
private fun ReceiveBox(complete: Boolean, onToggle: () -> Unit, note: String, onNote: (String) -> Unit, showHint: Boolean) {
    Column(
        Modifier
            .fillMaxWidth()
            .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(14.dp))
            .padding(start = 4.dp, end = 12.dp, top = 2.dp, bottom = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .clickable(role = Role.Checkbox, onClick = onToggle)
                .testTag("order.return.complete"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = complete, onCheckedChange = null, modifier = Modifier.padding(horizontal = 8.dp))
            Text(stringResource(R.string.order_receive_complete), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = DS.Colors.Text)
        }
        OutlinedTextField(
            value = note,
            onValueChange = onNote,
            placeholder = {
                Text(stringResource(if (complete) R.string.order_receive_note_optional else R.string.order_receive_note_missing))
            },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp).testTag("order.return.note"),
        )
        if (showHint) {
            Text(
                stringResource(R.string.order_receive_note_required),
                fontSize = DS.TextSize.Secondary, color = Color(0xFFB91C1C),
                modifier = Modifier.padding(start = 8.dp).testTag("order.return.noteHint"),
            )
        }
    }
}

/** #1744 "✓ Đã nhận đồ · Lan · 03/12/26 14:00" and "Đủ đồ · Bẩn vạt váy" in place of the tick and the note */
@Composable
private fun ReceivedSummary(detail: OrderDetail) {
    val s = detail.summary
    val by = ItemsReceivedLogic.byLine(s.itemsReceivedByName, OrdersHomeLogic.parseInstant(s.itemsReceivedAt))
    Column(
        Modifier
            .fillMaxWidth()
            .background(Color(0xFFECFDF5), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFFA7F3D0), RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp)
            .testTag("order.return.received"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            "✓ " + listOfNotNull(stringResource(R.string.order_receive_done), by).joinToString(" · "),
            fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = Color(0xFF047857),
        )
        Text(
            ItemsReceivedLogic.state(
                s.itemsComplete, detail.returnNotes,
                stringResource(R.string.order_received_complete), stringResource(R.string.order_received_missing),
            ),
            fontSize = DS.TextSize.Body,
            color = if (s.itemsComplete == false) ReceivedInk else DS.Colors.Text,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalComposeUiApi::class)
@Composable
private fun SheetFrame(onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = DS.Colors.Surface,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                // A sheet is its own window: expose test tags as resource ids here too (#448)
                .semantics { testTagsAsResourceId = true }
                .navigationBarsPadding()
                // #1395: on a small phone the buttons stay reachable above the keyboard
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content,
        )
    }
}

/**
 * #1395: the title of an order-detail sheet (iOS `V2.sheetTitle`). One style and place on every sheet: it wraps instead of
 * clipping; [subtitle] keeps the order or stage number; [trailing] is the ⋯ sheet's close button.
 */
@Composable
internal fun OrderSheetTitle(title: String, subtitle: String? = null, trailing: (@Composable () -> Unit)? = null) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DS.Gap.LineTight)) {
            Text(
                title, fontSize = DS.TextSize.Amount, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                modifier = Modifier.semantics { heading() },
            )
            subtitle?.let { Text(it, fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted) }
        }
        trailing?.invoke()
    }
}

@Composable
private fun SheetItems(detail: OrderDetail) {
    Column {
        detail.items.forEach { item ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Thumb(item.imageUrl, 40.dp)
                Text(item.productName ?: "—", fontSize = DS.TextSize.Body, modifier = Modifier.weight(1f))
                Text("× ${item.quantity}", fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted)
            }
        }
    }
}

@Composable
private fun MoneyBox(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(Color(0xFFF8FAFC), RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 6.dp),
        content = content,
    )
}

@Composable
private fun FeeField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier) {
    OutlinedTextField(
        value = value,
        onValueChange = { onChange(it.filter(Char::isDigit).take(12)) },
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = modifier,
    )
}

@Composable
private fun SheetButtons(confirm: String, enabled: Boolean, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SecondaryBarButton(stringResource(R.string.cancel), Modifier.weight(1f), true, onClick = onDismiss)
        PrimaryBarButton(confirm, Modifier.weight(2f), enabled, onConfirm)
    }
}
