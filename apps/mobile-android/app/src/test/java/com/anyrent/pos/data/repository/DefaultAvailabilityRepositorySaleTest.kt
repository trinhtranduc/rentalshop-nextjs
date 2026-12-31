package com.anyrent.pos.data.repository

import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.domain.availability.AvailabilityRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/**
 * #1856: the sale cart sends `forSale: true` and reads `saleAvailable` / `saleConflict` of each result. Without
 * `forSale` the request is the one before, and an answer without the fields (older server) reads as null.
 */
class DefaultAvailabilityRepositorySaleTest {
    private val batchBody = resource("availability/batch-availability-results.json")
    private val bodies = mutableListOf<String>()
    private val day = LocalDate.of(2026, 12, 29)

    @Test
    fun `a sale asks forSale and reads saleAvailable and saleConflict`() {
        val answer = JSONObject(batchBody).apply {
            val results = getJSONObject("data").getJSONArray("results")
            results.getJSONObject(0).put("saleAvailable", 2).put("saleConflict", JSONObject.NULL)
            results.getJSONObject(1).put("saleAvailable", 1).put(
                "saleConflict",
                JSONObject()
                    .put("productId", 62).put("productName", "Váy cưới").put("requested", 2).put("available", 1)
                    .put("days", JSONArray().put("2027-01-05").put("2027-01-06"))
                    .put("orderNumbers", JSONArray().put("482113")),
            )
        }.toString()
        val repo = repository(answer)

        val result = runBlocking {
            repo.checkBatchAvailability(
                requests = listOf(AvailabilityRequest(31, 1), AvailabilityRequest(62, 2)),
                startDate = day, endDate = day, excludeOrderId = 900, forSale = true,
            )
        }

        val sent = JSONObject(bodies.single())
        assertTrue(sent.getBoolean("forSale"))
        assertEquals(900, sent.getInt("excludeOrderId"))
        assertEquals(2, sent.getJSONArray("products").getJSONObject(1).getInt("quantity"))
        assertEquals(2, result.getValue(31).saleAvailable)
        assertNull(result.getValue(31).saleConflict)
        val p62 = result.getValue(62)
        assertEquals(1, p62.saleAvailable)
        val conflict = requireNotNull(p62.saleConflict)
        assertEquals(62, conflict.productId)
        assertEquals(2, conflict.requested)
        assertEquals(1, conflict.available)
        assertEquals(listOf(LocalDate.of(2027, 1, 5), LocalDate.of(2027, 1, 6)), conflict.days)
        assertEquals(listOf("482113"), conflict.orderNumbers)
        // the rest of the answer reads as before
        assertEquals(1, p62.effectivelyAvailable)
        assertFalse(p62.isAvailable)
    }

    @Test
    fun `saleAvailable null means no rental holds the product`() {
        val answer = JSONObject(batchBody).apply {
            getJSONObject("data").getJSONArray("results").getJSONObject(0)
                .put("saleAvailable", JSONObject.NULL).put("saleConflict", JSONObject.NULL)
        }.toString()
        val result = runBlocking {
            repository(answer).checkBatchAvailability(listOf(AvailabilityRequest(31, 1)), day, day, forSale = true)
        }
        assertNull(result.getValue(31).saleAvailable)
        assertNull(result.getValue(31).saleConflict)
    }

    @Test
    fun `a rental asks no forSale, and an answer without the fields reads as null`() {
        val result = runBlocking {
            repository(batchBody).checkBatchAvailability(listOf(AvailabilityRequest(31, 1)), day, day)
        }
        assertFalse(JSONObject(bodies.single()).has("forSale"))
        assertNull(result.getValue(31).saleAvailable)
        assertNull(result.getValue(31).saleConflict)
    }

    private fun repository(body: String): DefaultAvailabilityRepository {
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                request.body?.let { sent -> bodies += Buffer().also { sent.writeTo(it) }.readUtf8() }
                Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("Test response")
                    .body(body.toResponseBody("application/json".toMediaType()))
                    .build()
            }
            .build()
        val api = ApiClient(
            baseUrl = "https://example.test",
            tokenProvider = { "token" },
            onUnauthorized = {},
            client = client,
            appVersion = "test",
        )
        return DefaultAvailabilityRepository(
            api = api,
            outletIdProvider = { 2 },
            roleProvider = { "MERCHANT" },
            ioDispatcher = Dispatchers.Unconfined,
        )
    }

    private fun resource(name: String): String =
        requireNotNull(javaClass.classLoader?.getResource(name)) { "missing fixture $name" }.readText()
}
