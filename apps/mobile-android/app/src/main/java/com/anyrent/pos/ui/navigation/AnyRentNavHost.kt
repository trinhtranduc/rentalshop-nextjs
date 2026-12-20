package com.anyrent.pos.ui.navigation

import com.anyrent.pos.domain.widget.TodayWidgetLink
import com.anyrent.pos.domain.widget.TodayWidgetLinks
import com.anyrent.pos.ui.widget.TodayWidgetSync
import com.anyrent.pos.data.CurrentOutlet
import com.anyrent.pos.ui.home.v2.OutletFallbackDialog
import kotlinx.coroutines.flow.drop
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.anyrent.pos.data.FeatureFlags
import com.anyrent.pos.domain.appconfig.MobileFeature
import com.anyrent.pos.ui.orders.v2.OrderDetailV2Screen
import com.anyrent.pos.ui.orders.v2.OrdersHomeScreen
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.anyrent.pos.R
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.CartStore
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.data.PlanRenewalStore
import com.anyrent.pos.push.DraftOrderReminder
import com.anyrent.pos.ui.auth.CheckEmailScreen
import com.anyrent.pos.ui.auth.ForgotPasswordScreen
import com.anyrent.pos.ui.auth.LoginScreen
import com.anyrent.pos.domain.appstart.AppStartRoute
import com.anyrent.pos.ui.auth.OnboardingScreen
import com.anyrent.pos.ui.auth.RegisterStoreScreen
import com.anyrent.pos.ui.auth.v2.EmailSentV2Screen
import com.anyrent.pos.domain.auth.EmailSentKind
import com.anyrent.pos.ui.auth.v2.ForgotPasswordV2Screen
import com.anyrent.pos.ui.auth.v2.LoginV2Screen
import com.anyrent.pos.ui.auth.v2.RegisterStoreV2Screen
import com.anyrent.pos.data.repository.SessionStoreAppConfigCache
import com.anyrent.pos.ui.availability.AvailabilityScreen
import com.anyrent.pos.ui.calendar.CalendarScreen
import com.anyrent.pos.ui.calendar.v2.CalendarV2Screen
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.customers.CustomersScreen
import com.anyrent.pos.ui.customers.v2.CustomerDetailV2Screen
import com.anyrent.pos.ui.customers.v2.CustomersListV2Screen
import com.anyrent.pos.ui.customers.v2.EditCustomerV2Screen
import com.anyrent.pos.ui.onboarding.OnboardingV2Screen
import com.anyrent.pos.ui.home.BarcodeMode
import com.anyrent.pos.ui.home.CameraBarcodeScreen
import com.anyrent.pos.ui.home.CartCheckoutScreen
import com.anyrent.pos.ui.home.HomeScreen
import com.anyrent.pos.ui.home.v2.CartV2Screen
import com.anyrent.pos.ui.home.v2.ProductCalendarScreen
import com.anyrent.pos.ui.home.v2.ProductDetailScreen
import com.anyrent.pos.ui.history.ChangeHistoryScreen
import com.anyrent.pos.ui.history.ChangeHistoryTarget
import com.anyrent.pos.ui.home.v2.ProductsHomeScreen
import com.anyrent.pos.ui.inbox.InboxScreen
import com.anyrent.pos.ui.inbox.InboxV2Screen
import com.anyrent.pos.ui.orders.FindOrderScreen
import com.anyrent.pos.ui.orders.OrderDetailScreen
import com.anyrent.pos.ui.orders.OrdersScreen
import com.anyrent.pos.domain.overview.OverviewLinks
import com.anyrent.pos.domain.overview.OverviewRelatedKind
import com.anyrent.pos.ui.overview.OverviewScreen
import com.anyrent.pos.ui.overview.v2.OverviewV2Screen
import com.anyrent.pos.ui.overview.v2.NotPickedUpScreen
import com.anyrent.pos.ui.overview.v2.OverviewRelatedScreen
import com.anyrent.pos.ui.overview.v2.OverviewTopAllScreen
import java.time.LocalDate
import com.anyrent.pos.domain.overview.DayRange
import com.anyrent.pos.domain.overview.OverviewTopKind
import com.anyrent.pos.ui.overview.v2.RentedOutScreen
import com.anyrent.pos.ui.settings.AppInfoScreen
import com.anyrent.pos.ui.settings.ExportAuthScreen
import com.anyrent.pos.ui.settings.PrinterNetworkScreen
import com.anyrent.pos.ui.settings.SettingsScreen
import com.anyrent.pos.ui.settings.StoreInfoScreen
import com.anyrent.pos.ui.settings.SubscriptionScreen
import com.anyrent.pos.ui.settings.UserManagementScreen
import com.anyrent.pos.ui.settings.v2.BankAccountsScreen
import com.anyrent.pos.ui.settings.v2.SettingsV2Screen
import com.anyrent.pos.ui.theme.AppMuted
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

object Routes {
    const val Login = "login"
    const val Forgot = "forgot"
    const val Register = "register"
    const val CheckEmail = "check-email/{email}"
    // #386 redesigned forgot password and its email-sent screen (flag newAuth)
    const val ForgotV2 = "forgot-v2?email={email}"
    const val EmailSentV2 = "email-sent-v2/{email}?kind={kind}"
    const val Onboarding = "onboarding"
    const val CameraBarcode = "camera-barcode/{mode}"
    const val StoreInfo = "store-info"
    const val Main = "main"
    const val Inbox = "inbox"
    // #1740: `start` = HAND_OVER / TAKE_RETURN from a list row: the new detail opens that sheet at once, then goes back
    const val OrderDetail = "order/{orderId}?start={start}"
    const val OrderCheck = "order-check"
    const val FindOrder = "find-order"
    // #388: optional period (overview top product); without it, every order of the entity
    const val AnalyticsOrders = "analytics-orders/{entityType}/{entityId}?start={start}&end={end}"
    const val OverviewStatusOrders = "overview-orders/{kind}/{startDate}/{endDate}"
    // #484: "Đang cho thuê" list of the redesigned overview (late returns first)
    const val RentedOut = "rented-out"
    // #496: "Chưa lấy đồ" list of the redesigned overview (past pickup day first)
    const val NotPickedUp = "not-picked-up"
    // #722: "Xem các đơn liên quan" of an overview figure ([OverviewRelatedKind.key]), rows add up to the figure
    const val OverviewRelated = "overview-related/{kind}/{startDate}/{endDate}"
    // #633: "Xem tất cả" of the overview's Top sản phẩm / Top khách hàng
    const val OverviewTopAll = "overview-top/{kind}/{startDate}/{endDate}"
    const val Cart = "cart"
    const val CartPreview = "cart-preview"
    const val ProductAvailability = "product-availability/{productId}"
    const val UserEdit = "user-edit/{userId}"
    const val Customers = "customers"
    const val Users = "users"
    const val Export = "export"
    // #1745 Vốn hàng (Cài đặt › Quản lý)
    const val StockValue = "stock-value"
    const val Printer = "printer"
    const val BankAccounts = "bank-accounts"
    const val AppInfo = "app-info"
    // #910 attendance: the QR scanner (#927: no "Chấm công" screen in between) and "Ca và công của tôi"
    const val Attendance = "attendance"
    const val MyShifts = "my-shifts"
    // #1124 "Đặt online": the requests list and one request
    const val Bookings = "bookings"
    const val BookingDetail = "booking/{requestId}"
    const val Subscription = "subscription"
    /** #1459 the plan ended: one screen in place of the app (owner pays, others ask the owner); no back */
    const val SubscriptionExpired = "subscription-expired"
    // #373 redesigned products and cart (flag newProducts)
    const val ProductDetailV2 = "product-v2/{productId}"
    // #642 "Lịch trống" month screen opened from the new product detail (the old availability route stays)
    const val ProductCalendar = "product-calendar/{productId}?day={day}"
    const val CartV2 = "cart-v2"
    // #387 redesigned customer detail (flag newCustomers)
    const val CustomerDetailV2 = "customer-v2/{customerId}"
    const val CustomerEditV2 = "customer-v2-edit/{customerId}"
    // #519 "Lịch sử thay đổi" of an order or a product (target = order | product)
    const val ChangeHistory = "changes/{target}/{id}?subtitle={subtitle}"

    fun orderDetail(id: Int) = "order/$id"
    fun orderDetail(id: Int, start: com.anyrent.pos.domain.orders.RowQuickAction) = "order/$id?start=${start.name}"
    fun bookingDetail(id: Int) = "booking/$id"
    fun analyticsOrders(entityType: String, entityId: Int) = "analytics-orders/$entityType/$entityId"
    fun analyticsOrders(entityType: String, entityId: Int, start: String, end: String) =
        "analytics-orders/$entityType/$entityId?start=$start&end=$end"
    fun overviewRelated(kind: String, startDate: String, endDate: String) = "overview-related/$kind/$startDate/$endDate"
    fun overviewStatusOrders(kind: String, startDate: String, endDate: String) =
        "overview-orders/$kind/$startDate/$endDate"
    fun overviewTopAll(kind: String, startDate: String, endDate: String) =
        "overview-top/$kind/$startDate/$endDate"
    fun productAvailability(id: Int) = "product-availability/$id"
    fun productDetailV2(id: Int) = "product-v2/$id"
    fun productCalendar(id: Int, day: String? = null) = if (day == null) "product-calendar/$id" else "product-calendar/$id?day=$day"
    fun customerDetailV2(id: Int) = "customer-v2/$id"
    fun customerEditV2(id: Int) = "customer-v2-edit/$id"
    fun changeHistory(target: ChangeHistoryTarget, id: Int, subtitle: String) =
        "changes/${target.name.lowercase()}/$id?subtitle=${android.net.Uri.encode(subtitle)}"

    /** The cart the user works in: the redesigned one behind `newProducts`, else the current one */
    fun cart(): String = if (FeatureFlags.isOn(MobileFeature.NEW_PRODUCTS)) CartV2 else Cart
}

private enum class MainTab(val route: String, val labelRes: Int) {
    Home("tab_home", R.string.home),
    Orders("tab_orders", R.string.orders),
    Calendar("tab_calendar", R.string.calendar),
    Overview("tab_overview", R.string.overview),
    Settings("tab_settings", R.string.settings),
}

@Composable
fun AnyRentNavHost(
    startOrderId: Int? = null,
    rootNavController: NavHostController = rememberNavController(),
) {
    // #1455: the pages come before login at first launch; the rule is in `AppStartRoute`, as on iOS. Decided once: the flag
    // changes on the first screens, and a NavHost whose start changes starts over.
    // #1459: a saved plan end in the past opens the expired screen first (it reads the status and goes on when active)
    val start = remember { planGate(startRoute(AppStartRoute.Moment.LAUNCH)) }

    fun navigateAfterLogin() {
        rootNavController.navigate(planGate(startRoute(AppStartRoute.Moment.LOGGED_IN))) {
            popUpTo(Routes.Login) { inclusive = true }
            launchSingleTop = true
        }
    }

    val context = LocalContext.current
    // #1381: the widget's worker can find the session gone while no screen is up; `sessionExpired` then reaches nobody,
    // and a recreated activity would restore its old screens with no session
    LaunchedEffect(rootNavController) {
        val route = rootNavController.currentDestination?.route
        if (!SessionStore.isLoggedIn && route != null && !showsWithoutSession(route)) {
            rootNavController.navigate(Routes.Login) {
                popUpTo(rootNavController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }
    LaunchedEffect(rootNavController) {
        SessionStore.sessionExpired.collect { code ->
            // #386: a wrong password is a 401 too; the new login is already on screen and shows it inline,
            // so do not rebuild it (that would wipe the message and the typed email)
            val onNewLogin = rootNavController.currentDestination?.route == Routes.Login && isNewAuthOn()
            if (onNewLogin) return@collect
            // Say why: another device signed in, the branch was turned off (#859), or the session simply ended (#344)
            val reason = ApiErrorMessages.sessionEndStringId(code)
            Toast.makeText(context, context.getString(reason), Toast.LENGTH_LONG).show()
            rootNavController.navigate(Routes.Login) {
                popUpTo(rootNavController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }

    // #1459: any call answered 403 SUBSCRIPTION_EXPIRED / _PERIOD_ENDED / _CANCELLED: the expired screen replaces the app (no error on every screen)
    LaunchedEffect(rootNavController) {
        PlanRenewalStore.ended.collect {
            val route = rootNavController.currentDestination?.route ?: return@collect
            if (!SessionStore.isLoggedIn || route == Routes.SubscriptionExpired || showsWithoutSession(route)) return@collect
            rootNavController.navigate(Routes.SubscriptionExpired) {
                popUpTo(rootNavController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }

    NavHost(navController = rootNavController, startDestination = start) {
        composable(Routes.SubscriptionExpired) {
            SubscriptionScreen(
                onBack = {},
                expiredGate = true,
                onActive = { notice ->
                    notice?.let(PlanRenewalStore::postNotice)
                    rootNavController.navigate(Routes.Main) {
                        popUpTo(rootNavController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onLoggedOut = {
                    rootNavController.navigate(Routes.Login) {
                        popUpTo(rootNavController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                },
            )
        }
        composable(Routes.Login) {
            // #386: redesigned auth behind `newAuth`, from the cached app config (before any login); a first
            // fetch that lands while the splash is up still applies
            val features by FeatureFlags.enabled.collectAsState()
            val newAuth = remember(features) { isNewAuthOn() }
            if (newAuth) {
                LoginV2Screen(
                    onLoggedIn = { navigateAfterLogin() },
                    onForgotPassword = { email -> rootNavController.navigate("forgot-v2?email=${Uri.encode(email)}") },
                    onRegister = { rootNavController.navigate(Routes.Register) },
                )
                return@composable
            }
            LoginScreen(
                onLoggedIn = { navigateAfterLogin() },
                onForgotPassword = { rootNavController.navigate(Routes.Forgot) },
                onRegister = { rootNavController.navigate(Routes.Register) },
            )
        }
        composable(
            Routes.ForgotV2,
            arguments = listOf(navArgument("email") { type = NavType.StringType; defaultValue = "" }),
        ) { entry ->
            ForgotPasswordV2Screen(
                initialEmail = entry.arguments?.getString("email").orEmpty(),
                onBack = { rootNavController.popBackStack() },
                onSent = { email -> rootNavController.navigate("email-sent-v2/${Uri.encode(email)}") },
            )
        }
        composable(Routes.Forgot) {
            ForgotPasswordScreen(
                onBack = { rootNavController.popBackStack() },
                onCheckEmail = { email ->
                    rootNavController.navigate("check-email/$email")
                },
            )
        }
        composable(Routes.Main) {
            MainTabs(
                rootNavController = rootNavController,
                startOrderId = startOrderId,
            )
        }
        composable(Routes.Inbox) {
            // #477: new inbox with the new products home (the screen that hosts the bell); off keeps the old one
            val features by FeatureFlags.enabled.collectAsState()
            if (MobileFeature.NEW_PRODUCTS in features) {
                InboxV2Screen(
                    onBack = { rootNavController.popBackStack() },
                    onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                    onOpenMyShifts = { rootNavController.navigate(Routes.MyShifts) },
                    onOpenBookingRequest = { id -> rootNavController.navigate(Routes.bookingDetail(id)) },
                )
            } else {
                InboxScreen(
                    onBack = { rootNavController.popBackStack() },
                    onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                    onOpenMyShifts = { rootNavController.navigate(Routes.MyShifts) },
                    onOpenBookingRequest = { id -> rootNavController.navigate(Routes.bookingDetail(id)) },
                )
            }
        }
        composable(
            Routes.OrderDetail,
            arguments = listOf(
                navArgument("orderId") { type = NavType.IntType },
                navArgument("start") {
                    type = NavType.StringType
                    nullable = true
                    defaultValue = null
                },
            ),
        ) { entry ->
            val id = entry.arguments?.getInt("orderId") ?: return@composable
            val start = entry.arguments?.getString("start")
                ?.let { name -> com.anyrent.pos.domain.orders.RowQuickAction.entries.firstOrNull { it.name == name } }
            // Redesigned detail behind the server flag (#372); the current screen otherwise
            val features by FeatureFlags.enabled.collectAsState()
            if (MobileFeature.NEW_ORDER_DETAIL in features) {
                OrderDetailV2Screen(
                    orderId = id,
                    startAction = start?.primary,
                    onOpenProduct = { productId -> rootNavController.navigate(Routes.productDetailV2(productId)) },
                    // #1740: only while this detail is on top. The row's sheet already goes back to the list; a second tap on
                    // ← while the screen slides out must not pop the list too (blank screen)
                    onBack = { if (rootNavController.currentBackStackEntry?.id == entry.id) rootNavController.popBackStack() },
                    onOpenHistory = { subtitle ->
                        rootNavController.navigate(Routes.changeHistory(ChangeHistoryTarget.ORDER, id, subtitle))
                    },
                    onEditInCart = {
                        MainTabRouter.openHome()
                        rootNavController.navigate(Routes.cart()) {
                            popUpTo(Routes.Main)
                            launchSingleTop = true
                        }
                    },
                )
                return@composable
            }
            OrderDetailScreen(orderId = id, onBack = { rootNavController.popBackStack() })
        }
        composable(Routes.OrderCheck) { entry ->
            val scannedProductId by entry.savedStateHandle
                .getStateFlow<Int?>("availabilityProductId", null)
                .collectAsState()
            AvailabilityScreen(
                onBack = { rootNavController.popBackStack() },
                onFindOrder = { rootNavController.navigate(Routes.FindOrder) },
                onScanProduct = { rootNavController.navigate("camera-barcode/availability") },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                scannedProductId = scannedProductId,
            )
        }
        composable(
            Routes.ProductAvailability,
            arguments = listOf(navArgument("productId") { type = NavType.IntType }),
        ) { entry ->
            val productId = entry.arguments?.getInt("productId") ?: return@composable
            AvailabilityScreen(
                onBack = { rootNavController.popBackStack() },
                onFindOrder = { rootNavController.navigate(Routes.FindOrder) },
                onScanProduct = { rootNavController.navigate("camera-barcode/availability") },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                scannedProductId = productId,
                focusedProductMode = true,
            )
        }
        composable(Routes.FindOrder) {
            FindOrderScreen(
                onBack = { rootNavController.popBackStack() },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
            )
        }
        composable(
            Routes.AnalyticsOrders,
            arguments = listOf(
                navArgument("entityType") { type = NavType.StringType },
                navArgument("entityId") { type = NavType.IntType },
                navArgument("start") { type = NavType.StringType; nullable = true; defaultValue = null },
                navArgument("end") { type = NavType.StringType; nullable = true; defaultValue = null },
            ),
        ) { entry ->
            val entityType = entry.arguments?.getString("entityType") ?: return@composable
            val entityId = entry.arguments?.getInt("entityId") ?: return@composable
            // #482: orders by product / customer get the flat header of the DT boards
            if (entityType == "product" || entityType == "customer") {
                com.anyrent.pos.ui.orders.v2.EntityOrdersScreen(
                    isProduct = entityType == "product",
                    entityId = entityId,
                    startDate = entry.arguments?.getString("start"),
                    endDate = entry.arguments?.getString("end"),
                    onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                    onOpenProduct = { id -> rootNavController.navigate(Routes.productDetailV2(id)) },
                    onOpenCustomer = { id -> rootNavController.navigate(Routes.customerDetailV2(id)) },
                    onBack = { rootNavController.popBackStack() },
                )
                return@composable
            }
            OrdersScreen(
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onOrderCheck = {},
                productId = entityId.takeIf { entityType == "product" },
                customerId = entityId.takeIf { entityType == "customer" },
                startDate = entry.arguments?.getString("start"),
                endDate = entry.arguments?.getString("end"),
                filteredTitle = stringResource(
                    if (entityType == "product") R.string.product_orders
                    else R.string.customer_orders,
                ),
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(
            Routes.OverviewStatusOrders,
            arguments = listOf(
                navArgument("kind") { type = NavType.StringType },
                navArgument("startDate") { type = NavType.StringType },
                navArgument("endDate") { type = NavType.StringType },
            ),
        ) { entry ->
            val kind = entry.arguments?.getString("kind") ?: return@composable
            val startDate = entry.arguments?.getString("startDate") ?: return@composable
            val endDate = entry.arguments?.getString("endDate") ?: return@composable
            val titleRes = OverviewLinks.listTitle(kind)
            // #388: "rented" / "late" are lists of now, not of the period
            val now = kind == OverviewLinks.RENTED || kind == OverviewLinks.LATE
            OrdersScreen(
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onOrderCheck = {},
                initialStatus = "PICKUPED".takeIf { now },
                snapshotKind = kind.takeUnless { now },
                startDate = startDate.takeUnless { now },
                endDate = endDate.takeUnless { now },
                filteredTitle = stringResource(titleRes),
                onBack = { rootNavController.popBackStack() },
                lateOnly = kind == OverviewLinks.LATE,
            )
        }
        composable(Routes.RentedOut) {
            RentedOutScreen(
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(
            Routes.OverviewTopAll,
            arguments = listOf(
                navArgument("kind") { type = NavType.StringType },
                navArgument("startDate") { type = NavType.StringType },
                navArgument("endDate") { type = NavType.StringType },
            ),
        ) { entry ->
            val kind = OverviewTopKind.from(entry.arguments?.getString("kind"))
            val range = DayRange(
                LocalDate.parse(entry.arguments?.getString("startDate").orEmpty()),
                LocalDate.parse(entry.arguments?.getString("endDate").orEmpty()),
            )
            OverviewTopAllScreen(
                kind = kind,
                range = range,
                onOpenRow = { id, start, end ->
                    val type = if (kind == OverviewTopKind.PRODUCTS) "product" else "customer"
                    rootNavController.navigate(Routes.analyticsOrders(type, id, start, end))
                },
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(
            Routes.OverviewRelated,
            arguments = listOf(
                navArgument("kind") { type = NavType.StringType },
                navArgument("startDate") { type = NavType.StringType },
                navArgument("endDate") { type = NavType.StringType },
            ),
        ) { entry ->
            val kind = OverviewRelatedKind.from(entry.arguments?.getString("kind")) ?: return@composable
            OverviewRelatedScreen(
                kind = kind,
                startDate = entry.arguments?.getString("startDate").orEmpty(),
                endDate = entry.arguments?.getString("endDate").orEmpty(),
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(Routes.NotPickedUp) {
            NotPickedUpScreen(
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(Routes.Cart) {
            CartCheckoutScreen(
                onBack = { rootNavController.popBackStack() },
                onPreview = {
                    rootNavController.navigate(Routes.CartPreview) {
                        launchSingleTop = true
                    }
                },
                onCreated = {
                    rootNavController.popBackStack(Routes.Cart, inclusive = true)
                    MainTabRouter.openOrdersList()
                },
                onViewCustomerOrders = { customer ->
                    rootNavController.navigate(Routes.analyticsOrders("customer", customer.id))
                },
            )
        }
        composable(
            Routes.ProductDetailV2,
            arguments = listOf(navArgument("productId") { type = NavType.IntType }),
        ) { entry ->
            ProductDetailScreen(
                productId = entry.arguments?.getInt("productId") ?: 0,
                onBack = { rootNavController.popBackStack() },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onOpenCalendar = { id -> rootNavController.navigate(Routes.productCalendar(id)) },
                onOpenAllOrders = { id -> rootNavController.navigate(Routes.analyticsOrders("product", id)) },
                onOpenHistory = { id, subtitle ->
                    rootNavController.navigate(Routes.changeHistory(ChangeHistoryTarget.PRODUCT, id, subtitle))
                },
            )
        }
        composable(
            Routes.ProductCalendar,
            arguments = listOf(
                navArgument("productId") { type = NavType.IntType },
                navArgument("day") { type = NavType.StringType; nullable = true; defaultValue = null },
            ),
        ) { entry ->
            ProductCalendarScreen(
                productId = entry.arguments?.getInt("productId") ?: 0,
                onBack = { rootNavController.popBackStack() },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                initialDay = entry.arguments?.getString("day")?.let { runCatching { java.time.LocalDate.parse(it) }.getOrNull() },
            )
        }
        composable(
            Routes.ChangeHistory,
            arguments = listOf(
                navArgument("target") { type = NavType.StringType },
                navArgument("id") { type = NavType.IntType },
                navArgument("subtitle") { type = NavType.StringType; nullable = true; defaultValue = null },
            ),
        ) { entry ->
            val target = if (entry.arguments?.getString("target") == "product") ChangeHistoryTarget.PRODUCT else ChangeHistoryTarget.ORDER
            ChangeHistoryScreen(
                target = target,
                id = entry.arguments?.getInt("id") ?: 0,
                subtitle = entry.arguments?.getString("subtitle").orEmpty(),
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(Routes.CartV2) {
            CartV2Screen(
                onBack = { rootNavController.popBackStack() },
                onOpenCalendar = { id, day -> rootNavController.navigate(Routes.productCalendar(id, day)) }, // #1241: day null = no focus day
                onAddItems = {
                    // #433: the product list on Home, not the screen that opened the cart (e.g. a customer)
                    val backStack = rootNavController.currentBackStack.value.map { it.destination.route }
                    val target = CartAddItems.popTarget(backStack)
                    if (target == null) {
                        rootNavController.popBackStack()
                    } else {
                        MainTabRouter.openHome()
                        rootNavController.popBackStack(target, inclusive = false)
                    }
                },
                // #476 "Xem đơn": the new order's detail in place of the (now empty) cart
                onOpenOrder = { id ->
                    rootNavController.navigate(Routes.orderDetail(id)) {
                        popUpTo(Routes.CartV2) { inclusive = true }
                    }
                },
                // #676: the saved order's detail (loaded fresh) in place of the cart, with "Đã lưu đơn #…"
                onOrderSaved = { id, number ->
                    val message = number?.let { context.getString(R.string.v2_edit_saved, it) }
                        ?: context.getString(R.string.v2_edit_saved_no_number)
                    android.widget.Toast.makeText(context, message, android.widget.Toast.LENGTH_SHORT).show()
                    rootNavController.navigate(Routes.orderDetail(id)) {
                        popUpTo(Routes.CartV2) { inclusive = true }
                    }
                },
                // #677 "Huỷ sửa": the order's detail again (loaded fresh) in place of the now empty cart
                onEditCancelled = { id ->
                    rootNavController.navigate(Routes.orderDetail(id)) {
                        popUpTo(Routes.CartV2) { inclusive = true }
                    }
                },
            )
        }
        composable(Routes.CartPreview) {
            CartCheckoutScreen(
                previewMode = true,
                onBack = { rootNavController.popBackStack() },
                onPreview = {},
                onCreated = {
                    // Leave cart + preview, land on Orders tab (not order detail).
                    rootNavController.popBackStack(Routes.Cart, inclusive = true)
                    MainTabRouter.openOrdersList()
                },
            )
        }
        composable(
            Routes.CameraBarcode,
            arguments = listOf(navArgument("mode") { type = NavType.StringType }),
        ) { entry ->
            val mode = when (entry.arguments?.getString("mode")) {
                "order" -> BarcodeMode.ORDER
                "availability" -> BarcodeMode.AVAILABILITY
                else -> BarcodeMode.PRODUCT
            }
            CameraBarcodeScreen(
                mode = mode,
                onBack = { rootNavController.popBackStack() },
                onOrderFound = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onProductFound = { product ->
                    rootNavController.previousBackStackEntry
                        ?.savedStateHandle
                        ?.set("availabilityProductId", product.id)
                },
            )
        }
        composable(Routes.Register) {
            val features by FeatureFlags.enabled.collectAsState()
            if (remember(features) { isNewAuthOn() }) {
                RegisterStoreV2Screen(
                    onBack = { rootNavController.popBackStack() },
                    // Like iOS: the "Kiểm tra email" screen for the activation email; back goes to login
                    onRegistered = { email ->
                        rootNavController.navigate("email-sent-v2/${Uri.encode(email)}?kind=${EmailSentKind.ACTIVATION.key}") {
                            popUpTo(Routes.Register) { inclusive = true }
                        }
                    },
                )
                return@composable
            }
            RegisterStoreScreen(
                onBack = { rootNavController.popBackStack() },
                onRegistered = {
                    rootNavController.navigate(Routes.Login) {
                        popUpTo(Routes.Register) { inclusive = true }
                    }
                },
            )
        }
        composable(
            Routes.CheckEmail,
            arguments = listOf(navArgument("email") { type = NavType.StringType }),
        ) { entry ->
            CheckEmailScreen(
                email = entry.arguments?.getString("email").orEmpty(),
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(
            Routes.EmailSentV2,
            arguments = listOf(
                navArgument("email") { type = NavType.StringType },
                navArgument("kind") {
                    type = NavType.StringType
                    defaultValue = EmailSentKind.RESET.key
                },
            ),
        ) { entry ->
            EmailSentV2Screen(
                email = entry.arguments?.getString("email").orEmpty(),
                kind = EmailSentKind.parse(entry.arguments?.getString("kind")),
                onBackToLogin = { rootNavController.popBackStack(Routes.Login, inclusive = false) },
            )
        }
        composable(Routes.Onboarding) {
            val finish = {
                rootNavController.navigate(startRoute(AppStartRoute.Moment.ONBOARDING_FINISHED)) {
                    popUpTo(Routes.Onboarding) { inclusive = true }
                    launchSingleTop = true
                }
            }
            // #387: redesigned onboarding behind `newAuth`; same "show once" storage. #1455: chosen once when the pages open, so a
            // config landing while they are up never swaps them. A fresh install has no config yet: unset is on, the new pages.
            val newAuth = remember { isNewAuthOn() }
            if (newAuth) {
                OnboardingV2Screen(onFinished = finish)
                return@composable
            }
            OnboardingScreen(onFinished = finish)
        }
        composable(Routes.StoreInfo) {
            // #459: Settings detail pages in the new style when `newSettings` is on
            val features by FeatureFlags.enabled.collectAsState()
            StoreInfoScreen(onBack = { rootNavController.popBackStack() }, v2 = MobileFeature.NEW_SETTINGS in features)
        }
        composable(Routes.Subscription) {
            SubscriptionScreen(
                onBack = { rootNavController.popBackStack() },
                onLoggedOut = {
                    rootNavController.navigate(Routes.Login) {
                        popUpTo(rootNavController.graph.id) { inclusive = true }
                    }
                },
            )
        }
        composable(Routes.Customers) {
            // #387: redesigned list behind `newCustomers`
            val features by FeatureFlags.enabled.collectAsState()
            if (MobileFeature.NEW_CUSTOMERS in features) {
                CustomersListV2Screen(
                    onBack = { rootNavController.popBackStack() },
                    onOpen = { row -> rootNavController.navigate(Routes.customerDetailV2(row.id)) },
                )
                return@composable
            }
            CustomersScreen(
                onBack = { rootNavController.popBackStack() },
                onViewOrders = { customer ->
                    rootNavController.navigate(Routes.analyticsOrders("customer", customer.id))
                },
            )
        }
        composable(
            Routes.CustomerDetailV2,
            arguments = listOf(navArgument("customerId") { type = NavType.IntType }),
        ) { entry ->
            val customerId = entry.arguments?.getInt("customerId") ?: 0
            val edits by entry.savedStateHandle.getStateFlow("customerEdits", 0).collectAsState()
            CustomerDetailV2Screen(
                customerId = customerId,
                refreshToken = edits,
                onEdit = { rootNavController.navigate(Routes.customerEditV2(customerId)) },
                onBack = { rootNavController.popBackStack() },
                onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                onCreateOrder = { customer ->
                    // A new cart for this customer: an order being edited is dropped first
                    if (CartStore.isEditing) CartStore.clear()
                    CartStore.setCustomer(customer)
                    rootNavController.navigate(Routes.cart())
                },
            )
        }
        composable(
            Routes.CustomerEditV2,
            arguments = listOf(navArgument("customerId") { type = NavType.IntType }),
        ) { entry ->
            EditCustomerV2Screen(
                customerId = entry.arguments?.getInt("customerId") ?: 0,
                onBack = { rootNavController.popBackStack() },
                onSaved = {
                    rootNavController.previousBackStackEntry?.savedStateHandle?.let { handle ->
                        handle["customerEdits"] = (handle.get<Int>("customerEdits") ?: 0) + 1
                    }
                    rootNavController.popBackStack()
                },
            )
        }
        composable(Routes.Users) {
            val features by FeatureFlags.enabled.collectAsState()
            UserManagementScreen(
                onBack = { rootNavController.popBackStack() },
                v2 = MobileFeature.NEW_SETTINGS in features,
            )
        }
        composable(Routes.StockValue) {
            com.anyrent.pos.ui.settings.v2.StockValueScreen(
                onOpenProduct = { id -> rootNavController.navigate(Routes.productDetailV2(id)) },
                onBack = { rootNavController.popBackStack() },
            )
        }
        composable(Routes.Export) {
            val features by FeatureFlags.enabled.collectAsState()
            ExportAuthScreen(onBack = { rootNavController.popBackStack() }, v2 = MobileFeature.NEW_SETTINGS in features)
        }
        composable(Routes.Printer) {
            val features by FeatureFlags.enabled.collectAsState()
            PrinterNetworkScreen(onBack = { rootNavController.popBackStack() }, v2 = MobileFeature.NEW_SETTINGS in features)
        }
        composable(Routes.BankAccounts) {
            BankAccountsScreen(onBack = { rootNavController.popBackStack() })
        }
        // #927: Vào ca / Ra ca of the Cài đặt card opens the scanner straight away; the result goes back to the card
        composable(Routes.Attendance) {
            // Pop only this screen once (a close tapped while the result arrives must not pop Cài đặt)
            fun close() {
                if (rootNavController.currentDestination?.route == Routes.Attendance) rootNavController.popBackStack()
            }
            com.anyrent.pos.ui.attendance.AttendanceScanScreen(
                onClose = ::close,
                onResult = { outcome ->
                    com.anyrent.pos.ui.attendance.AttendanceCardStore.onScanned(outcome)
                    close()
                },
            )
        }
        composable(Routes.MyShifts) {
            com.anyrent.pos.ui.attendance.MyShiftsScreen(onBack = { rootNavController.popBackStack() })
        }
        composable(Routes.Bookings) {
            com.anyrent.pos.ui.booking.BookingRequestsScreen(
                onBack = { rootNavController.popBackStack() },
                onOpenRequest = { id -> rootNavController.navigate(Routes.bookingDetail(id)) },
            )
        }
        composable(
            Routes.BookingDetail,
            arguments = listOf(navArgument("requestId") { type = NavType.IntType }),
        ) { entry ->
            com.anyrent.pos.ui.booking.BookingRequestDetailScreen(
                requestId = entry.arguments?.getInt("requestId") ?: 0,
                onBack = { rootNavController.popBackStack() },
                onOpenCart = { rootNavController.navigate(Routes.cart()) },
            )
        }
        composable(Routes.AppInfo) {
            val features by FeatureFlags.enabled.collectAsState()
            AppInfoScreen(onBack = { rootNavController.popBackStack() }, v2 = MobileFeature.NEW_SETTINGS in features)
        }
    }

    LaunchedOpenDraftCart(rootNavController)
    LaunchedOpenWidgetLink(rootNavController)
    LaunchedOpenMyShifts(rootNavController)
    LaunchedOpenBookingRequest(rootNavController)
}

/** #1124: a tapped `BOOKING_REQUEST` push opens that request once the user is signed in and past login */
@Composable
private fun LaunchedOpenBookingRequest(navController: NavHostController) {
    val pending by com.anyrent.pos.push.BookingPush.pendingRequestId.collectAsState()
    val currentRoute = navController.currentBackStackEntryAsState().value?.destination?.route
    LaunchedEffect(pending, currentRoute) {
        if (pending == null || !SessionStore.isLoggedIn) return@LaunchedEffect
        val dest = currentRoute ?: return@LaunchedEffect
        if (dest != Routes.Main && dest != Routes.Inbox && dest != Routes.Bookings && dest != Routes.BookingDetail) return@LaunchedEffect
        val id = com.anyrent.pos.push.BookingPush.consume() ?: return@LaunchedEffect
        navController.navigate(Routes.bookingDetail(id))
    }
}

/** #910: a tapped `SHIFT_CHANGED` push opens "Ca và công của tôi" once the user is signed in and past login */
@Composable
private fun LaunchedOpenMyShifts(navController: NavHostController) {
    val pending by com.anyrent.pos.push.AttendancePush.pendingOpenMyShifts.collectAsState()
    val currentRoute = navController.currentBackStackEntryAsState().value?.destination?.route
    LaunchedEffect(pending, currentRoute) {
        if (!pending || !SessionStore.isLoggedIn) return@LaunchedEffect
        val dest = currentRoute ?: return@LaunchedEffect
        if (dest != Routes.Main && dest != Routes.Inbox) return@LaunchedEffect
        if (!com.anyrent.pos.push.AttendancePush.consume()) return@LaunchedEffect
        navController.navigate(Routes.MyShifts) { launchSingleTop = true }
    }
}

/**
 * Edit order = load it into the cart (same as the list swipe "Sửa"). Shared by the orders list and the
 * new order detail (#372). Fetch on IO, cart on the caller's thread.
 */
internal suspend fun loadOrderIntoCart(orderId: Int): Result<Unit> {
    val detail = withContext(Dispatchers.IO) { ApiClient.get().getOrder(orderId) }
        .getOrElse { return Result.failure(Exception(it.message ?: "Could not load order", it)) }
    return runCatching { CartStore.loadFromOrderDetail(detail) }
        .recoverCatching {
            // #1079: all 10 carts are open
            if (it is com.anyrent.pos.data.CartLimitException) {
                throw Exception(com.anyrent.pos.AnyRentApp.instance?.getString(R.string.v2_cart_multi_limit) ?: "cart_limit", it)
            }
            throw Exception(it.message ?: "Could not load order into cart", it)
        }
}

@Composable
private fun MainTabs(
    rootNavController: NavHostController,
    startOrderId: Int?,
) {
    val tabNav = rememberNavController()
    val backStack by tabNav.currentBackStackEntryAsState()
    val current = backStack?.destination?.route
    val scope = rememberCoroutineScope()
    var editOrderError by remember { mutableStateOf<String?>(null) }
    var editOrderLoading by remember { mutableStateOf(false) }
    val unselectedTabColor = if (isSystemInDarkTheme()) {
        MaterialTheme.colorScheme.onSurfaceVariant
    } else {
        AppMuted
    }

    fun editOrderIntoCart(orderId: Int) {
        if (editOrderLoading) return
        scope.launch {
            editOrderLoading = true
            editOrderError = null
            val result = loadOrderIntoCart(orderId)
            editOrderLoading = false
            result
                .onSuccess {
                    MainTabRouter.openHome()
                    rootNavController.navigate(Routes.cart()) {
                        launchSingleTop = true
                    }
                }
                .onFailure { editOrderError = it.message }
        }
    }

    LaunchedOpenPendingOrder(rootNavController, startOrderId)
    // #1413: the notification question waits for Home, with nothing on top of the tabs
    val rootEntry by rootNavController.currentBackStackEntryAsState()
    AskNotificationPermissionOnHome(homeInFront = rootEntry?.destination?.route == Routes.Main && current == MainTab.Home.route)
    // #1381: Main shows after a sign-in too: the widget's file belongs to this account from now on
    LaunchedEffect(Unit) { TodayWidgetSync.refreshSoon() }
    // #1706: order rows anywhere (Orders, Overview lists) show the phone as the shop set it; read once after sign-in
    LaunchedEffect(Unit) { com.anyrent.pos.data.OrderSettingsStore.refresh() }

    // #828: a merchant's active branches for the Home button; a remembered branch that was turned off falls back to
    // the default and the merchant is told once. A branch change reloads every order and stock view, like an order
    // change does (Orders, Calendar, Overview compare the same version when shown).
    LaunchedEffect(Unit) { CurrentOutlet.refresh() }
    LaunchedEffect(Unit) { CurrentOutlet.version.drop(1).collect { OrdersChanged.notifyChanged() } }
    OutletFallbackDialog()

    // #1459 "Đã gia hạn đến …" after paying on the expired screen: a short snackbar on Home, no celebration
    val planNotice = remember { androidx.compose.material3.SnackbarHostState() }
    LaunchedEffect(Unit) { PlanRenewalStore.consumeNotice()?.let { planNotice.showSnackbar(it) } }

    LaunchedEffect(Unit) {
        MainTabRouter.selectTab.collect { route ->
            tabNav.navigate(route) {
                popUpTo(tabNav.graph.findStartDestination().id) { saveState = true }
                launchSingleTop = true
                // Fresh list after create — don't restore a stale Orders snapshot.
                restoreState = false
            }
            MainTabRouter.tabShown(route)
        }
    }

    Scaffold(
        snackbarHost = { androidx.compose.material3.SnackbarHost(planNotice) },
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surface,
                tonalElevation = 0.dp,
            ) {
                MainTab.entries.forEach { tab ->
                    val selected = current == tab.route
                    NavigationBarItem(
                        selected = selected,
                        onClick = {
                            tabNav.navigate(tab.route) {
                                popUpTo(tabNav.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = {
                            Icon(
                                when (tab) {
                                    MainTab.Home -> Icons.Default.Home
                                    MainTab.Orders -> Icons.Default.ReceiptLong
                                    MainTab.Calendar -> Icons.Default.CalendarMonth
                                    MainTab.Overview -> Icons.Default.BarChart
                                    MainTab.Settings -> Icons.Default.Settings
                                },
                                contentDescription = stringResource(tab.labelRes),
                            )
                        },
                        // Keep tab bar height stable: never wrap labels (VI "Trang chủ"
                        // etc. otherwise grow NavigationBar vertically with 5 items).
                        alwaysShowLabel = true,
                        label = {
                            Text(
                                text = stringResource(tab.labelRes),
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                                textAlign = TextAlign.Center,
                                style = MaterialTheme.typography.labelSmall,
                                fontSize = 11.sp,
                                lineHeight = 12.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = MaterialTheme.colorScheme.onSurface,
                            selectedTextColor = MaterialTheme.colorScheme.onSurface,
                            unselectedIconColor = unselectedTabColor,
                            unselectedTextColor = unselectedTabColor,
                            indicatorColor = Color.Transparent,
                        ),
                    )
                }
            }
        }
    ) { padding ->
        NavHost(
            navController = tabNav,
            startDestination = MainTab.Home.route,
            modifier = Modifier.padding(padding),
        ) {
            composable(MainTab.Home.route) {
                // #373: the redesigned Home behind `newProducts`; off keeps the current Home
                val features by FeatureFlags.enabled.collectAsState()
                if (MobileFeature.NEW_PRODUCTS in features) {
                    ProductsHomeScreen(
                        onOpenProduct = { id -> rootNavController.navigate(Routes.productDetailV2(id)) },
                        onOpenCart = { rootNavController.navigate(Routes.CartV2) },
                        onOpenSubscription = { rootNavController.navigate(Routes.Subscription) { launchSingleTop = true } },
                    )
                } else {
                    HomeScreen(
                        onOpenCart = { rootNavController.navigate(Routes.Cart) },
                        onOpenProduct = { id -> rootNavController.navigate(Routes.productDetailV2(id)) },
                        onOpenInbox = { rootNavController.navigate(Routes.Inbox) },
                        onCheckProductAvailability = { id ->
                            rootNavController.navigate(Routes.productAvailability(id))
                        },
                    )
                }
            }
            composable(MainTab.Orders.route) {
                // Redesigned orders tab behind the server flag (#371); the current list otherwise
                val features by FeatureFlags.enabled.collectAsState()
                if (MobileFeature.NEW_ORDERS in features) {
                    OrdersHomeScreen(
                        onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                        onOpenBookings = { rootNavController.navigate(Routes.Bookings) },
                        // #1740: the row button needs the new detail (it opens the sheet there)
                        onStartAction = if (MobileFeature.NEW_ORDER_DETAIL in features) {
                            { id, action -> rootNavController.navigate(Routes.orderDetail(id, action)) }
                        } else {
                            null
                        },
                    )
                    return@composable
                }
                OrdersScreen(
                    onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                    onOrderCheck = { rootNavController.navigate(Routes.OrderCheck) },
                    onCameraScan = { rootNavController.navigate("camera-barcode/order") },
                    onEditOrder = { id -> editOrderIntoCart(id) },
                )
            }
            composable(MainTab.Calendar.route) {
                // #374: redesigned calendar behind `newCalendar`; off keeps the current screen
                val features by FeatureFlags.enabled.collectAsState()
                if (MobileFeature.NEW_CALENDAR in features) {
                    CalendarV2Screen(
                        onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                        // #1740: the row button needs the new detail (it opens the sheet there)
                        onStartAction = if (MobileFeature.NEW_ORDER_DETAIL in features) {
                            { id, action -> rootNavController.navigate(Routes.orderDetail(id, action)) }
                        } else {
                            null
                        },
                    )
                    return@composable
                }
                CalendarScreen(onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) })
            }
            composable(MainTab.Overview.route) {
            // #374: redesigned overview behind `newOverview`
            val features by FeatureFlags.enabled.collectAsState()
            if (MobileFeature.NEW_OVERVIEW in features) {
                OverviewV2Screen(
                    onOpenProduct = { id, start, end -> rootNavController.navigate(Routes.analyticsOrders("product", id, start, end)) },
                    onOpenCustomer = { id, start, end -> rootNavController.navigate(Routes.analyticsOrders("customer", id, start, end)) },
                    onOpenTopAll = { kind, start, end -> rootNavController.navigate(Routes.overviewTopAll(kind, start, end)) },
                    onOpenRentedOut = { rootNavController.navigate(Routes.RentedOut) { launchSingleTop = true } },
                    onOpenNotPickedUp = { rootNavController.navigate(Routes.NotPickedUp) { launchSingleTop = true } },
                    onOpenRelated = { kind, start, end -> rootNavController.navigate(Routes.overviewRelated(kind, start, end)) },
                    // #1059: a row of "Đơn tạo hôm nay"
                    onOpenOrder = { id -> rootNavController.navigate(Routes.orderDetail(id)) },
                    // #496: "Việc hôm nay" rows open the Orders tab, like tapping the tab
                    onOpenOrdersTab = { MainTabRouter.openOrdersList(refresh = false) },
                )
                return@composable
            }
            OverviewScreen(
                onViewProductOrders = { item ->
                    item.id?.let { rootNavController.navigate(Routes.analyticsOrders("product", it)) }
                },
                onViewCustomerOrders = { item ->
                    item.id?.let { rootNavController.navigate(Routes.analyticsOrders("customer", it)) }
                },
            )
            }
            composable(MainTab.Settings.route) {
                // #374: redesigned settings behind `newSettings`; same sub-screens
                val features by FeatureFlags.enabled.collectAsState()
                if (MobileFeature.NEW_SETTINGS in features) {
                    SettingsV2Screen(
                        onOpenStore = { rootNavController.navigate(Routes.StoreInfo) },
                        onOpenPrinter = { rootNavController.navigate(Routes.Printer) },
                        onOpenCustomers = { rootNavController.navigate(Routes.Customers) },
                        onOpenUsers = { rootNavController.navigate(Routes.Users) },
                        onOpenExport = { rootNavController.navigate(Routes.Export) },
                        onOpenAppInfo = { rootNavController.navigate(Routes.AppInfo) },
                        onOpenInbox = { rootNavController.navigate(Routes.Inbox) },
                        onOpenBankAccounts = { rootNavController.navigate(Routes.BankAccounts) },
                        onOpenAttendance = { rootNavController.navigate(Routes.Attendance) { launchSingleTop = true } },
                        onOpenMyShifts = { rootNavController.navigate(Routes.MyShifts) },
                        onOpenSubscription = { rootNavController.navigate(Routes.Subscription) { launchSingleTop = true } },
                        onOpenStockValue = { rootNavController.navigate(Routes.StockValue) { launchSingleTop = true } },
                        onOpenHome = {
                            tabNav.navigate(MainTab.Home.route) {
                                popUpTo(tabNav.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        onLoggedOut = {
                            rootNavController.navigate(Routes.Login) {
                                popUpTo(Routes.Main) { inclusive = true }
                            }
                        },
                    )
                    return@composable
                }
                SettingsScreen(
                    onOpenUsers = { rootNavController.navigate(Routes.Users) },
                    onOpenCustomers = { rootNavController.navigate(Routes.Customers) },
                    onOpenExport = { rootNavController.navigate(Routes.Export) },
                    onOpenPrinter = { rootNavController.navigate(Routes.Printer) },
                    onOpenAppInfo = { rootNavController.navigate(Routes.AppInfo) },
                    onOpenStore = { rootNavController.navigate(Routes.StoreInfo) },
                    onOpenSubscription = { rootNavController.navigate(Routes.Subscription) },
                    onOpenNotifications = { rootNavController.navigate(Routes.Inbox) },
                    onOpenBankAccounts = { rootNavController.navigate(Routes.BankAccounts) },
                        onOpenAttendance = { rootNavController.navigate(Routes.Attendance) { launchSingleTop = true } },
                        onOpenMyShifts = { rootNavController.navigate(Routes.MyShifts) },
                    onLoggedOut = {
                        rootNavController.navigate(Routes.Login) {
                            popUpTo(Routes.Main) { inclusive = true }
                        }
                    },
                )
            }
        }
    }

    editOrderError?.let { message ->
        AppAlertError(
            title = stringResource(R.string.edit_order),
            message = message,
            onDismiss = { editOrderError = null },
        )
    }

    if (editOrderLoading) {
        Dialog(
            onDismissRequest = {},
            properties = DialogProperties(
                dismissOnBackPress = false,
                dismissOnClickOutside = false,
            ),
        ) {
            Box(
                Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator()
            }
        }
    }
}

/** #386: `newAuth` from the cached app config (written on every successful fetch), else the live flags */
private fun isNewAuthOn(): Boolean =
    MobileFeature.NEW_AUTH in (SessionStoreAppConfigCache.read()?.features ?: FeatureFlags.enabled.value)

@Composable
private fun LaunchedOpenPendingOrder(navController: NavHostController, startOrderId: Int?) {
    androidx.compose.runtime.LaunchedEffect(startOrderId, SessionStore.pendingOrderId) {
        val id = startOrderId ?: SessionStore.pendingOrderId
        if (id != null && SessionStore.isLoggedIn) {
            SessionStore.pendingOrderId = null
            navController.navigate(Routes.orderDetail(id))
        }
    }
}

/** The screens of someone not signed in */
internal fun isSignInRoute(route: String): Boolean =
    route == Routes.Login || route == Routes.Forgot || route == Routes.ForgotV2 || route == Routes.Register ||
        route == Routes.EmailSentV2 || route.startsWith("check-email")

/** #1455: what may stay on screen with no session: the sign-in screens and the first-launch pages */
internal fun showsWithoutSession(route: String): Boolean = isSignInRoute(route) || route == Routes.Onboarding

/** #1459: Main becomes the expired screen when the plan's saved end is in the past (login or the last status read) */
private fun planGate(route: String): String =
    if (route == Routes.Main && SessionStore.isLoggedIn && PlanRenewalStore.periodOverFromCache()) Routes.SubscriptionExpired else route

/** #1455: where a moment leads, from what this install has stored now */
private fun startRoute(moment: AppStartRoute.Moment): String {
    if (AppStartRoute.endsOnboarding(moment)) SessionStore.onboardingDone = true
    return when (AppStartRoute.next(moment, SessionStore.isLoggedIn, SessionStore.onboardingDone)) {
        AppStartRoute.ONBOARDING -> Routes.Onboarding
        AppStartRoute.LOGIN -> Routes.Login
        AppStartRoute.MAIN -> Routes.Main
    }
}

/** #1381 the home-screen widget: a job opens its order, the header opens "Việc cần làm". Waits for the sign-in screens to end. */
@Composable
private fun LaunchedOpenWidgetLink(navController: NavHostController) {
    val pending by TodayWidgetLinks.pending.collectAsState()
    val currentRoute = navController.currentBackStackEntryAsState().value?.destination?.route
    LaunchedEffect(pending, currentRoute) {
        if (pending == null || !SessionStore.isLoggedIn) return@LaunchedEffect
        val dest = currentRoute ?: return@LaunchedEffect
        if (isSignInRoute(dest) || dest == Routes.Onboarding) return@LaunchedEffect
        when (val link = TodayWidgetLinks.consume()) {
            is TodayWidgetLink.Order -> navController.navigate(Routes.orderDetail(link.id))
            TodayWidgetLink.Todo -> {
                MainTabRouter.openTodo()
                navController.popBackStack(Routes.Main, inclusive = false)
            }
            null -> Unit
        }
    }
}

@Composable
private fun LaunchedOpenDraftCart(navController: NavHostController) {
    val pending by DraftOrderReminder.pendingOpenCart.collectAsState()
    val currentRoute = navController.currentBackStackEntryAsState().value?.destination?.route
    LaunchedEffect(pending, currentRoute) {
        if (!pending || !SessionStore.isLoggedIn) return@LaunchedEffect
        val dest = currentRoute ?: return@LaunchedEffect
        if (dest == Routes.Login ||
            dest == Routes.Forgot ||
            dest == Routes.Register ||
            dest == Routes.Onboarding ||
            dest.startsWith("check-email") ||
            dest == Routes.ForgotV2 ||
            dest == Routes.EmailSentV2
        ) {
            return@LaunchedEffect
        }
        if (!DraftOrderReminder.consumeOpenCart()) return@LaunchedEffect
        MainTabRouter.openHome()
        navController.navigate(Routes.cart()) { launchSingleTop = true }
    }
}
