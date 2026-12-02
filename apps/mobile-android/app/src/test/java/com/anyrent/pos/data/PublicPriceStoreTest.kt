package com.anyrent.pos.data

import com.anyrent.pos.domain.settings.PublicPriceMode
import com.anyrent.pos.domain.settings.PublicPriceSettings
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** #1710 — the app's copy of the public-page price settings: unknown until read, light cache, optimistic save with rollback */
class PublicPriceStoreTest {
    private val fixed = PublicPriceSettings(showPublicPrice = true, mode = PublicPriceMode.FIXED)
    private val block = PublicPriceSettings(showPublicPrice = true, mode = PublicPriceMode.BLOCK)

    @Before fun setUp() = PublicPriceStore.reset()
    @After fun tearDown() = PublicPriceStore.reset()

    @Test fun `unknown before any read`() {
        assertNull(PublicPriceStore.current)
    }

    @Test fun `a read sets the value and is not repeated within a minute unless forced`() = runTest {
        var calls = 0
        assertEquals(fixed, PublicPriceStore.refresh(now = { 1_000L }) { calls++; Result.success(fixed) })
        assertEquals(fixed, PublicPriceStore.refresh(now = { 30_000L }) { calls++; Result.success(block) })
        assertEquals(1, calls)
        assertEquals(block, PublicPriceStore.refresh(force = true, now = { 31_000L }) { calls++; Result.success(block) })
        assertEquals(2, calls)
        assertEquals(fixed, PublicPriceStore.refresh(now = { 31_000L + PublicPriceStore.MIN_GAP_MS }) { calls++; Result.success(fixed) })
        assertEquals(3, calls)
    }

    @Test fun `a failed read keeps the value and is retried at once`() = runTest {
        PublicPriceStore.refresh(now = { 1_000L }) { Result.success(fixed) }
        var calls = 0
        assertEquals(fixed, PublicPriceStore.refresh(force = true, now = { 2_000L }) { calls++; Result.failure(RuntimeException("offline")) })
        assertEquals(fixed, PublicPriceStore.refresh(now = { 3_000L }) { calls++; Result.failure(RuntimeException("offline")) })
        assertEquals("retried, the failure did not start the gap", 2, calls)
    }

    @Test fun `an answer without a merchant keeps the value`() = runTest {
        PublicPriceStore.refresh(now = { 1_000L }) { Result.success(fixed) }
        assertEquals(fixed, PublicPriceStore.refresh(force = true) { Result.success(null) })
    }

    @Test fun `a save shows at once and keeps what the API saved`() = runTest {
        PublicPriceStore.refresh(force = true) { Result.success(fixed) }
        var seenDuringCall: PublicPriceSettings? = null
        val result = PublicPriceStore.save(block) {
            seenDuringCall = PublicPriceStore.current
            assertTrue(PublicPriceStore.saving)
            Result.success(block)
        }
        assertTrue(result.isSuccess)
        assertEquals(block, seenDuringCall)
        assertEquals(block, PublicPriceStore.current)
        assertEquals(false, PublicPriceStore.saving)
    }

    @Test fun `saving the day mode keeps DAILY`() = runTest {
        PublicPriceStore.refresh(force = true) { Result.success(fixed) }
        val daily = PublicPriceSettings(showPublicPrice = true, mode = PublicPriceMode.DAILY)
        assertTrue(PublicPriceStore.save(daily) { Result.success(daily) }.isSuccess)
        assertEquals(daily, PublicPriceStore.current)
        // A failed switch from DAILY to BLOCK goes back to DAILY
        assertTrue(PublicPriceStore.save(block) { Result.failure(RuntimeException("offline")) }.isFailure)
        assertEquals(daily, PublicPriceStore.current)
    }

    @Test fun `a failed save goes back to the previous value`() = runTest {
        PublicPriceStore.refresh(force = true) { Result.success(fixed) }
        val result = PublicPriceStore.save(PublicPriceSettings(showPublicPrice = false, mode = PublicPriceMode.FIXED)) {
            Result.failure(RuntimeException("403"))
        }
        assertTrue(result.isFailure)
        assertEquals(fixed, PublicPriceStore.current)
    }

    @Test fun `a save answered without a merchant keeps the value it showed`() = runTest {
        PublicPriceStore.refresh(force = true) { Result.success(fixed) }
        PublicPriceStore.save(block) { Result.success(null) }
        assertEquals(block, PublicPriceStore.current)
    }

    @Test fun `sign-out clears it`() = runTest {
        PublicPriceStore.refresh(force = true) { Result.success(block) }
        PublicPriceStore.reset()
        assertNull(PublicPriceStore.current)
    }
}
