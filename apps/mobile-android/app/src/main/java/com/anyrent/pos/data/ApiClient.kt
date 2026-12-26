package com.anyrent.pos.data

import com.anyrent.pos.AnyRentApp
import com.anyrent.pos.BuildConfig
import com.anyrent.pos.data.model.CalendarDay
import com.anyrent.pos.data.model.Customer
import com.anyrent.pos.data.model.InboxNotification
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.model.optionalAmount
import com.anyrent.pos.data.model.PaymentEntry
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.data.model.ProductGroup
import com.anyrent.pos.data.model.ProductOutletStock
import com.anyrent.pos.data.model.PricingOption
import com.anyrent.pos.data.model.RankingItem
import com.anyrent.pos.data.model.StaffUser
import com.anyrent.pos.data.model.SubscriptionStatus
import com.anyrent.pos.data.model.TodayMetrics
import com.anyrent.pos.data.model.UserProfile
import com.anyrent.pos.data.repository.appConfigFromJson
import com.anyrent.pos.domain.appconfig.AppConfig
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.domain.settings.PlanRenewal
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.domain.history.ChangeHistory
import com.anyrent.pos.domain.orders.HandOverFields
import com.anyrent.pos.domain.settings.OverlapSetting
import com.anyrent.pos.domain.products.ImageSearchQuery
import com.anyrent.pos.domain.products.PricingTypes
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONException
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * OkHttp API client mirroring iOS BaseService paths.
 * Why one client: keeps auth + error mapping consistent across POS screens.
 */
class ApiClient(
    private val baseUrl: String = BuildConfig.API_BASE_URL.trimEnd('/'),
    private val tokenProvider: () -> String? = { SessionStore.accessToken },
    /** Called with the server's 401 code when the session is gone (not on a wrong password). */
    private val onUnauthorized: (code: String?) -> Unit = { code -> SessionStore.expireAuth(code) },
    private val client: OkHttpClient = defaultHttpClient(),
    /** Sent as `X-App-Version` so the API can tell app versions apart (minimum version, request logs) */
    private val appVersion: String = BuildConfig.VERSION_NAME,
    private val refreshTokenProvider: () -> String? = { SessionStore.refreshToken },
    private val onTokensRefreshed: (accessToken: String, refreshToken: String) -> Unit = { access, refresh ->
        SessionStore.accessToken = access
        SessionStore.refreshToken = refresh
    },
    private val deviceIdProvider: () -> String = { SessionStore.deviceId },
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    /** One refresh at a time; concurrent 401s wait and reuse the result. */
    private val refreshLock = Any()

    private sealed interface RefreshOutcome {
        data class Refreshed(val accessToken: String) : RefreshOutcome
        data class Rejected(val code: String?, val message: String) : RefreshOutcome
    }
    data class PageResult<T>(
        val items: List<T>,
        val hasMore: Boolean,
        val total: Int? = null,
        val unreadCount: Int? = null,
    )

    // -------------------------------------------------------------------------
    // Auth
    // -------------------------------------------------------------------------

    fun login(email: String, password: String): Result<UserProfile> = runCatching {
        // Match iOS AuthenticationService: POST /api/mobile/auth/login (1-hour token + refresh token, #344)
        val body = JSONObject()
            .put("email", email.trim())
            .put("password", password)
            .put("deviceId", deviceIdProvider())
            .toString()
            .toRequestBody(jsonMedia)

        val json = execute(post("/api/mobile/auth/login", body, authed = false))
        requireSuccess(json)
        val data = json.getJSONObject("data")
        val token = data.optString("token").ifBlank { data.optString("accessToken") }
        require(token.isNotBlank()) { "Missing access token" }
        SessionStore.accessToken = token
        SessionStore.refreshToken = data.optString("refreshToken").takeIf { it.isNotBlank() }

        val user = data.optJSONObject("user") ?: JSONObject()
        val profile = parseUserProfile(user)
        SessionStore.userName = profile.displayName
        SessionStore.email = profile.email
        // Persist for login prefill after logout (iOS LastLoginEmail).
        profile.email.takeIf { it.isNotBlank() }?.let { SessionStore.lastLoginEmail = it }
        SessionStore.role = profile.role
        SessionStore.userId = profile.id
        SessionStore.merchantId = profile.merchantId
        SessionStore.outletId = profile.outletId
        SessionStore.merchantName = profile.merchantName
        SessionStore.outletName = profile.outletName
        SessionStore.merchantPhone = profile.merchantPhone
        SessionStore.merchantAddress = profile.merchantAddress
        SessionStore.outletPhone = profile.outletPhone
        SessionStore.outletAddress = profile.outletAddress
        SessionStore.allowOverlappingOrders = profile.allowOverlappingOrders
        SessionStore.modules = profile.modules
        SessionStore.permissions = profile.permissions
        SessionStore.currency = profile.currency
        // #1199: a login without `merchant.depositMode` leaves it unknown; the screens read GET /api/settings/deposit
        SessionStore.depositMode = profile.depositMode
        // #1459: the plan's end, so this sign-in (and a later cold start) can open the expired screen first
        SessionStore.planPeriodEnd = user.optJSONObject("merchant")?.optJSONObject("subscription")
            ?.takeIf { it.has("currentPeriodEnd") && !it.isNull("currentPeriodEnd") }?.optString("currentPeriodEnd")
        com.anyrent.pos.billing.PurchasesManager.syncFromSession()
        CartStore.restoreFromDisk()
        profile
    }

    /**
     * #518: re-reads the shop setting "Cho tạo đơn khi trùng lịch" from GET /api/users/profile and caches it
     * (the owner may have changed it on the web). An answer without a merchant keeps the cached value.
     */
    fun refreshAllowOverlappingOrders(): Result<Boolean> = runCatching {
        val json = execute(get("$baseUrl/api/users/profile"))
        // #910: the same read refreshes the shop's modules (an answer without a merchant keeps them)
        modulesFromProfile(json)?.let { SessionStore.modules = it }
        val value = OverlapSetting.fromResponse(json) ?: SessionStore.allowOverlappingOrders
        SessionStore.allowOverlappingOrders = value
        value
    }

    /** #910: re-reads `merchant.modules` from GET /api/users/profile (Cài đặt shows the Chấm công row from it) */
    fun refreshModules(): Result<Set<String>> = runCatching {
        val json = execute(get("$baseUrl/api/users/profile"))
        val modules = modulesFromProfile(json) ?: SessionStore.modules
        SessionStore.modules = modules
        modules
    }

    /** #1124 the shop's "Đặt online" switch (`merchant.onlineBookingEnabled` of GET /api/users/profile); off when missing */
    fun onlineBookingEnabled(): Result<Boolean> = runCatching {
        val data = execute(get("$baseUrl/api/users/profile")).optJSONObject("data")
        val merchant = data?.optJSONObject("merchant") ?: data?.optJSONObject("user")?.optJSONObject("merchant")
        merchant?.optBoolean("onlineBookingEnabled", false) == true
    }

    /** #1124 GET /api/booking-requests (newest first, `counts` per status); scoped to the chosen branch like orders */
    fun bookingRequests(
        status: com.anyrent.pos.domain.booking.BookingStatus?,
        page: Int = 1,
        limit: Int = 20,
        outletId: Int? = CurrentOutlet.merchantFilterId,
    ): Result<com.anyrent.pos.domain.booking.BookingRequestList> = runCatching {
        val query = buildList {
            status?.takeIf { it != com.anyrent.pos.domain.booking.BookingStatus.UNKNOWN }?.let { add("status=${it.apiValue}") }
            add("page=$page")
            add("limit=$limit")
            outletId?.let { add("outletId=$it") }
        }.joinToString("&")
        val json = execute(get("$baseUrl/api/booking-requests?$query"))
        requireSuccess(json)
        com.anyrent.pos.domain.booking.BookingLogic.parseList(json)
    }

    /** #1124 GET /api/booking-requests/{id}: the row plus `items[].shortDay` and the returning `customer` */
    fun bookingRequest(id: Int): Result<com.anyrent.pos.domain.booking.BookingRequest> = runCatching {
        val json = execute(get("$baseUrl/api/booking-requests/$id"))
        requireSuccess(json)
        com.anyrent.pos.domain.booking.BookingLogic.parseDetail(json)
    }

    /** #1124 POST /api/booking-requests/{id}/prepare: finds or creates the customer, returns what the cart needs */
    fun prepareBookingRequest(id: Int): Result<com.anyrent.pos.domain.booking.BookingPrepare> = runCatching {
        val json = execute(post("/api/booking-requests/$id/prepare", "{}".toRequestBody(jsonMedia)))
        requireSuccess(json)
        com.anyrent.pos.domain.booking.BookingLogic.parsePrepare(json)
    }

    /** #1124 POST /api/booking-requests/{id}/reject {reason, note} */
    fun rejectBookingRequest(
        id: Int,
        reason: com.anyrent.pos.domain.booking.BookingRejectReason,
        note: String?,
    ): Result<Unit> = runCatching {
        val body = com.anyrent.pos.domain.booking.BookingLogic.rejectBody(reason, note).toString().toRequestBody(jsonMedia)
        requireSuccess(execute(post("/api/booking-requests/$id/reject", body)))
        Unit
    }

    private fun modulesFromProfile(json: JSONObject): Set<String>? {
        val data = json.optJSONObject("data") ?: return null
        val merchant = data.optJSONObject("merchant") ?: data.optJSONObject("user")?.optJSONObject("merchant") ?: return null
        return com.anyrent.pos.domain.attendance.AttendanceLogic.modules(merchant)
    }

    /** #518: PUT /api/settings/merchant with only the setting (shop owner; others get 403 INSUFFICIENT_PERMISSIONS) */
    fun setAllowOverlappingOrders(allow: Boolean): Result<Boolean> = runCatching {
        val body = OverlapSetting.body(allow).toString().toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/settings/merchant", body))
        val value = OverlapSetting.fromResponse(json) ?: allow
        SessionStore.allowOverlappingOrders = value
        value
    }

    @Volatile private var lastCurrencyRefreshMs: Long? = null

    /** #1145: GET /api/settings/currency (every role); an answer without a currency keeps the cached one */
    fun refreshCurrency(force: Boolean = false): Result<com.anyrent.pos.domain.money.ShopCurrency> = runCatching {
        // #1307: every shop role, at most once a minute (iOS ShopCurrencyStore.refresh)
        val now = System.currentTimeMillis()
        if (!com.anyrent.pos.domain.settings.CurrencySetting.shouldRefresh(SessionStore.role, lastCurrencyRefreshMs, now, force)) {
            return@runCatching SessionStore.currency
        }
        lastCurrencyRefreshMs = now
        val json = execute(get("$baseUrl/api/settings/currency"))
        requireSuccess(json)
        val value = com.anyrent.pos.domain.settings.CurrencySetting.fromResponse(json) ?: SessionStore.currency
        SessionStore.currency = value
        value
    }

    @Volatile private var lastShareNoteRefreshMs: Long? = null

    /**
     * #1354: re-reads "Hiện ghi chú đơn trên ảnh chia sẻ" (`merchant.shareOrderNote` of GET /api/users/profile), every shop
     * role, at most once a minute unless forced (iOS `ShareOrderNoteStore.refresh`, same throttle as the currency). An
     * answer without a merchant, or one that arrives while a save is on its way, keeps the cached value.
     */
    fun refreshShareOrderNote(force: Boolean = false): Result<Boolean> = runCatching {
        val now = System.currentTimeMillis()
        if (!com.anyrent.pos.domain.settings.CurrencySetting.shouldRefresh(SessionStore.role, lastShareNoteRefreshMs, now, force)) {
            return@runCatching SessionStore.shareOrderNote
        }
        lastShareNoteRefreshMs = now
        val json = execute(get("$baseUrl/api/users/profile"))
        val value = com.anyrent.pos.domain.settings.ShareOrderNoteSetting.fromResponse(json)
        if (value != null && !SessionStore.shareOrderNoteSaving) SessionStore.shareOrderNote = value
        SessionStore.shareOrderNote
    }

    /** #1354: PUT /api/settings/merchant with only the switch (shop owner; others get 403 INSUFFICIENT_PERMISSIONS) */
    fun setShareOrderNote(on: Boolean): Result<Boolean> = runCatching {
        val body = com.anyrent.pos.domain.settings.ShareOrderNoteSetting.body(on).toString().toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/settings/merchant", body))
        requireSuccess(json)
        val value = com.anyrent.pos.domain.settings.ShareOrderNoteSetting.fromResponse(json) ?: on
        SessionStore.shareOrderNote = value
        value
    }

    /** #1145: PUT /api/settings/currency (shop owner; others get 403 INSUFFICIENT_PERMISSIONS) */
    fun setCurrency(currency: com.anyrent.pos.domain.money.ShopCurrency): Result<com.anyrent.pos.domain.money.ShopCurrency> = runCatching {
        val body = com.anyrent.pos.domain.settings.CurrencySetting.body(currency).toString().toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/settings/currency", body))
        requireSuccess(json)
        val value = com.anyrent.pos.domain.settings.CurrencySetting.fromResponse(json) ?: currency
        SessionStore.currency = value
        value
    }

    /** #519: GET /api/orders/{id}/changes, newest first */
    fun orderChanges(orderId: Int, limit: Int = ChangeHistory.PAGE_SIZE, offset: Int = 0): Result<ChangeHistory.Page> =
        runCatching {
            ChangeHistory.parsePage(execute(get("$baseUrl/api/orders/$orderId/changes?limit=$limit&offset=$offset")))
        }

    /** #519: GET /api/products/{id}/changes, newest first */
    fun productChanges(productId: Int, limit: Int = ChangeHistory.PAGE_SIZE, offset: Int = 0): Result<ChangeHistory.Page> =
        runCatching {
            ChangeHistory.parsePage(execute(get("$baseUrl/api/products/$productId/changes?limit=$limit&offset=$offset")))
        }

    fun forgotPassword(email: String): Result<String> = runCatching {
        val body = JSONObject().put("email", email.trim()).toString().toRequestBody(jsonMedia)
        val json = execute(post("/api/auth/forgot-password", body, authed = false))
        requireSuccess(json)
        json.optString("message").ifBlank { "If the email exists, a reset link was sent." }
    }

    fun logout(): Result<Unit> = runCatching {
        val refreshToken = refreshTokenProvider()
        if (!refreshToken.isNullOrBlank()) {
            // Revokes the refresh token and ends its session; works even after the access token expired
            val body = JSONObject().put("refreshToken", refreshToken).toString().toRequestBody(jsonMedia)
            runCatching { execute(post("/api/mobile/auth/logout", body, authed = false)) }
        } else {
            val body = JSONObject().put("deviceId", deviceIdProvider()).toString().toRequestBody(jsonMedia)
            runCatching { execute(post("/api/auth/logout", body, authed = true)) }
        }
        Unit
    }

    // -------------------------------------------------------------------------
    // Device / FCM
    // -------------------------------------------------------------------------

    fun registerDevice(pushToken: String): Result<Unit> = runCatching {
        val body = JSONObject()
            .put("deviceId", SessionStore.deviceId)
            .put("pushToken", pushToken)
            .put("platform", "android")
            .toString()
            .toRequestBody(jsonMedia)
        val json = execute(post("/api/mobile/notifications/register-device", body))
        if (!json.optBoolean("success", true)) {
            error(json.errorMessage().ifBlank { "Device registration failed" })
        }
    }

    fun unregisterDevice(): Result<Unit> = runCatching {
        if (tokenProvider().isNullOrBlank()) return@runCatching
        val body = JSONObject().put("deviceId", SessionStore.deviceId).toString().toRequestBody(jsonMedia)
        runCatching {
            execute(
                Request.Builder()
                    .url("$baseUrl/api/mobile/notifications/register-device")
                    .delete(body)
                    .applyAuth(true)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .build()
            )
        }
        Unit
    }

    // -------------------------------------------------------------------------
    // Notifications
    // -------------------------------------------------------------------------

    /** [isRead] false = unread only (existing API filter, used by the new inbox chip, #477); null = all */
    fun getNotifications(page: Int, limit: Int = 20, isRead: Boolean? = null): Result<PageResult<InboxNotification>> = runCatching {
        val url = "$baseUrl/api/notifications".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.toString())
            .addQueryParameter("limit", limit.toString())
            .apply { if (isRead != null) addQueryParameter("isRead", isRead.toString()) }
            .build()
        val json = execute(get(url.toString()))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        val array = data.optJSONArray("notifications")
            ?: data.optJSONArray("items")
            ?: JSONArray()
        val items = (0 until array.length()).map { parseInbox(array.getJSONObject(it)) }
        PageResult(
            items = items,
            hasMore = data.optBoolean("hasMore", false) ||
                (data.optInt("page", page) < data.optInt("totalPages", page)),
            total = data.optInt("total").takeIf { data.has("total") },
            unreadCount = data.optInt("unreadCount").takeIf { data.has("unreadCount") },
        )
    }

    fun getUnreadCount(): Result<Int> = runCatching {
        val json = execute(get("$baseUrl/api/notifications/unread-count"))
        val data = json.optJSONObject("data")
        data?.optInt("count", 0) ?: json.optInt("count", 0)
    }

    fun markNotificationRead(id: Int): Result<Unit> = runCatching {
        execute(patch("$baseUrl/api/notifications/$id/read", "{}".toRequestBody(jsonMedia)))
        Unit
    }

    fun markAllNotificationsRead(): Result<Unit> = runCatching {
        execute(patch("$baseUrl/api/notifications/mark-all-read", "{}".toRequestBody(jsonMedia)))
        Unit
    }

    // -------------------------------------------------------------------------
    // Orders
    // -------------------------------------------------------------------------

    fun searchOrders(
        page: Int = 1,
        limit: Int = 20,
        q: String? = null,
        status: String? = null,
        orderType: String? = null,
        customerId: Int? = null,
        productId: Int? = null,
        startDate: String? = null,
        endDate: String? = null,
        sortBy: String? = null,
        sortOrder: String? = null,
        dateField: String? = null,
        /** #828: a merchant's lists follow the branch chosen on Home; null for outlet users (the API scopes them) */
        outletId: Int? = CurrentOutlet.merchantFilterId,
        /** #1744 "Đã nhận đồ, chưa hoàn tiền" (#1751 Tình trạng tag): true = items received, money not settled; null = no filter */
        itemsReceived: Boolean? = null,
        /** #1751 "Đã soạn đồ" (sent with status RESERVED); null = no filter (the request as before) */
        isReadyToDeliver: Boolean? = null,
    ): Result<PageResult<OrderSummary>> = runCatching {
        val url = "$baseUrl/api/orders".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.toString())
            .addQueryParameter("limit", limit.toString())
            .apply {
                if (!q.isNullOrBlank()) addQueryParameter("q", q)
                itemsReceived?.let { addQueryParameter("itemsReceived", it.toString()) }
                isReadyToDeliver?.let { addQueryParameter("isReadyToDeliver", it.toString()) }
                if (!status.isNullOrBlank()) addQueryParameter("status", status)
                if (!orderType.isNullOrBlank()) addQueryParameter("orderType", orderType)
                customerId?.let { addQueryParameter("customerId", it.toString()) }
                productId?.let { addQueryParameter("productId", it.toString()) }
                if (!startDate.isNullOrBlank()) addQueryParameter("startDate", startDate)
                if (!endDate.isNullOrBlank()) addQueryParameter("endDate", endDate)
                if (!sortBy.isNullOrBlank()) addQueryParameter("sortBy", sortBy)
                if (!sortOrder.isNullOrBlank()) addQueryParameter("sortOrder", sortOrder)
                if (!dateField.isNullOrBlank()) addQueryParameter("dateField", dateField)
                outletId?.let { addQueryParameter("outletId", it.toString()) }
            }
            .build()
        parseOrdersPage(execute(get(url.toString())))
    }

    /**
     * Customer-scoped orders via dedicated endpoint (iOS parity).
     * Why not `/api/orders?customerId=`: that path is easy to call without the filter and
     * returns a merchant-wide page; this endpoint always scopes to one customer + role.
     */
    fun searchCustomerOrders(
        customerId: Int,
        page: Int = 1,
        limit: Int = 20,
        startDate: String? = null,
        endDate: String? = null,
    ): Result<PageResult<OrderSummary>> = runCatching {
        require(customerId > 0) { "customerId is required" }
        val url = "$baseUrl/api/customers/$customerId/orders".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.toString())
            .addQueryParameter("limit", limit.toString())
            .apply {
                if (!startDate.isNullOrBlank()) addQueryParameter("startDate", startDate)
                if (!endDate.isNullOrBlank()) addQueryParameter("endDate", endDate)
            }
            .build()
        parseOrdersPage(execute(get(url.toString())))
    }

    /**
     * Product-scoped orders. Always requires productId so callers cannot accidentally
     * request the unfiltered merchant order list.
     */
    fun searchProductOrders(
        productId: Int,
        page: Int = 1,
        limit: Int = 20,
        q: String? = null,
        status: String? = null,
    ): Result<PageResult<OrderSummary>> {
        require(productId > 0) { "productId is required" }
        return searchOrders(
            page = page,
            limit = limit,
            q = q,
            status = status,
            orderType = null,
            productId = productId,
        )
    }

    /**
     * Operational snapshot drill-down. Same buckets as Overview stats
     * (`new` / `pickup` / `return` / `cancelled`) via GET /api/analytics/income/orders.
     */
    fun searchIncomeOrders(
        startDate: String,
        endDate: String,
        status: String,
        page: Int = 1,
        limit: Int = 20,
        outletId: Int? = null,
    ): Result<PageResult<OrderSummary>> = runCatching {
        val offset = (page - 1) * limit
        // #1062: shop day + the merchant's chosen branch, as the Overview figure it drills into
        val json = authedGet(
            com.anyrent.pos.domain.overview.OverviewRelated.path(startDate, endDate, status, offset, limit, outletId),
        )
        val data = json.optJSONObject("data") ?: JSONObject()
        val days = data.optJSONArray("days") ?: JSONArray()
        val seen = mutableSetOf<Int>()
        val items = buildList {
            for (i in 0 until days.length()) {
                val dayOrders = days.getJSONObject(i).optJSONArray("orders") ?: continue
                for (j in 0 until dayOrders.length()) {
                    val order = dayOrders.getJSONObject(j)
                    val id = order.optInt("id")
                    if (id <= 0 || !seen.add(id)) continue
                    add(parseOrderSummary(order))
                }
            }
        }
        val pagination = data.optJSONObject("pagination")
        PageResult(
            items = items,
            hasMore = pagination?.optBoolean("hasMore") == true,
            total = pagination?.optInt("total")?.takeIf { pagination.has("total") },
        )
    }

    /** #722: one page of income/orders rows of a bucket, as they are (an order may be on several days), and hasMore */
    fun incomeRows(
        startDate: String,
        endDate: String,
        status: String,
        offset: Int,
        limit: Int = 200,
        outletId: Int? = null,
    ): Result<Pair<List<com.anyrent.pos.domain.overview.IncomeRow>, Boolean>> = runCatching {
        // #1062: shop day + the merchant's chosen branch, so the rows add up to the tile
        val json = authedGet(
            com.anyrent.pos.domain.overview.OverviewRelated.path(startDate, endDate, status, offset, limit, outletId),
        )
        com.anyrent.pos.domain.overview.OverviewRelated.pageFromJson(json.optJSONObject("data") ?: JSONObject())
    }

    internal fun parseOrdersPage(json: JSONObject): PageResult<OrderSummary> {
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        val array = data.optJSONArray("orders") ?: JSONArray()
        return PageResult(
            items = (0 until array.length()).map { parseOrderSummary(array.getJSONObject(it)) },
            hasMore = data.optBoolean("hasMore", false),
            total = data.optInt("total").takeIf { data.has("total") },
        )
    }

    fun getOrder(id: Int): Result<OrderDetail> = runCatching {
        val json = execute(get("$baseUrl/api/orders/$id"))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: json
        parseOrderDetail(data)
    }

    fun findOrderByNumber(orderNumber: String): Result<OrderDetail> = runCatching {
        val page = searchOrders(page = 1, limit = 5, q = orderNumber).getOrThrow()
        val match = page.items.firstOrNull {
            it.orderNumber.equals(orderNumber, ignoreCase = true) ||
                it.orderNumber.contains(orderNumber, ignoreCase = true)
        } ?: error("Order not found")
        getOrder(match.id).getOrThrow()
    }

    /** PUT the status; a hand-over also carries the papers / security deposit from the sheet (#427) */
    fun updateOrderStatus(
        id: Int,
        status: String,
        fields: HandOverFields = HandOverFields(),
        /** #1199 cancelling: what the shop keeps of the money collected (0 or null = refund all) and why */
        cancelKeptAmount: Double? = null,
        cancelNote: String? = null,
    ): Result<OrderSummary> = runCatching {
        val body = JSONObject().put("status", status).apply {
            fields.collateralType?.let { put("collateralType", it) }
            fields.collateralDetails?.let { put("collateralDetails", it) }
            fields.securityDeposit?.let { put("securityDeposit", it) }
            if (cancelKeptAmount != null && cancelKeptAmount > 0) put("cancelKeptAmount", cancelKeptAmount)
            cancelNote?.trim()?.takeIf { it.isNotEmpty() }?.let { put("cancelNote", it) }
        }.toString().toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/orders/$id", body))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject().put("id", id).put("status", status)
        parseOrderSummary(data)
    }

    /** #1279: papers and collateral of a picked-up order; `PUT /api/orders/{id}` without a status */
    fun updateOrderCollateral(id: Int, fields: HandOverFields): Result<Unit> = runCatching {
        val body = JSONObject().apply {
            fields.collateralType?.let { put("collateralType", it) }
            fields.collateralDetails?.let { put("collateralDetails", it) }
            fields.securityDeposit?.let { put("securityDeposit", it) }
        }.toString().toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/orders/$id", body))
        requireSuccess(json)
    }

    fun updateOrderNotes(id: Int, notes: String): Result<Unit> = runCatching {
        val body = JSONObject().put("notes", notes).toString().toRequestBody(jsonMedia)
        execute(put("$baseUrl/api/orders/$id", body))
        Unit
    }

    fun createOrder(
        orderType: String,
        customerId: Int?,
        lines: List<Triple<Int, Int, Double>>, // productId, qty, unitPrice
        totalAmount: Double,
        depositAmount: Double = 0.0,
        notes: String? = null,
        rentalDays: Int = 1,
        pickupPlanAt: String? = null,
        returnPlanAt: String? = null,
        securityDeposit: Double? = null,
        discountType: String? = null,
        discountValue: Double? = null,
        discountAmount: Double? = null,
        depositsByProduct: Map<Int, Double> = emptyMap(),
        pricingTypesByProduct: Map<Int, String> = emptyMap(),
        rentalDaysByProduct: Map<Int, Int> = emptyMap(),
        /** #684: each line's note (`orderItems[].notes`) */
        notesByProduct: Map<Int, String> = emptyMap(),
        /**
         * #951: per line (same order as [lines]) mode, days, deposit and note. A product may be on several lines (one
         * paid, one free), so the by-product maps cannot tell them apart; when given, these win.
         */
        lineExtras: List<OrderLineExtra>? = null,
        /** #341: one value per checkout, reused on retry, so the API never creates the order twice. */
        idempotencyKey: String? = null,
        /** #480: cart note photos (JPEG ~180KB); empty = the same JSON request as before */
        noteImages: List<ByteArray> = emptyList(),
        /** #828: the merchant's chosen branch; null keeps the API default (outlet users: their own outlet) */
        outletId: Int? = CurrentOutlet.merchantFilterId,
        /** #1124: the online booking this order confirms; null = the same request as before */
        bookingRequestId: Int? = null,
        /** #1199: the deposit stages of a rental in a "Thu cọc theo giai đoạn" shop; null = the same request as before */
        paymentPlan: JSONObject? = null,
    ): Result<OrderSummary> = runCatching {
        val items = JSONArray()
        lines.forEachIndexed { index, (productId, qty, unitPrice) ->
            val extra = lineExtras?.getOrNull(index)
            // #1189: a BLOCK line goes as BLOCK only when the cart priced it from a table; else it is a plain FIXED price
            val pricingType = PricingTypes.normalize(extra?.pricingType ?: pricingTypesByProduct[productId])
                .let { if (it == "BLOCK" && extra?.blockPriced != true) "FIXED" else it }
            val itemRentalDays = extra?.rentalDays ?: rentalDaysByProduct[productId] ?: rentalDays
            val lineTotal = unitPrice * qty *
                if (orderType == "RENT" && pricingType == "DAILY") itemRentalDays else 1
            items.put(
                JSONObject()
                    .put("productId", productId)
                    .put("quantity", qty)
                    .put("unitPrice", unitPrice)
                    .put("totalPrice", lineTotal)
                    .apply {
                        (if (extra != null) extra.deposit else depositsByProduct[productId])?.let { put("deposit", it) }
                        (if (extra != null) extra.note else notesByProduct[productId])?.let { put("notes", it) }
                        if (orderType == "RENT") {
                            put("rentDays", if (pricingType == "DAILY" || pricingType == "BLOCK") itemRentalDays else 1)
                            put("pricingType", pricingType)
                            if (pricingType == "BLOCK") extra?.pricingOptionId?.let { put("pricingOptionId", it) }
                        }
                    }
            )
        }
        val body = JSONObject()
            .put("orderType", orderType)
            .put("totalAmount", totalAmount)
            .put("orderItems", items)
            .put("isReadyToDeliver", false)
            .apply {
                if (outletId != null) put("outletId", outletId)
                if (bookingRequestId != null) put("bookingRequestId", bookingRequestId)
                if (customerId != null) put("customerId", customerId)
                if (!notes.isNullOrBlank()) put("notes", notes)
                if (orderType == "RENT") {
                    // #1199: with stages the API keeps the money (`depositAmount` is what the stages collected)
                    put("depositAmount", if (paymentPlan != null) 0.0 else depositAmount)
                    if (paymentPlan != null) put("paymentPlan", paymentPlan)
                    if (securityDeposit != null) put("securityDeposit", securityDeposit)
                    if (pickupPlanAt != null) put("pickupPlanAt", pickupPlanAt)
                    if (returnPlanAt != null) put("returnPlanAt", returnPlanAt)
                    put("rentalDuration", rentalDays)
                    put("rentalDurationUnit", "day")
                }
                if (discountAmount != null && discountAmount > 0) {
                    put("discountType", discountType ?: "amount")
                    put("discountValue", discountValue ?: discountAmount)
                    put("discountAmount", discountAmount)
                }
            }
            .toString()
            .let { createOrderBody(it, noteImages) }
        val request = post("/api/orders", body).let { base ->
            // Multipart (note photos) carries its own boundary in the content type
            if (body is MultipartBody) base.newBuilder().header("Content-Type", body.contentType().toString()).build()
            else base
        }.let { base ->
            if (idempotencyKey.isNullOrBlank()) base
            else base.newBuilder().header("Idempotency-Key", idempotencyKey).build()
        }
        val json = execute(request)
        requireSuccess(json)
        parseOrderSummary(json.optJSONObject("data") ?: JSONObject())
    }

    /**
     * iOS CartViewModel.saveOrder when `cart.orderId` is set — PUT full order payload.
     */
    fun updateOrder(
        orderId: Int,
        orderType: String,
        customerId: Int?,
        lines: List<Triple<Int, Int, Double>>,
        totalAmount: Double,
        depositAmount: Double = 0.0,
        notes: String? = null,
        rentalDays: Int = 1,
        pickupPlanAt: String? = null,
        returnPlanAt: String? = null,
        securityDeposit: Double? = null,
        discountType: String? = null,
        discountValue: Double? = null,
        discountAmount: Double? = null,
        collateralDetails: String? = null,
        depositsByProduct: Map<Int, Double> = emptyMap(),
        pricingTypesByProduct: Map<Int, String> = emptyMap(),
        rentalDaysByProduct: Map<Int, Int> = emptyMap(),
        /** #684: each line's note (`orderItems[].notes`) */
        notesByProduct: Map<Int, String> = emptyMap(),
        /**
         * #951: per line (same order as [lines]) mode, days, deposit and note. A product may be on several lines (one
         * paid, one free), so the by-product maps cannot tell them apart; when given, these win.
         */
        lineExtras: List<OrderLineExtra>? = null,
    ): Result<OrderSummary> = runCatching {
        val items = JSONArray()
        lines.forEachIndexed { index, (productId, qty, unitPrice) ->
            val extra = lineExtras?.getOrNull(index)
            // #1189: a BLOCK line goes as BLOCK only when the cart priced it from a table; else it is a plain FIXED price
            val pricingType = PricingTypes.normalize(extra?.pricingType ?: pricingTypesByProduct[productId])
                .let { if (it == "BLOCK" && extra?.blockPriced != true) "FIXED" else it }
            val itemRentalDays = extra?.rentalDays ?: rentalDaysByProduct[productId] ?: rentalDays
            val lineTotal = unitPrice * qty *
                if (orderType == "RENT" && pricingType == "DAILY") itemRentalDays else 1
            items.put(
                JSONObject()
                    .put("productId", productId)
                    .put("quantity", qty)
                    .put("unitPrice", unitPrice)
                    .put("totalPrice", lineTotal)
                    .apply {
                        (if (extra != null) extra.deposit else depositsByProduct[productId])?.let { put("deposit", it) }
                        (if (extra != null) extra.note else notesByProduct[productId])?.let { put("notes", it) }
                        if (orderType == "RENT") {
                            put("rentDays", if (pricingType == "DAILY" || pricingType == "BLOCK") itemRentalDays else 1)
                            put("pricingType", pricingType)
                            if (pricingType == "BLOCK") extra?.pricingOptionId?.let { put("pricingOptionId", it) }
                        }
                    },
            )
        }
        val body = JSONObject()
            .put("orderType", orderType)
            .put("totalAmount", totalAmount)
            .put("orderItems", items)
            .apply {
                if (customerId != null) put("customerId", customerId)
                put("notes", notes.orEmpty())
                if (orderType == "RENT") {
                    put("depositAmount", depositAmount)
                    put("securityDeposit", securityDeposit ?: 0.0)
                    if (pickupPlanAt != null) put("pickupPlanAt", pickupPlanAt)
                    if (returnPlanAt != null) put("returnPlanAt", returnPlanAt)
                    put("rentalDuration", rentalDays)
                    put("rentalDurationUnit", "day")
                    put("collateralDetails", collateralDetails.orEmpty())
                }
                // Always send discount fields on PUT so clearing discount sticks (iOS parity).
                val hasDiscount = discountAmount != null && discountAmount > 0
                put("discountType", if (hasDiscount) (discountType ?: "amount") else JSONObject.NULL)
                put("discountValue", if (hasDiscount) (discountValue ?: discountAmount) else 0)
                put("discountAmount", if (hasDiscount) discountAmount else 0)
            }
            .toString()
            .toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/orders/$orderId", body))
        requireSuccess(json)
        parseOrderSummary(json.optJSONObject("data") ?: JSONObject())
    }

    // --- helpers used by ApiParity ---
    fun publicPost(path: String, body: okhttp3.RequestBody): JSONObject =
        execute(post(path, body, authed = false)).also { requireSuccess(it) }

    fun authedGet(path: String): JSONObject =
        execute(get(if (path.startsWith("http")) path else "$baseUrl$path")).also { requireSuccess(it) }

    fun authedPost(path: String, body: okhttp3.RequestBody): JSONObject =
        execute(post(path, body)).also { requireSuccess(it) }

    fun authedPut(path: String, body: okhttp3.RequestBody): JSONObject =
        execute(put(if (path.startsWith("http")) path else "$baseUrl$path", body)).also { requireSuccess(it) }

    fun authedPatch(
        path: String,
        body: okhttp3.RequestBody = "{}".toRequestBody(jsonMedia),
    ): JSONObject =
        execute(patch(if (path.startsWith("http")) path else "$baseUrl$path", body))
            .also { requireSuccess(it) }

    fun authedDelete(path: String): JSONObject {
        val request = Request.Builder()
            .url(if (path.startsWith("http")) path else "$baseUrl$path")
            .delete()
            .applyAuth(true)
            .header("Accept", "application/json")
            .build()
        return execute(request).also { requireSuccess(it) }
    }

    fun authedMultipartPut(path: String, body: okhttp3.RequestBody): JSONObject {
        val request = Request.Builder()
            .url(if (path.startsWith("http")) path else "$baseUrl$path")
            .put(body)
            .applyAuth(true)
            .header("Accept", "application/json")
            .build()
        return execute(request).also { requireSuccess(it) }
    }

    fun authedMultipart(path: String, body: okhttp3.RequestBody): JSONObject {
        val request = Request.Builder()
            .url(if (path.startsWith("http")) path else "$baseUrl$path")
            .post(body)
            .applyAuth(true)
            .header("Accept", "application/json")
            .build()
        return execute(request).also { requireSuccess(it) }
    }

    fun authedBytes(pathWithQuery: String): ByteArray {
        val request = Request.Builder()
            .url(if (pathWithQuery.startsWith("http")) pathWithQuery else "$baseUrl$pathWithQuery")
            .get()
            .applyAuth(true)
            .build()
        return fetchBytes(request, allowRefresh = true)
    }

    private fun fetchBytes(request: Request, allowRefresh: Boolean): ByteArray {
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                val body = response.body?.string().orEmpty()
                val sentAuthorization = request.header("Authorization")
                // Same refresh-and-retry as execute() so a download after the 1-hour token still works (#344)
                if (response.code == 401 && allowRefresh && sentAuthorization != null &&
                    runCatching { JSONObject(body).errorCode() }.getOrNull() == CODE_TOKEN_EXPIRED
                ) {
                    when (val outcome = refreshAccessToken(sentAuthorization)) {
                        is RefreshOutcome.Refreshed -> return fetchBytes(
                            request.newBuilder().header("Authorization", "Bearer ${outcome.accessToken}").build(),
                            allowRefresh = false,
                        )
                        is RefreshOutcome.Rejected -> {
                            onUnauthorized(outcome.code)
                            throw AppError.Unauthorized(
                                outcome.message.ifBlank { "Your session has expired" },
                                outcome.code,
                            )
                        }
                    }
                }
                val apiMessage = runCatching {
                    JSONObject(body).optString("message")
                        .ifBlank { JSONObject(body).optString("error") }
                }.getOrNull()?.takeIf { it.isNotBlank() }
                error(apiMessage?.let { ApiErrorMessages.resolve(AnyRentApp.instance, null, it) } ?: "Download failed (${response.code})")
            }
            return response.body?.bytes() ?: ByteArray(0)
        }
    }

    // -------------------------------------------------------------------------
    // Products
    // -------------------------------------------------------------------------

    fun searchProducts(page: Int = 1, limit: Int = 30, q: String? = null): Result<PageResult<Product>> =
        runCatching {
            val url = "$baseUrl/api/products".toHttpUrl().newBuilder()
                .addQueryParameter("page", page.toString())
                .addQueryParameter("limit", limit.toString())
                .apply { if (!q.isNullOrBlank()) addQueryParameter("q", q) }
                .build()
            val json = execute(get(url.toString()))
            requireSuccess(json)
            val data = json.optJSONObject("data") ?: JSONObject()
            val array = data.optJSONArray("products") ?: JSONArray()
            PageResult(
                items = (0 until array.length()).map { parseProduct(array.getJSONObject(it)) },
                hasMore = data.optBoolean("hasMore", false),
                total = data.optInt("total").takeIf { data.has("total") },
            )
        }

    fun getProduct(id: Int): Result<Product> = runCatching {
        val json = execute(get("$baseUrl/api/products/$id"))
        requireSuccess(json)
        parseProduct(json.optJSONObject("data") ?: JSONObject())
    }

    fun createProduct(name: String, rentPrice: Double, stock: Int, salePrice: Double? = null): Result<Product> =
        runCatching {
            val outletId = CurrentOutlet.id
            val body = JSONObject()
                .put("name", name)
                .put("rentPrice", rentPrice)
                .put("totalStock", stock)
                .apply {
                    if (salePrice != null) put("salePrice", salePrice)
                    if (outletId != null) {
                        put("outletId", outletId)
                        put(
                            "outletStock",
                            JSONArray().put(JSONObject().put("outletId", outletId).put("stock", stock))
                        )
                    }
                }
                .toString()
                .toRequestBody(jsonMedia)
            val json = execute(post("/api/products", body))
            requireSuccess(json)
            parseProduct(json.optJSONObject("data") ?: JSONObject())
        }

    fun updateProduct(id: Int, name: String, rentPrice: Double, stock: Int): Result<Product> = runCatching {
        val body = JSONObject()
            .put("name", name)
            .put("rentPrice", rentPrice)
            .put("totalStock", stock)
            .toString()
            .toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/products/$id", body))
        requireSuccess(json)
        parseProduct(json.optJSONObject("data") ?: JSONObject())
    }

    fun deleteProduct(id: Int): Result<Unit> = runCatching {
        execute(
            Request.Builder().url("$baseUrl/api/products/$id").delete().applyAuth(true)
                .header("Accept", "application/json").build()
        )
        Unit
    }

    fun findProductByBarcode(barcode: String): Result<Product> = runCatching {
        val page = searchProducts(page = 1, limit = 10, q = barcode).getOrThrow()
        page.items.firstOrNull {
            it.barcode.equals(barcode, ignoreCase = true) || it.name.contains(barcode, ignoreCase = true)
        } ?: error("Product not found for barcode")
    }

    /**
     * iOS ProductService.searchProductsByImage — JPEG multipart, same CLIP/Qdrant API.
     */
    fun searchProductsByImage(
        jpeg: ByteArray,
        limit: Int = 50,
        minSimilarity: Float = 0.6f,
    ): Result<PageResult<Product>> = runCatching {
        require(jpeg.size >= 100) { "Image too small" }
        val jpegMedia = "image/jpeg".toMediaType()
        val multipart = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("image", "search_image.jpg", jpeg.toRequestBody(jpegMedia))
            .addFormDataPart("limit", limit.toString())
            .addFormDataPart("minSimilarity", minSimilarity.toString())
            .build()
        val request = Request.Builder()
            .url("$baseUrl/api/products/searchByImage")
            .post(multipart)
            .applyAuth(true)
            .header("Accept", "application/json")
            .build()
        // #654: wait past the server's 20 s SEARCH_TIMEOUT so that code reaches the app (same as iOS)
        val searchClient = client.newBuilder()
            .callTimeout(ImageSearchQuery.REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(ImageSearchQuery.REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(ImageSearchQuery.REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .build()
        val json = try {
            execute(request, http = searchClient)
        } catch (error: AppError) {
            // "Nothing matched" is the empty state, not an error
            if (ImageSearchQuery.isNoMatch(error.code)) {
                return@runCatching PageResult(items = emptyList(), hasMore = false, total = 0)
            }
            throw error
        }
        val data = json.optJSONObject("data") ?: JSONObject()
        val array = data.optJSONArray("products") ?: JSONArray()
        PageResult(
            items = (0 until array.length()).map { parseProduct(array.getJSONObject(it)) },
            hasMore = false,
            total = data.optInt("total", array.length()),
        )
    }

    /**
     * Queue CLIP re-index for one product (does not wait for the job).
     * POST /api/products/{id}/sync-embeddings — products.manage only.
     */
    fun syncProductEmbeddings(id: Int): Result<Unit> = runCatching {
        val body = JSONObject().toString().toRequestBody(jsonMedia)
        authedPost("/api/products/$id/sync-embeddings", body)
        Unit
    }

    // -------------------------------------------------------------------------
    // Customers
    // -------------------------------------------------------------------------

    fun searchCustomers(page: Int = 1, limit: Int = 30, q: String? = null): Result<PageResult<Customer>> =
        runCatching {
            val url = "$baseUrl/api/customers".toHttpUrl().newBuilder()
                .addQueryParameter("page", page.toString())
                .addQueryParameter("limit", limit.toString())
                .apply { if (!q.isNullOrBlank()) addQueryParameter("q", q) }
                .build()
            val json = execute(get(url.toString()))
            requireSuccess(json)
            val data = json.optJSONObject("data") ?: JSONObject()
            val array = data.optJSONArray("customers") ?: JSONArray()
            PageResult(
                items = (0 until array.length()).map { parseCustomer(array.getJSONObject(it)) },
                hasMore = data.optBoolean("hasMore", false),
                total = data.optInt("total").takeIf { data.has("total") },
            )
        }

    fun createCustomer(
        firstName: String,
        lastName: String? = null,
        phone: String? = null,
        email: String? = null,
        address: String? = null,
    ): Result<Customer> = runCatching {
        val body = JSONObject()
            .put("firstName", firstName)
            .apply {
                if (!lastName.isNullOrBlank()) put("lastName", lastName)
                if (!phone.isNullOrBlank()) put("phone", phone)
                if (!email.isNullOrBlank()) put("email", email)
                if (!address.isNullOrBlank()) put("address", address)
            }
            .toString()
            .toRequestBody(jsonMedia)
        val json = execute(post("/api/customers", body))
        requireSuccess(json)
        parseCustomer(json.optJSONObject("data") ?: JSONObject())
    }

    fun updateCustomer(
        id: Int,
        firstName: String,
        lastName: String? = null,
        phone: String? = null,
        email: String? = null,
        address: String? = null,
    ): Result<Customer> = runCatching {
        val body = JSONObject()
            .put("firstName", firstName)
            .apply {
                if (!lastName.isNullOrBlank()) put("lastName", lastName)
                if (!phone.isNullOrBlank()) put("phone", phone)
                if (!email.isNullOrBlank()) put("email", email)
                if (!address.isNullOrBlank()) put("address", address)
            }
            .toString()
            .toRequestBody(jsonMedia)
        val json = execute(put("$baseUrl/api/customers/$id", body))
        requireSuccess(json)
        parseCustomer(json.optJSONObject("data") ?: JSONObject())
    }

    fun deleteCustomer(id: Int): Result<Unit> = runCatching {
        execute(
            Request.Builder().url("$baseUrl/api/customers/$id").delete().applyAuth(true)
                .header("Accept", "application/json").build()
        )
        Unit
    }

    // -------------------------------------------------------------------------
    // Calendar / Analytics
    // -------------------------------------------------------------------------


    fun calendarOrdersCount(month: Int, year: Int): Result<Map<String, Int>> = runCatching {
        val url = "$baseUrl/api/calendar/orders/count".toHttpUrl().newBuilder()
            .addQueryParameter("month", month.toString())
            .addQueryParameter("year", year.toString())
            .addQueryParameter("status", "RESERVED")
            .apply { CurrentOutlet.merchantFilterId?.let { addQueryParameter("outletId", it.toString()) } }
            .build()
        val json = execute(get(url.toString()))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        val counts = data.optJSONObject("countByDate")
            ?: data.optJSONObject("counts")
            ?: data.optJSONObject("orderCounts")
            ?: JSONObject()
        val map = mutableMapOf<String, Int>()
        if (counts.length() > 0) {
            counts.keys().forEach { key -> map[key] = counts.optInt(key) }
        } else {
            val array = data.optJSONArray("calendar") ?: data.optJSONArray("days") ?: JSONArray()
            for (i in 0 until array.length()) {
                val day = array.getJSONObject(i)
                val date = day.optString("date")
                val count = day.optInt("count", day.optJSONObject("summary")?.optInt("total") ?: 0)
                if (date.isNotBlank()) map[date] = count
            }
        }
        map
    }

    fun calendarOrdersByDate(date: String, status: String = "RESERVED"): Result<List<OrderSummary>> = runCatching {
        val url = "$baseUrl/api/calendar/orders/by-date".toHttpUrl().newBuilder()
            .addQueryParameter("date", date)
            .addQueryParameter("status", status)
            .addQueryParameter("limit", "100")
            .apply { CurrentOutlet.merchantFilterId?.let { addQueryParameter("outletId", it.toString()) } }
            .build()
        val json = execute(get(url.toString()))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        val array = when {
            data.optJSONArray("orders") != null -> data.getJSONArray("orders")
            json.optJSONArray("data") != null -> json.getJSONArray("data")
            else -> JSONArray()
        }
        (0 until array.length()).map { parseOrderSummary(array.getJSONObject(it)) }
    }

    fun calendarOrders(month: Int, year: Int): Result<List<CalendarDay>> = runCatching {
        val url = "$baseUrl/api/calendar/orders".toHttpUrl().newBuilder()
            .addQueryParameter("month", month.toString())
            .addQueryParameter("year", year.toString())
            .apply { CurrentOutlet.merchantFilterId?.let { addQueryParameter("outletId", it.toString()) } }
            .build()
        val json = execute(get(url.toString()))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        val array = data.optJSONArray("calendar") ?: JSONArray()
        (0 until array.length()).map { i ->
            val day = array.getJSONObject(i)
            val ordersArr = day.optJSONArray("orders") ?: JSONArray()
            CalendarDay(
                date = day.optString("date"),
                orderCount = day.optJSONObject("summary")?.optInt("total")
                    ?: ordersArr.length(),
                orders = (0 until ordersArr.length()).map { parseOrderSummary(ordersArr.getJSONObject(it)) },
            )
        }
    }

    fun todayMetrics(): Result<TodayMetrics> = runCatching {
        val json = execute(get("$baseUrl/api/analytics/today-metrics"))
        requireSuccess(json)
        val data = json.optJSONObject("data") ?: JSONObject()
        TodayMetrics(
            totalOrders = data.optInt("totalOrders"),
            activeRentals = data.optInt("activeRentals"),
            completedOrders = data.optInt("completedOrders"),
            totalRevenue = data.optDouble("totalRevenue"),
            totalStock = data.optInt("totalStock"),
            availableStock = data.optInt("availableStock"),
            rentingStock = data.optInt("rentingStock"),
        )
    }

    fun analyticsOverview(startDate: String, endDate: String): Result<Pair<List<RankingItem>, List<RankingItem>>> =
        runCatching {
            val url = "$baseUrl/api/analytics/overview".toHttpUrl().newBuilder()
                .addQueryParameter("startDate", startDate)
                .addQueryParameter("endDate", endDate)
                .addQueryParameter("limit", "5")
                .build()
            val json = execute(get(url.toString()))
            requireSuccess(json)
            val data = json.optJSONObject("data") ?: JSONObject()
            val products = data.optJSONArray("topProducts") ?: JSONArray()
            val customers = data.optJSONArray("topCustomers") ?: JSONArray()
            parseRankings(products) to parseRankings(customers)
        }

    fun parseRankingsArray(array: JSONArray): List<RankingItem> = parseRankings(array)

    // -------------------------------------------------------------------------
    // Users / store
    // -------------------------------------------------------------------------

    fun listUsers(page: Int = 1, limit: Int = 50): Result<PageResult<StaffUser>> = runCatching {
        val url = "$baseUrl/api/users".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.toString())
            .addQueryParameter("limit", limit.toString())
            .build()
        val json = execute(get(url.toString()))
        requireSuccess(json)
        val array = when {
            json.optJSONArray("data") != null -> json.getJSONArray("data")
            json.optJSONObject("data")?.optJSONArray("users") != null ->
                json.getJSONObject("data").getJSONArray("users")
            else -> JSONArray()
        }
        val pagination = json.optJSONObject("pagination")
        PageResult(
            items = (0 until array.length()).map { parseStaff(array.getJSONObject(it)) },
            hasMore = pagination?.optBoolean("hasMore", false) ?: false,
            total = pagination?.optInt("total"),
        )
    }

    fun getSubscriptionStatus(): Result<SubscriptionStatus> = runCatching {
        val json = authedGet("/api/subscriptions/status")
        val data = json.optJSONObject("data") ?: JSONObject()
        SubscriptionStatus(
            planName = data.optString("planName").ifBlank { "—" },
            status = data.optString("status").ifBlank { "UNKNOWN" },
            statusReason = data.optString("statusReason").takeIf { it.isNotBlank() },
            daysRemaining = if (data.has("daysRemaining") && !data.isNull("daysRemaining")) {
                data.optInt("daysRemaining")
            } else {
                null
            },
            isExpiringSoon = data.optBoolean("isExpiringSoon", false),
            currentPeriodEnd = data.optString("currentPeriodEnd").takeIf { it.isNotBlank() },
            hasAccess = data.optBoolean("hasAccess", false),
        )
    }

    /** #1459 GET /api/subscriptions/status with the renewal fields (open to expired shops, every shop role) */
    fun subscriptionRenewalStatus(): Result<com.anyrent.pos.domain.settings.PlanRenewalStatus> = runCatching {
        val json = authedGet("/api/subscriptions/status")
        com.anyrent.pos.domain.settings.PlanRenewal.statusFromJson(json.optJSONObject("data") ?: JSONObject())
    }

    /** #1459 GET /api/plans (MERCHANT, open to expired shops): the plans sold in the app, with their store products */
    fun inAppPlans(): Result<List<com.anyrent.pos.domain.settings.InAppPlan>> = runCatching {
        com.anyrent.pos.domain.settings.PlanRenewal.inAppPlansFromJson(authedGet("/api/plans"))
    }

    /** Public `GET /api/mobile/app-config`: minimum app version and which new screens are on (#370) */
    fun appConfig(): Result<AppConfig> = runCatching {
        val json = execute(get("$baseUrl/api/mobile/app-config", authed = false))
        requireSuccess(json)
        appConfigFromJson(json.optJSONObject("data") ?: JSONObject())
    }

    fun healthCheck(): Result<Boolean> = runCatching {
        val json = execute(get("$baseUrl/api/health", authed = false))
        json.optBoolean("success", true) || json.has("status")
    }

    // -------------------------------------------------------------------------
    // HTTP helpers + parsers
    // -------------------------------------------------------------------------

    private fun execute(
        request: Request,
        allowRefresh: Boolean = true,
        http: OkHttpClient = client,
    ): JSONObject {
        try {
            http.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                val json = try {
                    JSONObject(if (raw.isBlank()) "{}" else raw)
                } catch (error: JSONException) {
                    logApi("Invalid JSON ${response.code} ${request.method} ${request.url}: ${raw.take(400)}")
                    throw AppError.InvalidResponse(
                        "Server returned an invalid response (${response.code})",
                        error,
                    )
                }
                if (response.code == 401) {
                    val code = json.errorCode()
                    val sentAuthorization = request.header("Authorization")
                    // A 401 without a token (e.g. wrong password on login) is not a lost session.
                    if (sentAuthorization != null) {
                        if (allowRefresh && code == CODE_TOKEN_EXPIRED) {
                            when (val outcome = refreshAccessToken(sentAuthorization)) {
                                is RefreshOutcome.Refreshed -> return execute(
                                    request.newBuilder()
                                        .header("Authorization", "Bearer ${outcome.accessToken}")
                                        .build(),
                                    allowRefresh = false,
                                    http = http,
                                )
                                is RefreshOutcome.Rejected -> {
                                    onUnauthorized(outcome.code ?: code)
                                    throw AppError.Unauthorized(
                                        outcome.message.ifBlank { "Your session has expired" },
                                        outcome.code ?: code,
                                    )
                                }
                            }
                        }
                        onUnauthorized(code)
                    }
                    throw AppError.Unauthorized(
                        json.errorMessage().ifBlank { "Your session has expired" },
                        code,
                    )
                }
                // #1459: the plan ended: one full screen (owner pays, staff ask the owner) instead of an error on every screen
                if (PlanRenewal.opensGate(response.code, json.errorCode(), request.header("Authorization") != null)) {
                    PlanRenewalStore.notifyEnded()
                }
                if (!response.isSuccessful) {
                    logApi("HTTP ${response.code} ${request.method} ${request.url}: ${raw.take(600)}")
                    throw AppError.Http(
                        response.code,
                        json.errorMessage().ifBlank { "HTTP ${response.code}" },
                        json.errorCode(),
                        json.optJSONObject("data"),
                    )
                }
                if (json.has("success") && !json.optBoolean("success")) {
                    logApi("API fail ${request.method} ${request.url}: ${raw.take(600)}")
                }
                requireSuccess(json)
                return json
            }
        } catch (error: AppError) {
            throw error
        } catch (error: IOException) {
            logApi("Network ${request.method} ${request.url}: ${error.message}")
            throw AppError.Network(error.message ?: "Network request failed", error)
        }
    }

    /**
     * Exchanges the refresh token for a new pair. If another request already refreshed while this
     * one waited, reuses that token instead of spending the (rotated) refresh token again.
     * Network errors propagate as [AppError.Network] so a bad connection never signs the user out.
     */
    private fun refreshAccessToken(staleAuthorization: String): RefreshOutcome = synchronized(refreshLock) {
        val current = tokenProvider()
        if (!current.isNullOrBlank() && "Bearer $current" != staleAuthorization) {
            return RefreshOutcome.Refreshed(current)
        }
        val refreshToken = refreshTokenProvider()
        if (refreshToken.isNullOrBlank()) {
            return RefreshOutcome.Rejected(null, "")
        }
        val body = JSONObject()
            .put("refreshToken", refreshToken)
            .put("deviceId", deviceIdProvider())
            .toString()
            .toRequestBody(jsonMedia)
        val request = post("/api/mobile/auth/refresh", body, authed = false)
        try {
            client.newCall(request).execute().use { response ->
                val json = runCatching { JSONObject(response.body?.string().orEmpty().ifBlank { "{}" }) }
                    .getOrElse { JSONObject() }
                val data = json.optJSONObject("data")
                val accessToken = data?.optString("token").orEmpty()
                val newRefreshToken = data?.optString("refreshToken").orEmpty()
                if (response.isSuccessful && accessToken.isNotBlank() && newRefreshToken.isNotBlank()) {
                    onTokensRefreshed(accessToken, newRefreshToken)
                    return RefreshOutcome.Refreshed(accessToken)
                }
                logApi("Token refresh rejected ${response.code}: ${json.errorCode()}")
                return RefreshOutcome.Rejected(json.errorCode(), json.errorMessage())
            }
        } catch (error: IOException) {
            logApi("Network ${request.method} ${request.url}: ${error.message}")
            throw AppError.Network(error.message ?: "Network request failed", error)
        }
    }

    private fun logApi(message: String) {
        runCatching { android.util.Log.e("AnyRentApi", message) }
    }

    private fun requireSuccess(json: JSONObject) {
        if (json.has("success") && !json.optBoolean("success")) {
            throw AppError.InvalidResponse(
                json.errorMessage().ifBlank { "Request failed" },
                code = json.errorCode(),
            )
        }
    }

    private fun JSONObject.errorCode(): String? =
        optString("code").takeIf { it.isNotBlank() }

    /**
     * User-facing text only — never append the machine `code`.
     * iOS maps `PLAN_LIMIT_EXCEEDED` through Localizable.strings; Android did not,
     * and used to show "Plan limit exceeded (PLAN_LIMIT_EXCEEDED)".
     */
    private fun JSONObject.errorMessage(): String {
        val code = errorCode()
        val message = optString("message")
        val errorText = when (val err = opt("error")) {
            is String -> err
            is JSONObject -> err.optString("message").ifBlank { err.toString() }
            JSONObject.NULL, null -> ""
            else -> err.toString()
        }
        val nestedMessage = optJSONObject("error")?.optString("message").orEmpty()

        val detail = if (code.equals("VALIDATION_ERROR", ignoreCase = true)) {
            errorText
                .ifBlank { nestedMessage }
                .ifBlank { message }
                .ifBlank { "" }
        } else {
            sequenceOf(errorText, nestedMessage, message)
                .map { it.trim() }
                .firstOrNull { it.isNotEmpty() && !it.equals(code, ignoreCase = true) }
                ?: ""
        }

        return ApiErrorMessages.resolve(AnyRentApp.instance, code, detail, messageParams())
    }

    /** #859: `data.messageParams` (e.g. `outlets` of 409 PRODUCT_HELD_BY_OTHER_OUTLETS), string values only */
    private fun JSONObject.messageParams(): Map<String, String> {
        val params = optJSONObject("data")?.optJSONObject("messageParams") ?: return emptyMap()
        return params.keys().asSequence()
            .mapNotNull { key -> (params.opt(key) as? String)?.let { key to it } }
            .toMap()
    }

    private fun get(url: String, authed: Boolean = true): Request =
        Request.Builder().url(url).get().applyAuth(authed).header("Accept", "application/json").build()

    private fun post(path: String, body: okhttp3.RequestBody, authed: Boolean = true): Request =
        Request.Builder()
            .url(if (path.startsWith("http")) path else "$baseUrl$path")
            .post(body)
            .applyAuth(authed)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .build()

    private fun put(url: String, body: okhttp3.RequestBody): Request =
        Request.Builder().url(url).put(body).applyAuth(true)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .build()

    private fun patch(url: String, body: okhttp3.RequestBody): Request =
        Request.Builder().url(url).patch(body).applyAuth(true)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .build()

    private fun Request.Builder.applyAuth(authed: Boolean): Request.Builder {
        // Same platform headers as iOS BaseService, on every call (also unauthenticated ones)
        header("X-Client-Platform", "mobile")
        header("X-Device-Type", "android")
        header("X-App-Version", appVersion)
        header("Accept-Language", appAcceptLanguage())
        // #1199, #1189: this app reads deposit stages and BLOCK options; without the header the API answers like before
        header(
            com.anyrent.pos.domain.deposit.ClientCapabilities.HEADER_NAME,
            com.anyrent.pos.domain.deposit.ClientCapabilities.headerValue,
        )
        if (authed) {
            val token = tokenProvider()
            if (!token.isNullOrBlank()) header("Authorization", "Bearer $token")
        }
        return this
    }

    /** App UI language. Vietnamese strings when the configuration is `vi`, otherwise English (the default `values/`). */
    private fun appAcceptLanguage(): String {
        val locales = AnyRentApp.instance?.resources?.configuration?.locales
        val lang = if (locales != null && !locales.isEmpty) locales[0].language.lowercase() else null
        return if (lang == "vi") "vi" else "en"
    }

    private fun parseUserProfile(user: JSONObject): UserProfile {
        val merchant = user.optJSONObject("merchant")
        val outlet = user.optJSONObject("outlet")
        return UserProfile(
            id = user.optInt("id"),
            email = user.optString("email"),
            firstName = user.optString("firstName").takeIf { it.isNotBlank() },
            lastName = user.optString("lastName").takeIf { it.isNotBlank() },
            name = user.optString("name").takeIf { it.isNotBlank() },
            role = user.optString("role"),
            merchantId = user.optInt("merchantId").takeIf { user.has("merchantId") && it > 0 }
                ?: merchant?.optInt("id")?.takeIf { it > 0 },
            outletId = user.optInt("outletId").takeIf { user.has("outletId") && it > 0 }
                ?: outlet?.optInt("id")?.takeIf { it > 0 },
            merchantName = merchant?.optString("name")?.takeIf { it.isNotBlank() },
            outletName = outlet?.optString("name")?.takeIf { it.isNotBlank() },
            merchantPhone = merchant?.optString("phone")?.takeIf { it.isNotBlank() },
            merchantAddress = merchant?.optString("address")?.takeIf { it.isNotBlank() },
            outletPhone = outlet?.optString("phone")?.takeIf { it.isNotBlank() },
            outletAddress = outlet?.optString("address")?.takeIf { it.isNotBlank() },
            allowOverlappingOrders = OverlapSetting.fromMerchant(merchant),
            currency = com.anyrent.pos.domain.settings.CurrencySetting.fromMerchant(merchant),
            depositMode = merchant?.takeIf { it.has("depositMode") && !it.isNull("depositMode") }
                ?.let { com.anyrent.pos.domain.deposit.DepositMode.from(it.optString("depositMode")) },
            modules = com.anyrent.pos.domain.attendance.AttendanceLogic.modules(merchant),
            permissions = user.optJSONArray("permissions")?.let { arr ->
                (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { p -> p.isNotBlank() } }.toSet()
            },
        )
    }

    private fun parseInbox(item: JSONObject): InboxNotification {
        val payload = item.optJSONObject("data")
        val orderId = payload?.optString("orderId")?.toIntOrNull()
            ?: item.optString("orderId").toIntOrNull()
        return InboxNotification(
            id = item.optInt("id"),
            title = item.optString("title"),
            body = item.optString("body").ifBlank { item.optString("message") },
            type = item.optString("type"),
            isRead = item.optBoolean("isRead", false),
            createdAt = item.optString("createdAt").takeIf { it.isNotBlank() },
            orderId = orderId,
            status = payload?.optString("status")?.takeIf { it.isNotBlank() && it != "null" },
            bookingRequestId = com.anyrent.pos.domain.booking.BookingLogic.requestIdFromInbox(item.optString("type"), payload),
        )
    }

    internal fun parseProduct(o: JSONObject): Product = Product(
        id = o.optInt("id"),
        name = o.optString("name"),
        barcode = o.optString("barcode").takeIf { it.isNotBlank() },
        rentPrice = o.optDouble("rentPrice", o.optDouble("price", 0.0)),
        // A JSON null reads as NaN with optDouble; NaN in a price crashed the cart (#1199 baseline), so null stays null
        salePrice = o.optDouble("salePrice").takeIf { o.has("salePrice") && !o.isNull("salePrice") && !it.isNaN() },
        costPrice = o.optDouble("costPrice").takeIf { o.has("costPrice") && !o.isNull("costPrice") && !it.isNaN() },
        stock = o.optInt("stock", o.optInt("totalStock")),
        available = o.optInt("available", o.optInt("stock")),
        renting = o.optInt("renting"),
        categoryId = o.optInt("categoryId").takeIf { o.has("categoryId") && it > 0 },
        categoryName = o.optJSONObject("category")?.optString("name")
            ?: o.optString("categoryName").takeIf { it.isNotBlank() },
        imageUrl = firstProductImageUrl(o),
        deposit = o.optDouble("deposit", 0.0),
        pricingType = PricingTypes.normalize(o.optString("pricingType")),
        pricingOptions = o.optJSONArray("pricingOptions")?.let { options ->
            (0 until options.length()).mapNotNull { index ->
                options.optJSONObject(index)?.let { option ->
                    PricingOption(
                        id = option.optInt("id").takeIf { option.has("id") },
                        type = PricingTypes.normalizeOption(option.optString("type")),
                        price = option.optDouble("price"),
                        isDefault = option.optBoolean("isDefault"),
                        blockTable = com.anyrent.pos.domain.products.BlockPricing.tableFrom(option),
                    )
                }
            }
        } ?: emptyList(),
        note = o.optString("note").ifBlank { o.optString("notes") }.takeIf { it.isNotBlank() },
        embeddingGeneratedAt = o.optString("embeddingGeneratedAt").takeIf { it.isNotBlank() && it != "null" },
        images = productImageUrls(o),
        // #1346: rows keep `isListed` (missing = listed)
        outletStock = o.optJSONArray("outletStock")?.let { com.anyrent.pos.domain.products.BranchListing.parseRows(it) } ?: emptyList(),
        effectiveAvailableToday = if (o.has("effectiveAvailableToday") && !o.isNull("effectiveAvailableToday")) {
            o.optInt("effectiveAvailableToday")
        } else {
            null
        },
        // #1305: an API before sản phẩm con sends none of these (a JSON null is no id, no name, "not own price")
        // a create answer carries `group` but no top-level `groupId`
        groupId = o.optInt("groupId").takeIf { o.has("groupId") && !o.isNull("groupId") && it > 0 }
            ?: o.optJSONObject("group")?.let { g -> g.optInt("id").takeIf { g.has("id") && !g.isNull("id") && it > 0 } },
        variantName = o.nullableString("variantName")?.trim()?.takeIf { it.isNotEmpty() },
        ownPrice = o.has("ownPrice") && !o.isNull("ownPrice") && o.optBoolean("ownPrice", false),
        group = o.optJSONObject("group")?.let { parseProductGroup(it) },
    )

    /** #1305 `group { id, name, variants[] }`; each loại is a list row (it has no `group` of its own) */
    internal fun parseProductGroup(g: JSONObject): ProductGroup? {
        val id = g.optInt("id").takeIf { g.has("id") && !g.isNull("id") && it > 0 } ?: return null
        val array = g.optJSONArray("variants") ?: return null
        val variants = (0 until array.length()).mapNotNull { array.optJSONObject(it)?.let { row -> parseProduct(row) } }
        if (variants.isEmpty()) return null
        return ProductGroup(id = id, name = g.nullableString("name") ?: "", variants = variants)
    }

    /** Every photo URL of a product (string array), cover first */
    private fun productImageUrls(o: JSONObject): List<String> {
        val images = o.optJSONArray("images")
            ?: o.nullableString("images")?.let { raw -> runCatching { JSONArray(raw) }.getOrNull() }
            ?: return listOfNotNull(firstProductImageUrl(o))
        return (0 until images.length()).mapNotNull { i ->
            images.optString(i).takeIf { it.isNotBlank() && it != "null" && !it.startsWith("{") }
                ?: images.optJSONObject(i)?.nullableString("url")
        }
    }

    private fun parseCustomer(o: JSONObject): Customer = Customer(
        id = o.optInt("id"),
        // optString() returns the literal "null" for JSON null — use nullableString.
        firstName = o.nullableString("firstName")
            ?: o.nullableString("name")
            ?: "",
        lastName = o.nullableString("lastName"),
        phone = o.nullableString("phone"),
        email = o.nullableString("email"),
        address = o.nullableString("address"),
    )

    private fun parseOrderSummary(o: JSONObject): OrderSummary {
        val customer = o.optJSONObject("customer")
        val createdBy = o.optJSONObject("createdBy")
            ?: o.optJSONObject("creator")
            ?: o.optJSONObject("user")
        // #1744 "Nhận đồ, trả sau": absent or null on an older API = not received
        val received = com.anyrent.pos.domain.orders.ItemsReceivedLogic.fromJson(o)
        return OrderSummary(
            id = o.optInt("id"),
            orderNumber = o.optString("orderNumber"),
            orderType = o.optString("orderType"),
            status = o.optString("status"),
            totalAmount = o.optDouble("totalAmount").let { if (it.isNaN()) 0.0 else it },
            depositAmount = o.optDouble("depositAmount").let { if (it.isNaN()) 0.0 else it },
            customerName = o.nullableString("customerName") ?: run {
                listOfNotNull(
                    customer?.nullableString("firstName"),
                    customer?.nullableString("lastName"),
                ).joinToString(" ").takeIf { it.isNotBlank() }
            },
            customerPhone = o.nullableString("customerPhone")
                ?: customer?.nullableString("phone"),
            pickupPlanAt = o.nullableString("pickupPlanAt"),
            returnPlanAt = o.nullableString("returnPlanAt"),
            pickedUpAt = o.nullableString("pickedUpAt"),
            returnedAt = o.nullableString("returnedAt"),
            createdAt = o.nullableString("createdAt"),
            notes = o.nullableString("notes"),
            isReadyToDeliver = o.optBoolean("isReadyToDeliver", false),
            itemCount = o.optInt(
                "itemCount",
                o.optInt(
                    "orderItemCount",
                    o.optJSONObject("_count")?.optInt("orderItems") ?: 0,
                ),
            ),
            createdByName = o.nullableString("createdByName") ?: run {
                listOfNotNull(
                    createdBy?.nullableString("firstName"),
                    createdBy?.nullableString("lastName"),
                ).joinToString(" ").takeIf { it.isNotBlank() }
                    ?: createdBy?.nullableString("name")
                    ?: createdBy?.nullableString("email")
            },
            updatedAt = o.nullableString("updatedAt"),
            itemsSummary = orderItemsSummary(o.optJSONArray("orderItems")),
            productQuantities = orderItemQuantities(o.optJSONArray("orderItems")),
            productTotals = orderItemTotals(o.optJSONArray("orderItems")),
            rowItems = com.anyrent.pos.domain.orders.RowItemsLogic.fromJson(o.optJSONArray("orderItems")),
            amountDue = optionalAmount(o, "amountDue"),
            refundDue = optionalAmount(o, "refundDue"),
            // #1199: only for a client that sends `installments`; absent on an older API or an order without a plan
            installmentPercentCollected = optionalAmount(o.optJSONObject("installmentSummary") ?: JSONObject(), "percentCollected"),
            hasDepositPlan = if (o.has("hasDepositPlan") && !o.isNull("hasDepositPlan")) o.optBoolean("hasDepositPlan") else null,
            cancelKeptAmount = optionalAmount(o, "cancelKeptAmount"),
            itemsReceivedAt = received.at,
            itemsReceivedByName = received.byName,
            itemsComplete = received.complete,
        )
    }

    /** product id → line totals, from the list's `orderItems` (#482) */
    internal fun orderItemTotals(items: JSONArray?): Map<Int, Double> {
        val result = mutableMapOf<Int, Double>()
        for (index in 0 until (items?.length() ?: 0)) {
            val item = items?.optJSONObject(index) ?: continue
            val id = item.optInt("productId").takeIf { it > 0 } ?: item.optJSONObject("product")?.optInt("id")?.takeIf { it > 0 } ?: continue
            val total = item.optDouble("totalPrice").takeIf { !it.isNaN() } ?: 0.0
            result[id] = (result[id] ?: 0.0) + total
        }
        return result
    }

    /** product id → units, from the list's `orderItems` (#388) */
    internal fun orderItemQuantities(items: JSONArray?): Map<Int, Int> {
        val result = mutableMapOf<Int, Int>()
        for (index in 0 until (items?.length() ?: 0)) {
            val item = items?.optJSONObject(index) ?: continue
            val id = item.optInt("productId").takeIf { it > 0 } ?: item.optJSONObject("product")?.optInt("id")?.takeIf { it > 0 } ?: continue
            result[id] = (result[id] ?: 0) + item.optInt("quantity", 1)
        }
        return result
    }

    /** "Áo dài trắng ×2, Cà vạt lụa" from the list's `orderItems` (#401) */
    private fun orderItemsSummary(items: JSONArray?): String =
        (0 until (items?.length() ?: 0)).mapNotNull { index ->
            val item = items?.optJSONObject(index) ?: return@mapNotNull null
            val name = item.nullableString("productName") ?: item.optJSONObject("product")?.nullableString("name")
            if (name.isNullOrBlank()) return@mapNotNull null
            val quantity = item.optInt("quantity", 1)
            if (quantity > 1) "$name ×$quantity" else name
        }.joinToString(", ")

    private fun parseOrderDetail(o: JSONObject): OrderDetail {
        // Some payloads nest the order under `data` again; unwrap if needed.
        val root = when {
            o.has("orderItems") || o.has("items") || o.has("orderNumber") -> o
            else -> o.optJSONObject("data") ?: o
        }
        val itemsArr = root.optJSONArray("orderItems")
            ?: root.optJSONArray("items")
            ?: JSONArray()
        val paymentsArr = root.optJSONArray("payments") ?: JSONArray()
        val nestedCustomer = root.optJSONObject("customer")?.let { parseCustomer(it) }
        val parsedItems = (0 until itemsArr.length()).mapNotNull { i ->
            val item = itemsArr.optJSONObject(i) ?: return@mapNotNull null
            parseOrderItem(item)
        }
        if (itemsArr.length() > 0 && parsedItems.isEmpty()) {
            val sample = itemsArr.optJSONObject(0)
            android.util.Log.e(
                "AnyRentApi",
                "parseOrderDetail: ${itemsArr.length()} raw orderItems but 0 parsed. " +
                    "sampleKeys=${sample?.keys()?.asSequence()?.toList()} " +
                    "productId=${sample?.opt("productId")} product=${sample?.optJSONObject("product")}",
            )
        }
        return OrderDetail(
            summary = parseOrderSummary(root),
            items = parsedItems,
            customerId = root.positiveInt("customerId")
                ?: nestedCustomer?.id?.takeIf { it > 0 },
            customer = nestedCustomer,
            payments = (0 until paymentsArr.length()).mapNotNull { i ->
                val p = paymentsArr.optJSONObject(i) ?: return@mapNotNull null
                PaymentEntry(
                    id = p.optInt("id"),
                    amount = p.safeDouble("amount"),
                    paymentMethod = p.optString("paymentMethod").ifBlank { p.optString("method") }
                        .takeIf { it.isNotBlank() },
                    status = p.optString("status").takeIf { it.isNotBlank() },
                    notes = p.optString("notes").takeIf { it.isNotBlank() },
                    installmentKey = p.nullableString("installmentKey"),
                )
            },
            securityDeposit = root.safeDouble("securityDeposit"),
            damageFee = root.safeDouble("damageFee"),
            lateFee = root.safeDouble("lateFee"),
            collateralDetails = root.nullableString("collateralDetails"),
            notesImages = root.optJSONArray("notesImages")?.let { images ->
                (0 until images.length()).mapNotNull { images.optString(it).takeIf(String::isNotBlank) }
            }.orEmpty(),
            pickupNotesImages = root.photoUrls("pickupNotesImages"),
            discountType = root.nullableString("discountType"),
            discountValue = root.safeDouble("discountValue"),
            discountAmount = root.safeDouble("discountAmount"),
            outletName = root.nullableString("outletName")
                ?: root.optJSONObject("outlet")?.nullableString("name"),
            outletId = root.positiveInt("outletId") ?: root.optJSONObject("outlet")?.positiveInt("id"),
            outletPrintNote = root.optJSONObject("outlet")?.nullableString("printNote"),
            outletPrintBankQr = root.optJSONObject("outlet")?.takeIf { it.has("printBankQr") && !it.isNull("printBankQr") }
                ?.optBoolean("printBankQr"),
            deposit = com.anyrent.pos.domain.deposit.DepositPlanInfo.fromJson(root),
            returnNotes = root.nullableString("returnNotes"), // #1744
            pickupTotalAmount = optionalAmount(root, "pickupTotalAmount"), // #1750 (#505): absent or null = not recorded
            loyaltyPointsRedeemed = root.optInt("loyaltyPointsRedeemed", 0), // #1762
        )
    }

    private fun parseOrderItem(item: JSONObject): OrderItem? {
        val product = item.optJSONObject("product")
        // Prefer positive public IDs; keep optInt fallbacks for odd payloads.
        val productId = item.positiveInt("productId")
            ?: product?.positiveInt("id")
            ?: item.optInt("productId").takeIf { item.has("productId") && it > 0 }
            ?: product?.optInt("id")?.takeIf { it > 0 }
            ?: return null
        val productName = item.nullableString("productName")
            ?: product?.nullableString("name")
            ?: item.nullableString("name")
        val imageUrl = firstImageFromOrderItem(item, product)
        val deposit = when {
            item.has("deposit") && !item.isNull("deposit") -> item.safeDouble("deposit")
            item.has("productDeposit") && !item.isNull("productDeposit") -> item.safeDouble("productDeposit")
            product != null && product.has("deposit") -> product.safeDouble("deposit")
            else -> 0.0
        }
        val rentalDays = item.positiveInt("rentalDays")
            ?: item.positiveInt("rentDays")
            ?: item.optInt("rentalDays").takeIf { it > 0 }
            ?: 1
        val pricingType = (item.nullableString("pricingType")
            ?: product?.nullableString("pricingType")
            ?: "FIXED").uppercase()
        val unitPrice = item.safeDouble("unitPrice")
        val qty = item.optInt("quantity", 1).coerceAtLeast(1)
        return OrderItem(
            id = item.positiveInt("id") ?: item.optInt("id").takeIf { item.has("id") && it > 0 },
            productId = productId,
            productName = productName,
            quantity = qty,
            unitPrice = unitPrice,
            totalPrice = item.safeDouble("totalPrice").takeIf { it > 0 }
                ?: (unitPrice * qty),
            imageUrl = imageUrl,
            note = item.nullableString("notes") ?: product?.nullableString("note"),
            deposit = deposit,
            rentalDays = rentalDays,
            pricingType = pricingType,
            pricingSnapshot = com.anyrent.pos.domain.products.BlockSnapshot.from(item.optJSONObject("pricingSnapshot")),
        )
    }

    private fun firstImageFromOrderItem(item: JSONObject, product: JSONObject?): String? {
        // Snapshot may be string[] OR a JSON string of string[].
        val snapshot = item.optJSONArray("productImages")
            ?: item.nullableString("productImages")?.let { raw ->
                runCatching { JSONArray(raw) }.getOrNull()
            }
        if (snapshot != null) {
            for (i in 0 until snapshot.length()) {
                val asString = snapshot.optString(i).takeIf { it.isNotBlank() && it != "null" }
                if (asString != null && !asString.startsWith("{")) return asString
                snapshot.optJSONObject(i)?.let { obj ->
                    obj.nullableString("url")?.let { return it }
                    obj.nullableString("imageUrl")?.let { return it }
                }
            }
        }
        return product?.let { firstProductImageUrl(it) }
    }

    /** Prefer positive ints; JSON numbers may arrive as Int/Long/Double/String. */
    private fun JSONObject.positiveInt(key: String): Int? {
        if (!has(key) || isNull(key)) return null
        return when (val v = opt(key)) {
            is Int -> v.takeIf { it > 0 }
            is Long -> v.toInt().takeIf { v > 0 && v <= Int.MAX_VALUE }
            is Double -> v.toInt().takeIf { v > 0 && !v.isNaN() }
            is String -> v.trim().toIntOrNull()?.takeIf { it > 0 }
            is Number -> v.toInt().takeIf { it > 0 }
            else -> null
        }
    }

    /** optDouble returns NaN when missing — normalize to 0 for cart/money fields. */
    private fun JSONObject.safeDouble(key: String, default: Double = 0.0): Double {
        if (!has(key) || isNull(key)) return default
        val v = optDouble(key, default)
        return if (v.isNaN()) default else v
    }

    /**
     * API/`parseProductImages` stores product photos as a JSON string array:
     * `images: ["https://…"]` (iOS Product.images). Older payloads may use
     * `imageUrl` / `image`, or rare `{ "url": "…" }` objects.
     */
    private fun firstProductImageUrl(o: JSONObject): String? {
        o.nullableString("imageUrl")?.let { return it }
        o.nullableString("image")?.let { return it }
        val images = o.optJSONArray("images")
            ?: o.nullableString("images")?.let { raw -> runCatching { JSONArray(raw) }.getOrNull() }
            ?: return null
        for (i in 0 until images.length()) {
            val asString = images.optString(i).takeIf { it.isNotBlank() && it != "null" }
            if (asString != null && !asString.startsWith("{")) return asString
            val asObj = images.optJSONObject(i) ?: continue
            asObj.nullableString("url")?.let { return it }
            asObj.nullableString("imageUrl")?.let { return it }
        }
        return null
    }

    private fun JSONObject.nullableString(key: String): String? {
        if (!has(key) || isNull(key)) return null
        return optString(key)
            .trim()
            .takeIf { it.isNotEmpty() && !it.equals("null", ignoreCase = true) }
    }

    private fun parseStaff(o: JSONObject): StaffUser = StaffUser(
        id = o.optInt("id"),
        email = o.optString("email"),
        firstName = o.optString("firstName").takeIf { it.isNotBlank() },
        lastName = o.optString("lastName").takeIf { it.isNotBlank() },
        role = o.optString("role"),
        isActive = o.optBoolean("isActive", true),
    )

    private fun parseRankings(array: JSONArray): List<RankingItem> =
        (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            RankingItem(
                id = when {
                    o.has("id") -> o.optInt("id")
                    o.has("productId") -> o.optInt("productId")
                    o.has("customerId") -> o.optInt("customerId")
                    else -> 0
                }.takeIf { it > 0 },
                name = o.optString("name").ifBlank { o.optString("productName") }
                    .ifBlank { o.optString("customerName") },
                value = o.optDouble(
                    "totalAmount",
                    o.optDouble(
                        "totalRevenue",
                        o.optDouble("totalSpent", o.optDouble("revenue", o.optDouble("count", 0.0))),
                    ),
                ),
                subtitle = o.optString("subtitle").takeIf { it.isNotBlank() },
                imageUrl = o.optString("imageUrl")
                    .ifBlank { o.optString("image") }
                    .takeIf { it.isNotBlank() && !it.equals("null", ignoreCase = true) },
                note = o.optString("note")
                    .ifBlank { o.optString("description") }
                    .takeIf { it.isNotBlank() && !it.equals("null", ignoreCase = true) },
                category = o.optString("category")
                    .takeIf { it.isNotBlank() && !it.equals("null", ignoreCase = true) },
                rentalCount = o.optInt("rentalCount").takeIf { o.has("rentalCount") },
            )
        }

    companion object {
        private val createJsonMedia = "application/json; charset=utf-8".toMediaType()
        private val createImageMedia = "image/jpeg".toMediaType()

        /**
         * Body of `POST /api/orders` (#480): the JSON alone without note photos; with photos the multipart form the
         * iOS create sends — field `data` (the same JSON) plus one `notesImages` file part per photo.
         */
        fun createOrderBody(json: String, noteImages: List<ByteArray>): okhttp3.RequestBody {
            if (noteImages.isEmpty()) return json.toRequestBody(createJsonMedia)
            val multipart = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("data", json)
            noteImages.forEachIndexed { index, bytes ->
                multipart.addFormDataPart("notesImages", "notes_image_$index.jpg", bytes.toRequestBody(createImageMedia))
            }
            return multipart.build()
        }

        private const val CODE_TOKEN_EXPIRED = "TOKEN_EXPIRED"

        private fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            .build()

        @Volatile
        private var instance: ApiClient? = null

        fun get(): ApiClient = instance ?: synchronized(this) {
            instance ?: ApiClient().also { instance = it }
        }
    }
}

/** #951: one order line's own mode, days, deposit (per unit) and note, sent with its product id, quantity and price */
data class OrderLineExtra(
    val pricingType: String,
    val rentalDays: Int,
    val deposit: Double?,
    val note: String?,
    /** #1189: the line's price comes from a day-block table, so it is sent as BLOCK (with the option id) */
    val blockPriced: Boolean = false,
    val pricingOptionId: Int? = null,
)
