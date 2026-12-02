package com.anyrent.pos.ui.settings.v2

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.anyrent.pos.R
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.OrderSettingsApi
import com.anyrent.pos.data.OrderSettingsStore
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.orders.PastDatesSetting
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.deposit.DepositFullScreen
import com.anyrent.pos.ui.home.v2.ThinDivider
import com.anyrent.pos.ui.theme.DS
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Cài đặt › Đơn hàng (#1698; iOS is the reference): "Cho đặt trùng lịch" (#518, saved with `PUT /api/settings/merchant`,
 * unchanged), "Cho chọn ngày quá khứ" and "Hiện đủ số điện thoại ở danh sách đơn" (#1706; both `PUT /api/settings/orders`).
 * Every role sees them; only the shop owner changes them, the others see the switches dimmed. A switch saves at once and
 * shows its new value while saving.
 */
@Composable
internal fun OrdersSettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val canEdit = PastDatesSetting.canEdit(SessionStore.role)
    val failedText = stringResource(R.string.settings_v2_allow_overlap_failed)
    var error by remember { mutableStateOf<String?>(null) }

    fun fail(failure: Throwable) {
        // 403 INSUFFICIENT_PERMISSIONS and other known codes read as their message; anything else as a plain retry
        val id = ApiErrorMessages.stringId(AppError.from(failure).code)
        error = if (id != 0) context.getString(id) else failedText
    }

    // #518: cached from the profile, re-read by the settings list for the owner
    val allowOverlap by SessionStore.allowOverlappingOrdersFlow.collectAsState()
    var overlapPending by remember { mutableStateOf<Boolean?>(null) }
    fun setAllowOverlap(value: Boolean) {
        if (overlapPending != null) return
        overlapPending = value
        scope.launch {
            val result = withContext(Dispatchers.IO) { ApiClient.get().setAllowOverlappingOrders(value) }
            overlapPending = null // success: the session holds the saved value; failure: back to the cached value
            result.onFailure(::fail)
        }
    }

    // #1698: read when the screen opens; the value is the one new orders use
    val allowPast by OrderSettingsStore.allowPastDates.collectAsState()
    var pastPending by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(Unit) { OrderSettingsStore.refresh(force = true) }
    fun setAllowPast(value: Boolean) {
        if (pastPending != null) return
        pastPending = value
        scope.launch {
            val result = withContext(Dispatchers.IO) { OrderSettingsApi.save(value) }
            pastPending = null
            result.onSuccess { OrderSettingsStore.didRead(it) }.onFailure(::fail)
        }
    }

    // #1706: the order rows follow it as soon as it changes (optimistic); a failed save puts it back
    val showFullPhone by OrderSettingsStore.showFullPhone.collectAsState()
    var phonePending by remember { mutableStateOf<Boolean?>(null) }
    fun setShowFullPhone(value: Boolean) {
        if (phonePending != null) return
        val previous = OrderSettingsStore.fullPhone
        phonePending = value
        OrderSettingsStore.setShowFullPhone(value)
        scope.launch {
            val result = withContext(Dispatchers.IO) { OrderSettingsApi.saveShowFullPhone(value) }
            phonePending = null
            result.onSuccess { OrderSettingsStore.didRead(it) }.onFailure {
                OrderSettingsStore.setShowFullPhone(previous)
                fail(it)
            }
        }
    }

    DepositFullScreen(stringResource(R.string.settings_v2_group_orders), onBack = onBack) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            SettingSwitchRow(
                title = stringResource(R.string.settings_v2_allow_overlap),
                hint = stringResource(R.string.settings_v2_allow_overlap_hint),
                checked = overlapPending ?: allowOverlap,
                canEdit = canEdit,
                saving = overlapPending != null,
                tag = "settings.orders.allowOverlap",
                onChange = ::setAllowOverlap,
            )
            SettingSwitchRow(
                title = stringResource(R.string.settings_v2_allow_past),
                hint = stringResource(R.string.settings_v2_allow_past_hint),
                checked = pastPending ?: allowPast,
                canEdit = canEdit,
                saving = pastPending != null,
                tag = "settings.orders.allowPast",
                onChange = ::setAllowPast,
            )
            SettingSwitchRow(
                title = stringResource(R.string.settings_v2_show_full_phone),
                hint = stringResource(R.string.settings_v2_show_full_phone_hint),
                checked = phonePending ?: showFullPhone,
                canEdit = canEdit,
                saving = phonePending != null,
                tag = "settings.orders.showFullPhone",
                onChange = ::setShowFullPhone,
            )
        }
    }
    error?.let { message -> AppAlertError(message = message, onDismiss = { error = null }) }
}

/** Title, explanation and a switch that saves at once; dimmed and not tappable for a role that cannot change it (#1710 also Trang công khai) */
@Composable
internal fun SettingSwitchRow(
    title: String, hint: String, checked: Boolean, canEdit: Boolean, saving: Boolean, tag: String, onChange: (Boolean) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 8.dp).alpha(if (canEdit) 1f else 0.45f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, fontSize = DS.TextSize.Body, color = DS.Colors.Text)
            Text(hint, fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
        }
        Switch(
            checked = checked,
            enabled = canEdit && !saving,
            onCheckedChange = onChange,
            modifier = Modifier.testTag(tag),
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = Color(0xFF34C759),
                checkedBorderColor = Color(0xFF34C759),
            ),
        )
    }
    ThinDivider()
}
