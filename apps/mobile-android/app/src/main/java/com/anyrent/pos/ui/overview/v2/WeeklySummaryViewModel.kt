package com.anyrent.pos.ui.overview.v2

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.domain.overview.OverviewLogic
import com.anyrent.pos.domain.overview.WeeklySummary
import com.anyrent.pos.domain.overview.WeeklySummaryLogic
import com.anyrent.pos.domain.overview.WeeklySummaryPeriod
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** What the summary sheet shows */
sealed interface WeeklySheetPhase {
    /** "AI đang đọc số liệu tuần trước…" */
    data object Loading : WeeklySheetPhase

    /** READY (text and figures) or NO_ORDERS (empty state) */
    data class Shown(val summary: WeeklySummary) : WeeklySheetPhase

    /** "Chưa tạo được tóm tắt." + Thử lại */
    data object Failed : WeeklySheetPhase
}

data class WeeklySummaryState(
    /** GET answer: the button shows when it is `available`; null (not loaded, 403, any error) hides it */
    val summary: WeeklySummary? = null,
    /** #1619 GET `&period=month`; it counts only when the answer is a month ([WeeklySummaryLogic.hasMonth]) */
    val month: WeeklySummary? = null,
    val sheetOpen: Boolean = false,
    /** The week tab */
    val phase: WeeklySheetPhase = WeeklySheetPhase.Loading,
    /** #1619 the month tab */
    val monthPhase: WeeklySheetPhase = WeeklySheetPhase.Loading,
    /** #1619 the tab on screen */
    val tab: WeeklySummaryPeriod = WeeklySummaryPeriod.WEEK,
) {
    /** #1619 the sheet has the Tuần | Tháng tabs */
    val hasMonth: Boolean get() = WeeklySummaryLogic.hasMonth(month)

    val showsDot: Boolean get() = WeeklySummaryLogic.showsDot(summary, month)

    fun summaryOf(period: WeeklySummaryPeriod): WeeklySummary? = if (period == WeeklySummaryPeriod.MONTH) month else summary

    fun phaseOf(period: WeeklySummaryPeriod): WeeklySheetPhase = if (period == WeeklySummaryPeriod.MONTH) monthPhase else phase

    fun withPeriod(period: WeeklySummaryPeriod, phase: WeeklySheetPhase, summary: WeeklySummary? = summaryOf(period)): WeeklySummaryState =
        if (period == WeeklySummaryPeriod.MONTH) copy(month = summary, monthPhase = phase) else copy(summary = summary, phase = phase)
}

/**
 * #1612 "✦ Tóm tắt" on Tổng quan (owner and branch manager). GET once on load and on pull to refresh (never
 * calls AI); the sheet POSTs, which returns the stored summary or writes it now (one AI call, a few seconds).
 * #1619: the same for last month, in a second tab (week and month each have their own GET, POST and write).
 */
class WeeklySummaryViewModel(
    private val get: (WeeklySummaryPeriod) -> JSONObject = { ApiClient.get().authedGet(WeeklySummaryLogic.path(it)) },
    private val post: (WeeklySummaryPeriod) -> JSONObject = {
        ApiClient.get().authedPost(WeeklySummaryLogic.path(it), "{}".toRequestBody("application/json; charset=utf-8".toMediaType()))
    },
    role: String? = SessionStore.role,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) : ViewModel() {
    /** Roles that see revenue on Tổng quan; the API answers 403 for any other (the button then stays hidden) */
    private val enabled = OverviewLogic.showsRevenue(role)
    private val _state = MutableStateFlow(WeeklySummaryState())
    val state: StateFlow<WeeklySummaryState> = _state.asStateFlow()
    private var loadJob: Job? = null
    /** One write in flight per period */
    private val writeJobs = mutableMapOf<WeeklySummaryPeriod, Job>()
    /** Tabs already shown (and posted) since the sheet opened */
    private val shown = mutableSetOf<WeeklySummaryPeriod>()

    init {
        load()
    }

    /** GET week and month: button and red dot. Any week error hides the button; a month error hides the Tháng tab. */
    fun load() {
        if (!enabled) return
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            val week = async(io) { runCatching { parse(get(WeeklySummaryPeriod.WEEK)) } }
            val month = async(io) { runCatching { parse(get(WeeklySummaryPeriod.MONTH)) } }
            val answers = mapOf(WeeklySummaryPeriod.WEEK to week.await().getOrNull(), WeeklySummaryPeriod.MONTH to month.await().getOrNull())
            _state.update { state ->
                answers.entries.fold(state) { s, (period, answer) ->
                    // A sheet that already wrote this period's summary keeps its newer answer (no dot)
                    if (writeJobs[period]?.isActive == true) s else s.withPeriod(period, s.phaseOf(period), answer)
                }
            }
        }
    }

    /**
     * Tap on the button: opens on Tháng while last month is new, otherwise on Tuần (#1619). A stored summary shows
     * at once, otherwise the loading state; POST either way.
     */
    fun open() {
        shown.clear()
        val state = _state.value
        val tab = WeeklySummaryLogic.initialTab(state.month)
        _state.update { it.copy(sheetOpen = true, tab = tab) }
        show(tab)
    }

    /** #1619 Tuần | Tháng: a tab writes (POST) the first time it is shown, like the week on open */
    fun select(period: WeeklySummaryPeriod) {
        if (period == WeeklySummaryPeriod.MONTH && !_state.value.hasMonth) return
        _state.update { it.copy(tab = period) }
        show(period)
    }

    fun retry() {
        val tab = _state.value.tab
        _state.update { it.withPeriod(tab, WeeklySheetPhase.Loading) }
        write(tab)
    }

    private fun show(period: WeeklySummaryPeriod) {
        if (!shown.add(period)) return
        _state.update {
            val stored = it.summaryOf(period)
            it.withPeriod(period, if (WeeklySummaryLogic.isShowable(stored)) WeeklySheetPhase.Shown(stored!!) else WeeklySheetPhase.Loading)
        }
        write(period)
    }

    /** Closing does not cancel a write: the summary is still stored and the dot goes when it lands */
    fun close() {
        _state.update { it.copy(sheetOpen = false) }
    }

    private fun write(period: WeeklySummaryPeriod) {
        if (writeJobs[period]?.isActive == true) return
        writeJobs[period] = viewModelScope.launch {
            val answer = withContext(io) { runCatching { parse(post(period)) } }.getOrNull()
            _state.update { state ->
                when {
                    answer != null && WeeklySummaryLogic.isShowable(answer) -> state.withPeriod(period, WeeklySheetPhase.Shown(answer), answer)
                    // A failure keeps a stored summary already on screen
                    state.phaseOf(period) is WeeklySheetPhase.Shown -> state
                    else -> state.withPeriod(period, WeeklySheetPhase.Failed)
                }
            }
        }
    }

    private fun parse(json: JSONObject): WeeklySummary = WeeklySummaryLogic.fromJson(json.optJSONObject("data") ?: JSONObject())

    class Factory : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = WeeklySummaryViewModel() as T
    }
}
