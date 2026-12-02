package com.anyrent.pos.data

import com.anyrent.pos.domain.orders.PastDatesSetting
import com.anyrent.pos.domain.orders.RowPhoneSetting
import com.anyrent.pos.domain.orders.ShopOrderSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * `/api/settings/orders`: the shop's "Cho chọn ngày quá khứ" (#1698) and "Hiện đủ số điện thoại ở danh sách đơn" (#1706).
 * Blocking calls; run them off the main thread.
 */
object OrderSettingsApi {
    private val json = "application/json; charset=utf-8".toMediaType()

    /** GET (every role): both switches in one answer */
    fun read(): Result<ShopOrderSettings> =
        runCatching { ShopOrderSettings.fromResponse(ApiClient.get().authedGet(PastDatesSetting.PATH)) }

    /** PUT `{ allowPastDates }` (shop owner only, 403 for others). Answers the saved settings. */
    fun save(allow: Boolean): Result<ShopOrderSettings> = put(PastDatesSetting.body(allow))

    /** #1706 PUT `{ showFullPhone }` alone (shop owner only): the other switch is not touched */
    fun saveShowFullPhone(showFull: Boolean): Result<ShopOrderSettings> = put(RowPhoneSetting.body(showFull))

    private fun put(body: JSONObject): Result<ShopOrderSettings> = runCatching {
        ShopOrderSettings.fromResponse(ApiClient.get().authedPut(PastDatesSetting.PATH, body.toString().toRequestBody(json)))
    }
}

/**
 * The shop's order switches as the app sees them. Both are OFF until a read answered `true`, so an unloaded or failed
 * read keeps the rule of #1685 and the masked phone of #1706; a later failed read leaves the last answer alone. In memory
 * only: a shop owner can change them from another phone, so the cart and the orders tab read them again (at most every
 * [MIN_GAP_MS]).
 */
object OrderSettingsStore {
    const val MIN_GAP_MS = 30_000L

    private val _allowPastDates = MutableStateFlow(false)
    val allowPastDates: StateFlow<Boolean> = _allowPastDates.asStateFlow()

    /** The value in effect right now */
    val allowPast: Boolean get() = _allowPastDates.value

    /** #1706 order rows show the full phone (else `09xxxx099`) */
    private val _showFullPhone = MutableStateFlow(false)
    val showFullPhone: StateFlow<Boolean> = _showFullPhone.asStateFlow()
    val fullPhone: Boolean get() = _showFullPhone.value

    private var lastReadAt = 0L

    /** A read or a save answered with "Cho chọn ngày quá khứ" in effect */
    fun didRead(value: Boolean) {
        _allowPastDates.value = value
    }

    /** A read or a save answered with both switches in effect */
    fun didRead(settings: ShopOrderSettings) {
        _allowPastDates.value = settings.allowPastDates
        _showFullPhone.value = settings.showFullPhone
    }

    /** #1706 the owner's switch, shown at once while its save is on its way */
    fun setShowFullPhone(value: Boolean) {
        _showFullPhone.value = value
    }

    /** Reads the settings unless they were read in the last [MIN_GAP_MS] (or [force]). Returns "Cho chọn ngày quá khứ" in effect. */
    suspend fun refresh(
        force: Boolean = false,
        now: () -> Long = System::currentTimeMillis,
        fetch: suspend () -> Result<ShopOrderSettings> = { withContext(Dispatchers.IO) { OrderSettingsApi.read() } },
    ): Boolean {
        val at = now()
        if (!force && lastReadAt != 0L && at - lastReadAt < MIN_GAP_MS) return allowPast
        fetch().onSuccess {
            lastReadAt = at
            didRead(it)
        }
        return allowPast
    }

    /** Logout / tests */
    fun reset() {
        _allowPastDates.value = false
        _showFullPhone.value = false
        lastReadAt = 0L
    }
}
