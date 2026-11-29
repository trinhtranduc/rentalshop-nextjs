package com.anyrent.pos.data

import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** #1698 — the new-order screen's copy of the shop setting: off until read, a failed read changes nothing, light cache */
class OrderSettingsStoreTest {
    @Before fun setUp() = OrderSettingsStore.reset()
    @After fun tearDown() = OrderSettingsStore.reset()

    @Test fun `off before any read`() {
        assertFalse(OrderSettingsStore.allowPast)
    }

    @Test fun `a read of true turns it on and a read of false turns it off`() = runTest {
        assertTrue(OrderSettingsStore.refresh(now = { 0L + 1 }) { Result.success(true) })
        assertTrue(OrderSettingsStore.allowPast)
        assertFalse(OrderSettingsStore.refresh(force = true) { Result.success(false) })
        assertFalse(OrderSettingsStore.allowPast)
    }

    @Test fun `a failed read stays off when nothing was read`() = runTest {
        assertFalse(OrderSettingsStore.refresh { Result.failure(RuntimeException("offline")) })
        assertFalse(OrderSettingsStore.allowPast)
    }

    @Test fun `a failed read keeps the last answer and is retried at once`() = runTest {
        var calls = 0
        OrderSettingsStore.refresh(now = { 1_000L }) { calls++; Result.success(true) }
        // 31 s later, the read fails: still on
        assertTrue(OrderSettingsStore.refresh(now = { 32_000L }) { calls++; Result.failure(RuntimeException("offline")) })
        // a failure is not cached: the next call asks again
        assertTrue(OrderSettingsStore.refresh(now = { 32_001L }) { calls++; Result.success(true) })
        assertEquals(3, calls)
    }

    @Test fun `a second read within the gap is not asked again`() = runTest {
        var calls = 0
        OrderSettingsStore.refresh(now = { 1_000L }) { calls++; Result.success(true) }
        OrderSettingsStore.refresh(now = { 1_000L + OrderSettingsStore.MIN_GAP_MS - 1 }) { calls++; Result.success(false) }
        assertEquals(1, calls)
        assertTrue(OrderSettingsStore.allowPast)
        OrderSettingsStore.refresh(now = { 1_000L + OrderSettingsStore.MIN_GAP_MS }) { calls++; Result.success(false) }
        assertEquals(2, calls)
        assertFalse(OrderSettingsStore.allowPast)
    }

    @Test fun `reset (logout) goes back to off and forgets the read time`() = runTest {
        OrderSettingsStore.refresh(now = { 1_000L }) { Result.success(true) }
        OrderSettingsStore.reset()
        assertFalse(OrderSettingsStore.allowPast)
        var calls = 0
        OrderSettingsStore.refresh(now = { 1_001L }) { calls++; Result.success(false) }
        assertEquals(1, calls)
    }
}
