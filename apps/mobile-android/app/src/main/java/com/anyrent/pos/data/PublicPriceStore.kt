package com.anyrent.pos.data

import com.anyrent.pos.domain.settings.PublicPriceMode
import com.anyrent.pos.domain.settings.PublicPriceSetting
import com.anyrent.pos.domain.settings.PublicPriceSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * #1710 "Hiện giá trên trang shop" and "Cách tính giá": GET /api/users/profile (every role) and PUT /api/settings/merchant
 * (shop owner, 403 for the others). Blocking calls; run them off the main thread. A null value = the answer had no merchant.
 */
object PublicPriceApi {
    private val json = "application/json; charset=utf-8".toMediaType()

    fun read(): Result<PublicPriceSettings?> =
        runCatching { PublicPriceSetting.fromResponse(ApiClient.get().authedGet(PublicPriceSetting.PROFILE_PATH)) }

    /** PUT `{ showPublicPrice }` alone: the mode is not touched */
    fun saveShowPublicPrice(on: Boolean): Result<PublicPriceSettings?> = put(PublicPriceSetting.showBody(on))

    /** PUT `{ publicPriceMode }` alone */
    fun saveMode(mode: PublicPriceMode): Result<PublicPriceSettings?> = put(PublicPriceSetting.modeBody(mode))

    private fun put(body: JSONObject): Result<PublicPriceSettings?> = runCatching {
        PublicPriceSetting.fromResponse(ApiClient.get().authedPut(PublicPriceSetting.PATH, body.toString().toRequestBody(json)))
    }
}

/**
 * The shop's public-page price settings as the app sees them: null until a read answered (the product detail then shows no
 * "Trang shop đang hiện" line). In memory only; Cài đặt › Trang công khai reads them on open, the product detail at most every
 * [MIN_GAP_MS]. A save shows its value at once and goes back to the previous one if it fails.
 */
object PublicPriceStore {
    const val MIN_GAP_MS = 60_000L

    private val _settings = MutableStateFlow<PublicPriceSettings?>(null)
    val settings: StateFlow<PublicPriceSettings?> = _settings.asStateFlow()

    /** The value in effect right now (null = unknown) */
    val current: PublicPriceSettings? get() = _settings.value

    /** A read that answers while a save is on its way does not overwrite the value being saved */
    @Volatile var saving: Boolean = false
        private set

    private var lastReadAt = 0L

    /** Reads unless read in the last [MIN_GAP_MS] (or [force]); a failed read or one without a merchant keeps the value, and a failure is retried on the next call */
    suspend fun refresh(
        force: Boolean = false,
        now: () -> Long = System::currentTimeMillis,
        fetch: suspend () -> Result<PublicPriceSettings?> = { withContext(Dispatchers.IO) { PublicPriceApi.read() } },
    ): PublicPriceSettings? {
        val at = now()
        if (!force && lastReadAt != 0L && at - lastReadAt < MIN_GAP_MS) return current
        fetch()
            .onSuccess { value ->
                lastReadAt = at
                if (value != null && !saving) _settings.value = value
            }
            .onFailure { lastReadAt = 0L }
        return current
    }

    /** Shows [next] at once, runs [call]; keeps what the API saved, or goes back to the previous value on a failure */
    suspend fun save(next: PublicPriceSettings, call: suspend () -> Result<PublicPriceSettings?>): Result<PublicPriceSettings?> {
        val previous = _settings.value
        _settings.value = next
        saving = true
        val result = try {
            call()
        } finally {
            saving = false
        }
        result
            .onSuccess { saved -> _settings.value = saved ?: next }
            .onFailure { _settings.value = previous }
        return result
    }

    /** Logout / tests */
    fun reset() {
        _settings.value = null
        saving = false
        lastReadAt = 0L
    }
}
