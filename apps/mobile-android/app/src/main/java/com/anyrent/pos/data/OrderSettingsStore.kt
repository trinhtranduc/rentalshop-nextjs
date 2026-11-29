package com.anyrent.pos.data

import com.anyrent.pos.domain.orders.PastDatesSetting
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

/** `/api/settings/orders` (#1698): the shop's "Cho chọn ngày quá khứ". Blocking calls; run them off the main thread. */
object OrderSettingsApi {
    private val json = "application/json; charset=utf-8".toMediaType()

    /** GET (every role) */
    fun read(): Result<Boolean> =
        runCatching { PastDatesSetting.fromResponse(ApiClient.get().authedGet(PastDatesSetting.PATH)) }

    /** PUT (shop owner only, 403 for others). Answers the saved value. */
    fun save(allow: Boolean): Result<Boolean> = runCatching {
        PastDatesSetting.fromResponse(
            ApiClient.get().authedPut(PastDatesSetting.PATH, PastDatesSetting.body(allow).toString().toRequestBody(json)),
        )
    }
}

/**
 * The shop's "Cho chọn ngày quá khứ" as the new-order screen sees it. It is OFF until a read answered `true`, so an
 * unloaded or failed read keeps the rule of #1685; a later failed read leaves the last answer alone. In memory only:
 * a shop owner can change it from another phone, so every cart read it again (at most every [MIN_GAP_MS]).
 */
object OrderSettingsStore {
    const val MIN_GAP_MS = 30_000L

    private val _allowPastDates = MutableStateFlow(false)
    val allowPastDates: StateFlow<Boolean> = _allowPastDates.asStateFlow()

    /** The value in effect right now */
    val allowPast: Boolean get() = _allowPastDates.value

    private var lastReadAt = 0L

    /** A read or a save answered with the setting in effect */
    fun didRead(value: Boolean) {
        _allowPastDates.value = value
    }

    /** Reads the setting unless one was read in the last [MIN_GAP_MS] (or [force]). Returns the value in effect. */
    suspend fun refresh(
        force: Boolean = false,
        now: () -> Long = System::currentTimeMillis,
        fetch: suspend () -> Result<Boolean> = { withContext(Dispatchers.IO) { OrderSettingsApi.read() } },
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
        lastReadAt = 0L
    }
}
