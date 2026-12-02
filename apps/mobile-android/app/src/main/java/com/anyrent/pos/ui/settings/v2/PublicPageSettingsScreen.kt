package com.anyrent.pos.ui.settings.v2

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.anyrent.pos.R
import com.anyrent.pos.data.PublicPriceApi
import com.anyrent.pos.data.PublicPriceStore
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.settings.PublicPriceMode
import com.anyrent.pos.domain.settings.PublicPriceSetting
import com.anyrent.pos.domain.settings.PublicPriceSettings
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.deposit.DepositFullScreen
import com.anyrent.pos.ui.home.v2.ThinDivider
import com.anyrent.pos.ui.theme.DS
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * #1710 Cài đặt › Trang công khai (iOS is the reference): "Hiện giá trên trang shop" (`showPublicPrice`) and, while it is on,
 * "Cách tính giá" (Theo lần / Theo block ngày, `publicPriceMode`), both `PUT /api/settings/merchant`. Basic plan owners have
 * no web, so they set them here. Every role sees the screen; only the shop owner changes it, the others see it dimmed.
 * A change shows at once and goes back if the save fails.
 */
@Composable
internal fun PublicPageSettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val canEdit = PublicPriceSetting.canEdit(SessionStore.role)
    val failedText = stringResource(R.string.settings_v2_allow_overlap_failed)
    val settings by PublicPriceStore.settings.collectAsState()
    var error by remember { mutableStateOf<String?>(null) }
    var loadFailed by remember { mutableStateOf(false) }
    var reloadKey by remember { mutableStateOf(0) }
    var saving by remember { mutableStateOf(false) }

    fun fail(failure: Throwable) {
        // 403 INSUFFICIENT_PERMISSIONS and other known codes read as their message; anything else as a plain retry
        val id = ApiErrorMessages.stringId(AppError.from(failure).code)
        error = if (id != 0) context.getString(id) else failedText
    }

    // Read on every open; a failure keeps what is cached, and only an empty screen offers "Thử lại"
    LaunchedEffect(reloadKey) {
        loadFailed = false
        loadFailed = PublicPriceStore.refresh(force = true) == null
    }

    fun save(next: PublicPriceSettings, call: () -> Result<PublicPriceSettings?>) {
        if (saving || !canEdit) return
        saving = true
        scope.launch {
            val result = PublicPriceStore.save(next) { withContext(Dispatchers.IO) { call() } }
            saving = false
            result.onFailure(::fail)
        }
    }

    DepositFullScreen(stringResource(R.string.public_page_settings_row), onBack = onBack) {
        val current = settings
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            when {
                current != null -> {
                    SettingSwitchRow(
                        title = stringResource(R.string.public_price_show_title),
                        hint = stringResource(R.string.public_price_show_hint),
                        checked = current.showPublicPrice,
                        canEdit = canEdit,
                        saving = saving,
                        tag = "settings.publicPage.showPrice",
                        onChange = { on -> save(current.copy(showPublicPrice = on)) { PublicPriceApi.saveShowPublicPrice(on) } },
                    )
                    if (current.showPublicPrice) {
                        Text(
                            stringResource(R.string.public_price_mode_header).uppercase(),
                            fontSize = DS.TextSize.Pill, fontWeight = FontWeight.Bold, color = DS.Colors.TextMuted,
                            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 18.dp, bottom = 4.dp),
                        )
                        // Theo lần, Theo ngày, Theo block ngày: the enum order
                        PublicPriceMode.entries.forEach { mode ->
                            val (title, hint) = when (mode) {
                                PublicPriceMode.FIXED -> R.string.public_price_mode_fixed to R.string.public_price_mode_fixed_hint
                                PublicPriceMode.DAILY -> R.string.v2_price_per_day to R.string.public_price_mode_daily_hint
                                PublicPriceMode.BLOCK -> R.string.public_price_mode_block to R.string.public_price_mode_block_hint
                            }
                            ModeRow(
                                title = stringResource(title),
                                hint = stringResource(hint),
                                selected = current.mode == mode,
                                canEdit = canEdit,
                                saving = saving,
                                tag = "settings.publicPage.mode." + mode.api.lowercase(),
                            ) { save(current.copy(mode = mode)) { PublicPriceApi.saveMode(mode) } }
                        }
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(stringResource(R.string.public_price_mode_footer), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
                            if (current.mode == null) {
                                Text(
                                    stringResource(R.string.public_price_mode_unset), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                                    modifier = Modifier.testTag("settings.publicPage.unset"),
                                )
                            }
                        }
                    }
                }
                loadFailed -> Column(
                    Modifier.fillMaxWidth().padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(failedText, fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted)
                    Text(
                        stringResource(R.string.retry), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary,
                        modifier = Modifier.clickable { reloadKey++ }.padding(8.dp),
                    )
                }
                else -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                }
            }
        }
    }
    error?.let { message -> AppAlertError(message = message, onDismiss = { error = null }) }
}

/** One choice of "Cách tính giá": title, explanation and a check mark; dimmed and not tappable for a role that cannot change it */
@Composable
private fun ModeRow(title: String, hint: String, selected: Boolean, canEdit: Boolean, saving: Boolean, tag: String, onSelect: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .selectable(selected = selected, enabled = canEdit && !saving && !selected, role = Role.RadioButton, onClick = onSelect)
            .testTag(tag)
            .heightIn(min = 64.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .alpha(if (canEdit) 1f else 0.45f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, fontSize = DS.TextSize.Body, color = DS.Colors.Text)
            Text(hint, fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
        }
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = DS.Colors.Primary, modifier = Modifier.size(22.dp))
        }
    }
    ThinDivider()
}
