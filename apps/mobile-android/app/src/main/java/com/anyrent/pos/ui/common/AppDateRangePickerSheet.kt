package com.anyrent.pos.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowForward
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.DateRangePickerState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.anyrent.pos.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/**
 * Shared calendar range sheet used by cart rental dates, export, and Overview custom range.
 * Header matches option sheets: title + hairline, Confirm at the bottom.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
@Suppress("UNUSED_PARAMETER")
fun AppDateRangePickerSheet(
    title: String,
    subtitle: String,
    startLabel: String,
    endLabel: String,
    initialStart: LocalDate?,
    initialEnd: LocalDate?,
    onDismiss: () -> Unit,
    onConfirm: (LocalDate, LocalDate) -> Unit,
    minDate: LocalDate? = null,
    maxDate: LocalDate? = null,
    /** #1767: a day before [minDate] that stays selectable (the pickup day of the order being edited) */
    keepDate: LocalDate? = null,
) {
    val rangeState = rememberDateRangePickerState(
        initialSelectedStartDateMillis = initialStart?.toUtcMillis(),
        initialSelectedEndDateMillis = initialEnd?.toUtcMillis(),
        selectableDates = remember(minDate, maxDate, keepDate) {
            BoundedSelectableDates(minDate, maxDate, keepDate)
        },
    )
    val formatter = remember { DateTimeFormatter.ofPattern("dd/MM/yy") } // #888
    val canConfirm = rangeState.selectedStartDateMillis != null &&
        rangeState.selectedEndDateMillis != null

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        dragHandle = {
            Box(
                Modifier
                    .padding(top = 8.dp)
                    .fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .size(width = 36.dp, height = 5.dp)
                        .background(
                            MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.32f),
                            RoundedCornerShape(2.5.dp),
                        ),
                )
            }
        },
        containerColor = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
        tonalElevation = 0.dp,
        scrimColor = Color.Black.copy(alpha = 0.32f),
        // Expanded calendar would otherwise add status-bar insets and push the title down.
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding(),
        ) {
            AppSheetHeader(title = title)
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(top = 16.dp, bottom = 20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                ) {
                    Row(
                        Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            Icons.Default.CalendarMonth,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurface,
                        )
                        Column(Modifier.weight(1f).padding(start = 12.dp)) {
                            Text(
                                startLabel,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                rangeState.selectedStartDateMillis.toDisplayDate(formatter),
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                        Icon(
                            Icons.Default.ArrowForward,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurface,
                        )
                        Column(Modifier.weight(1f).padding(start = 16.dp)) {
                            Text(
                                endLabel,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                rangeState.selectedEndDateMillis.toDisplayDate(formatter),
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }

                AppRangeCalendar(rangeState, Modifier.fillMaxWidth().height(420.dp))

                AppPrimaryButton(
                    text = stringResource(R.string.confirm),
                    enabled = canConfirm,
                    onClick = {
                        val startUtc = rangeState.selectedStartDateMillis ?: return@AppPrimaryButton
                        val endUtc = rangeState.selectedEndDateMillis ?: return@AppPrimaryButton
                        onConfirm(startUtc.toLocalDateUtc(), endUtc.toLocalDateUtc())
                    },
                )
            }
        }
    }
}

/** The rental-dates calendar (cart, export, Overview) — also inside Gia hạn (#696), so both look the same */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppRangeCalendar(state: DateRangePickerState, modifier: Modifier = Modifier) {
    DateRangePicker(
        state = state,
        modifier = modifier,
        title = null,
        headline = null,
        showModeToggle = false,
        colors = DatePickerDefaults.colors(
            containerColor = Color.White,
            selectedDayContainerColor = MaterialTheme.colorScheme.onSurface,
            selectedDayContentColor = Color.White,
            // #696: Gia hạn keeps the pickup selected though it cannot be tapped; draw it like any selected day
            disabledSelectedDayContainerColor = MaterialTheme.colorScheme.onSurface,
            disabledSelectedDayContentColor = Color.White,
            todayContentColor = MaterialTheme.colorScheme.onSurface,
            todayDateBorderColor = MaterialTheme.colorScheme.onSurface,
            dayInSelectionRangeContainerColor =
                MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f),
            dayInSelectionRangeContentColor = MaterialTheme.colorScheme.onSurface,
            selectedYearContainerColor = MaterialTheme.colorScheme.onSurface,
            selectedYearContentColor = Color.White,
            currentYearContentColor = MaterialTheme.colorScheme.onSurface,
            navigationContentColor = MaterialTheme.colorScheme.onSurface,
            headlineContentColor = MaterialTheme.colorScheme.onSurface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            weekdayContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
            subheadContentColor = MaterialTheme.colorScheme.onSurface,
        ),
    )
}

internal fun LocalDate.toUtcMillis(): Long =
    atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

internal fun Long.toLocalDateUtc(): LocalDate =
    Instant.ofEpochMilli(this).atZone(ZoneOffset.UTC).toLocalDate()

private fun Long?.toDisplayDate(formatter: DateTimeFormatter): String =
    this?.toLocalDateUtc()?.format(formatter) ?: "—"

/** A day the range calendar lets the user tap: inside [minDate]…[maxDate], or [keepDate] (#1767) even before [minDate] */
internal fun isSelectableDay(date: LocalDate, minDate: LocalDate?, maxDate: LocalDate?, keepDate: LocalDate? = null): Boolean {
    if (minDate != null && date.isBefore(minDate) && date != keepDate) return false
    if (maxDate != null && date.isAfter(maxDate)) return false
    return true
}

@OptIn(ExperimentalMaterial3Api::class)
private class BoundedSelectableDates(
    private val minDate: LocalDate?,
    private val maxDate: LocalDate?,
    private val keepDate: LocalDate? = null,
) : SelectableDates {
    override fun isSelectableDate(utcTimeMillis: Long): Boolean =
        isSelectableDay(utcTimeMillis.toLocalDateUtc(), minDate, maxDate, keepDate)

    override fun isSelectableYear(year: Int): Boolean {
        if (minDate != null && year < minDate.year && year != keepDate?.year) return false
        if (maxDate != null && year > maxDate.year) return false
        return true
    }
}
