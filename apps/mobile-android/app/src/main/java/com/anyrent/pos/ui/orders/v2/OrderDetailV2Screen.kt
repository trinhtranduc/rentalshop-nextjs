package com.anyrent.pos.ui.orders.v2

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.MoveToInbox
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Share
import androidx.compose.ui.graphics.vector.ImageVector
import com.anyrent.pos.domain.orders.ReorderCart
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.StickyNote2
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import com.anyrent.pos.domain.orders.OrderPhotoLogic
import androidx.core.content.ContextCompat
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.anyrent.pos.R
import com.anyrent.pos.data.ApiParity
import com.anyrent.pos.data.CartStore
import com.anyrent.pos.data.CurrentOutlet
import com.anyrent.pos.data.DepositModeStore
import com.anyrent.pos.data.DepositPlanApi
import com.anyrent.pos.data.PermissionManager
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.domain.deposit.DepositPlanLogic
import com.anyrent.pos.domain.deposit.OrderInstallment
import com.anyrent.pos.domain.error.AppError
import com.anyrent.pos.data.model.OrderDetail
import com.anyrent.pos.data.model.OrderItem
import com.anyrent.pos.domain.ShopTime
import com.anyrent.pos.domain.error.ApiErrorMessages
import com.anyrent.pos.domain.orders.BalancePayment
import com.anyrent.pos.domain.orders.OrderRowDates
import com.anyrent.pos.domain.orders.DetailPrimary
import com.anyrent.pos.domain.orders.OrderActionSheet
import com.anyrent.pos.domain.orders.RentedOrderEdit
import com.anyrent.pos.domain.orders.OrderDetailHeader
import com.anyrent.pos.domain.orders.OrderDetailLogic
import com.anyrent.pos.domain.orders.OrderItemOpenLogic
import com.anyrent.pos.domain.orders.ItemsReceivedLogic
import com.anyrent.pos.domain.orders.SettleKind
import com.anyrent.pos.domain.orders.OrderMoneyLine
import com.anyrent.pos.domain.orders.OrderMoneyPlan
import com.anyrent.pos.domain.history.ChangeHistory
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.ui.history.changeHistoryTexts
import com.anyrent.pos.print.PrintFeedback
import com.anyrent.pos.print.ThermalPrinter
import com.anyrent.pos.ui.common.AppAlertConfirm
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.common.FullScreenImagePreview
import com.anyrent.pos.ui.common.LoadingBox
import com.anyrent.pos.ui.common.copyUriToCacheFile
import com.anyrent.pos.ui.common.fileToNotesJpegBytes
import com.anyrent.pos.domain.orders.OrderPlanDays
import com.anyrent.pos.ui.common.formatDayShort
import com.anyrent.pos.ui.common.formatMoneyVnd
import com.anyrent.pos.domain.products.CartV2Logic
import com.anyrent.pos.domain.products.blockDetailLines
import com.anyrent.pos.ui.home.v2.orderItemPricingParts
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import com.anyrent.pos.ui.navigation.loadOrderIntoCart
import com.anyrent.pos.ui.orders.shareOrderReceipt
import com.anyrent.pos.ui.theme.DS
import java.io.File
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class DetailSheet { HAND_OVER, RETURN, NOTES, COLLATERAL }

internal fun OrderDetail.balancePayments(): List<BalancePayment> =
    payments.map { BalancePayment(it.amount, it.status, it.notes) }

/** `03/10/26` — shop civil day (#602), dd/mm/yy since #888 */
internal fun shortDay(value: String?, zone: ZoneId = ShopTime.zone): String =
    OrdersHomeLogic.parseInstant(value)?.let { OrderRowDates.dmy(it, zone) } ?: "—"

/**
 * Redesigned order detail behind `newOrderDetail` (#372, boards CT-gon, CT-qua-han, CT-ban):
 * one primary action by status, ⋯ for the rest, hand-over and return sheets with the API money rule.
 */
@Composable
fun OrderDetailV2Screen(
    orderId: Int,
    onBack: () -> Unit,
    onEditInCart: () -> Unit,
    /** #519 "Lịch sử thay đổi", with the screen subtitle "Đơn #… · <customer>" */
    onOpenHistory: (subtitle: String) -> Unit = {},
    /**
     * #1740: Giao đồ / Nhận trả tapped on a list row: the sheet opens once the order is loaded, and the screen goes back
     * to the list after it (confirmed or not). Nothing happens when the order moved on meanwhile (the detail stays).
     */
    startAction: DetailPrimary? = null,
    /** #1814: a tap on an item line opens the product detail of that line (route `product-v2/{id}`) */
    onOpenProduct: (productId: Int) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val factory = remember(orderId) { OrderDetailV2ViewModel.Factory(orderId) }
    val vm: OrderDetailV2ViewModel = viewModel(key = "order-detail-v2-$orderId", factory = factory)
    val state by vm.state.collectAsState()
    val printerPrefs = remember { context.getSharedPreferences("anyrent.printer", 0) }

    var sheet by remember { mutableStateOf<DetailSheet?>(null) }
    var menuOpen by remember { mutableStateOf(false) }
    // #519: "N lần thay đổi · gần nhất …" under "Lịch sử thay đổi", read when the sheet opens
    var historyPage by remember { mutableStateOf<ChangeHistory.Page?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    // #1199 "Thu cọc theo giai đoạn": the stage being collected / voided, the unpaid-stages sheet, the cancel sheet, the plan editor
    var collecting by remember { mutableStateOf<OrderInstallment?>(null) }
    var collectThenHandOver by remember { mutableStateOf(false) }
    var showUnpaid by remember { mutableStateOf(false) }
    var voiding by remember { mutableStateOf<OrderInstallment?>(null) }
    var voidError by remember { mutableStateOf<String?>(null) }
    var cancelSheet by remember { mutableStateOf(false) }
    var editingPlan by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var previewImage by remember { mutableStateOf<Any?>(null) }
    // Notes draft lives here so the gallery round-trip cannot drop it with the sheet
    var notesText by remember { mutableStateOf("") }
    var notesKept by remember { mutableStateOf<List<String>>(emptyList()) }
    var notesFiles by remember { mutableStateOf<List<File>>(emptyList()) }
    var notesPicking by remember { mutableStateOf(false) }
    var notesError by remember { mutableStateOf<String?>(null) }
    // #1418 condition photos: picker round-trips and the camera
    var photoPicking by remember { mutableStateOf(false) }
    var photoCamera by remember { mutableStateOf(false) }
    var photoCameraDenied by remember { mutableStateOf(false) }
    var photoChooseSource by remember { mutableStateOf(false) }

    fun toast(text: String?) {
        if (!text.isNullOrBlank()) Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        notesPicking = false
        val slots = OrderDetailLogic.MAX_NOTE_PHOTOS - notesKept.size - notesFiles.size
        if (uris.isEmpty() || slots <= 0) return@rememberLauncherForActivityResult
        scope.launch {
            val copied = withContext(Dispatchers.IO) {
                uris.take(slots).mapNotNull { runCatching { context.copyUriToCacheFile(it) }.getOrNull() }
            }
            notesFiles = notesFiles + copied
        }
    }

    /** Compressed like note photos (~180 KB, 1920 px): into the open sheet, or queued at once from "Thêm" on the detail */
    fun takePickupPhotos(load: suspend () -> List<File>, count: Int) {
        val inSheet = sheet == DetailSheet.HAND_OVER
        if (inSheet) vm.pickupPhotoCompressing(count)
        scope.launch {
            val bytes = withContext(Dispatchers.IO) {
                load().mapNotNull { file ->
                    try {
                        runCatching { fileToNotesJpegBytes(file) }.getOrNull()
                    } finally {
                        runCatching { file.delete() }
                    }
                }
            }
            if (inSheet) vm.addPickupDraft(bytes, count) else vm.addPickupPhotosNow(bytes)
        }
    }

    val photoLibrary = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        photoPicking = false
        val taken = if (sheet == DetailSheet.HAND_OVER) {
            state.pickupDraft.size + state.pickupCompressing
        } else {
            state.detail?.pickupNotesImages?.size ?: 0
        }
        val chosen = uris.take((OrderPhotoLogic.MAX_PHOTOS - taken).coerceAtLeast(0))
        if (chosen.isEmpty()) return@rememberLauncherForActivityResult
        takePickupPhotos({ chosen.mapNotNull { runCatching { context.copyUriToCacheFile(it) }.getOrNull() } }, chosen.size)
    }

    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        photoPicking = false
        if (granted) photoCamera = true else photoCameraDenied = true
    }

    fun openPhotoCamera() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            photoCamera = true
        } else {
            photoPicking = true
            cameraPermission.launch(Manifest.permission.CAMERA)
        }
    }

    fun openPhotoLibrary() {
        photoPicking = true
        photoLibrary.launch("image/*")
    }

    fun print(detail: OrderDetail) {
        scope.launch {
            val config = ThermalPrinter.configFromPrefs(printerPrefs, context.getString(R.string.bill_bank_qr_title), context.getString(R.string.bill_bank_qr_account))
            val result = withContext(Dispatchers.IO) { ThermalPrinter.printOrder(config, detail) }
            when (result) {
                is ThermalPrinter.Result.Success -> Unit
                is ThermalPrinter.Result.Failure -> toast(PrintFeedback.message(context, result, config)) // #970
            }
        }
    }

    fun openNotes(detail: OrderDetail) {
        notesText = detail.summary.notes.orEmpty()
        notesKept = detail.notesImages
        notesFiles = emptyList()
        notesError = null
        sheet = DetailSheet.NOTES
    }

    fun closeNotes() {
        notesFiles.forEach { runCatching { it.delete() } }
        notesFiles = emptyList()
        sheet = null
    }

    val detail = state.detail
    val role = SessionStore.role
    val hasPlan = DepositPlanLogic.hasPlan(detail?.deposit)
    // Stages nobody collected block the hand-over: collect them first, then hand over (#1199)
    val handOverBlocked = DepositPlanLogic.blocksHandOver(detail?.deposit, detail?.summary?.status)
    val unpaidStages = if (handOverBlocked) {
        DepositPlanLogic.unpaidBeforePickup(detail?.deposit?.installments.orEmpty())
    } else {
        emptyList()
    }
    fun requestHandOver() {
        if (unpaidStages.isNotEmpty()) showUnpaid = true else sheet = DetailSheet.HAND_OVER
    }
    // #1740: the row's action runs once; the list comes back after its sheet
    var pendingStart by rememberSaveable { mutableStateOf(startAction?.name) }
    var startedFromRow by rememberSaveable { mutableStateOf(startAction != null) }
    fun returnToListIfStartedFromRow() {
        if (!startedFromRow) return
        startedFromRow = false
        onBack()
    }
    // An order with collected stages is cancelled in the sheet "Khách đã trả / Tiệm giữ lại / Hoàn cho khách"; #1491 so is a
    // RENT order without a plan that was not handed over, with its single deposit
    fun cancelCollected(): Double? = detail?.let {
        DepositPlanLogic.cancelSheetCollected(
            hasPlan, it.deposit?.summary?.collected ?: 0.0, it.summary.orderType, it.summary.status, it.summary.depositAmount, role,
        )
    }
    fun requestCancel() {
        if (cancelCollected() != null) cancelSheet = true else confirmCancel = true
    }
    val actions = detail?.let {
        OrderDetailLogic.actions(
            it.summary.orderType,
            it.summary.status,
            PermissionManager.canManageOrders(),
            PermissionManager.canDeleteCancelledOrders(),
            itemsReceived = it.summary.itemsReceived, // #1744: no Huỷ đơn once the items are back
        )
    }
    // #1279: "Giấy tờ & thế chân" card with "Sửa" on a picked-up rental (same orders.update gate; the API is the lock)
    val canEditCollateral = detail?.let {
        OrderDetailLogic.canEditCollateral(it.summary.orderType, it.summary.status, PermissionManager.canUpdateOrders())
    } == true
    // #470: "Sẵn sàng giao" for rentals not handed over yet (same orders.update gate as Gia hạn)
    val showReady = detail?.let {
        OrderDetailLogic.showsReadyToDeliver(it.summary.orderType, it.summary.status, PermissionManager.canUpdateOrders())
    } == true

    LaunchedEffect(detail != null, actions?.primary) {
        val start = pendingStart ?: return@LaunchedEffect
        val primary = actions?.primary ?: return@LaunchedEffect
        pendingStart = null
        when {
            primary.name != start -> startedFromRow = false
            primary == DetailPrimary.HAND_OVER -> requestHandOver()
            primary == DetailPrimary.TAKE_RETURN -> sheet = DetailSheet.RETURN
            else -> startedFromRow = false
        }
    }

    // ⋯ › Sửa đơn, and (#1762) the "Sửa đơn ›" link of the Nhận trả sheet: the order goes into the cart in edit mode
    fun openEdit() {
        if (editing) return
        editing = true
        scope.launch {
            loadOrderIntoCart(orderId)
                .onSuccess { onEditInCart() }
                .onFailure { toast(it.message) }
            editing = false
        }
    }
    // #1515: the sheet rows are known up front so ⋯ is hidden when nothing is left in the sheet
    val canViewHistory = remember { PermissionManager.canViewChangeHistory() }
    val sheetRows = if (detail != null && actions != null) {
        OrderActionSheet.rows(actions, detail.summary.orderType.equals("SALE", ignoreCase = true), canViewHistory)
    } else {
        null
    }
    val canReorder = remember { ReorderCart.canReorder(SessionStore.permissions, SessionStore.role) }
    // #1814: read the line's product first (iOS `itemTapped`): a deleted product or one we may not see answers one catalog
    // sentence and the order stays; while it loads a second tap is ignored
    var openingItem by remember { mutableStateOf(OrderItemOpenLogic.LoadGuard()) }
    fun openItem(item: OrderItem) {
        val decision = OrderItemOpenLogic.decide(item.productId)
        if (decision !is OrderItemOpenLogic.Decision.Open) {
            toast(ApiErrorMessages.resolve(context, "PRODUCT_NOT_FOUND", ""))
            return
        }
        val begun = openingItem.begin() ?: return
        openingItem = begun
        scope.launch {
            val result = withContext(Dispatchers.IO) { ApiClient.get().getProduct(decision.productId) }
            openingItem = openingItem.finish()
            result.onSuccess { onOpenProduct(decision.productId) }
                .onFailure { toast(it.message?.takeIf { text -> text.isNotBlank() } ?: ApiErrorMessages.resolve(context, "PRODUCT_NOT_FOUND", "")) }
        }
    }

    var reordering by remember { mutableStateOf(false) }
    // Đặt lại: the order is already here; load each product, build a cart like it at today's prices, open the cart
    fun reorder(order: OrderDetail) {
        if (reordering) return
        reordering = true
        scope.launch {
            val plan = ReorderCart.plan(order)
            val products = withContext(Dispatchers.IO) {
                plan.items.map { it.productId }.distinct()
                    .mapNotNull { id -> ApiClient.get().getProduct(id).getOrNull()?.let { id to it } }
                    .toMap()
            }
            val result = CartStore.startReorderCart(plan, products)
            reordering = false
            when (result.status) {
                ReorderCart.Status.EMPTY -> toast(context.getString(R.string.order_reorder_empty))
                ReorderCart.Status.LIMIT -> toast(context.getString(R.string.order_reorder_limit))
                ReorderCart.Status.OPENED -> {
                    if (result.skipped > 0) {
                        toast(context.resources.getQuantityString(R.plurals.order_reorder_skipped, result.skipped, result.skipped))
                    }
                    onEditInCart()
                }
            }
        }
    }

    Column(Modifier.fillMaxSize().background(DS.Colors.Surface).statusBarsPadding()) {
        // Top bar: back, order code, ⋯ (#519: the printer icon moved into the ⋯ sheet)
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = stringResource(R.string.back), modifier = Modifier.size(DS.Icon.Lg))
            }
            // #643: "Đơn thuê #n" / "Đơn bán #n", centred between ← and ⋯
            // #643: "Đơn thuê #n" / "Đơn bán #n", centred between ← and ⋯
            Text(
                detail?.summary?.let {
                    stringResource(
                        if (OrderDetailHeader.isRent(it.orderType)) R.string.detail_title_rent else R.string.detail_title_sale,
                        it.orderNumber,
                    )
                } ?: stringResource(R.string.order_detail),
                color = DS.Colors.Text,
                fontSize = DS.TextSize.Name,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (detail != null && actions != null && sheetRows?.isEmpty == false) {
                // #519 (board CT-thao-tac): only ⋯ in the header; it opens the action sheet
                IconButton(onClick = { menuOpen = true }) {
                    Icon(Icons.Outlined.MoreHoriz, contentDescription = stringResource(R.string.detail_more_actions), tint = DS.Colors.Text, modifier = Modifier.size(DS.Icon.Md))
                }
            } else {
                Spacer(Modifier.size(48.dp))
            }
        }

        when {
            detail == null && state.loading -> LoadingBox()
            detail == null -> Column(
                Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(state.loadError ?: stringResource(R.string.something_went_wrong), color = DS.Colors.TextMuted)
                OutlinedButton(onClick = vm::load) { Text(stringResource(R.string.retry)) }
            }
            else -> {
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                    DetailHeader(
                        detail,
                        readyRow = if (showReady) {
                            {
                                ReadyToDeliverRow(detail, saving = state.savingReady) { value, revert ->
                                    vm.setReadyToDeliver(value) { error ->
                                        if (error != null) {
                                            revert()
                                            toast(ApiErrorMessages.resolve(context, null, error))
                                        }
                                    }
                                }
                            }
                        } else {
                            null
                        },
                    )
                    QuickActionRow(
                        buttons = ReorderCart.quickButtons(canReorder),
                        notesCount = ReorderCart.notesCount(detail.summary.notes, detail.notesImages.size),
                        busy = reordering || state.busy || editing,
                        onClick = { quick ->
                            when (quick) {
                                ReorderCart.Quick.REORDER -> reorder(detail)
                                ReorderCart.Quick.SHARE ->
                                    scope.launch { runCatching { shareOrderReceipt(context, detail) }.onFailure { toast(it.message) } }
                                ReorderCart.Quick.NOTES -> openNotes(detail)
                            }
                        },
                    )
                    // #1418 the photos are often below the first screen; a failed upload is told here
                    state.pickupFailedCount?.let { failed ->
                        Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                            OrderPhotoWarning(failed, "order.detail.pickupPhotos", vm::retryPickupPhotos)
                        }
                    }
                    DetailBody(
                        detail,
                        depositCard = if (hasPlan) {
                            { plan ->
                                InstallmentCard(
                                    detail, role, plan,
                                    onEdit = { editingPlan = true },
                                    onStage = { voiding = it },
                                )
                            }
                        } else {
                            null
                        },
                        onPreview = { previewImage = it },
                        onEditNotes = { openNotes(detail) },
                        onOpenItem = { openItem(it) },
                        onEditCollateral = if (canEditCollateral) ({ sheet = DetailSheet.COLLATERAL }) else null,
                        pickupPhotos = if (detail.pickupNotesImages.isNotEmpty() || state.pickupWaiting.isNotEmpty()) {
                            {
                                OrderPickupPhotosRow(
                                    urls = detail.pickupNotesImages,
                                    waiting = state.pickupWaiting,
                                    id = "order.detail.pickupPhotos",
                                    onPreview = { previewImage = it },
                                    onAdd = if (OrderPhotoLogic.canAddLater(
                                            detail.summary.status, detail.pickupNotesImages.size,
                                            state.pickupWaiting.size, PermissionManager.canUpdateOrders(),
                                        )
                                    ) {
                                        { photoChooseSource = true }
                                    } else {
                                        null
                                    },
                                )
                            }
                        } else {
                            null
                        },
                    )
                    Spacer(Modifier.height(24.dp))
                }
                DetailBottomBar(
                    detail = detail,
                    primary = actions!!.primary,
                    handOverBlocked = handOverBlocked,
                    canCancel = actions.canCancel,
                    busy = state.busy || editing,
                    onHandOver = ::requestHandOver,
                    onCollectStage = { collecting = it },
                    onReturn = { sheet = DetailSheet.RETURN },
                    onCancel = ::requestCancel,
                    onPrint = { print(detail) },
                )
            }
        }
    }

    if (menuOpen && detail != null && actions != null) {
        val rows = sheetRows ?: OrderActionSheet.Rows(emptyList(), emptyList())
        val historyTexts = remember { changeHistoryTexts(context.resources) }
        LaunchedEffect(orderId) {
            // #670: the API answers 403 to OUTLET_STAFF; no request, no row
            if (!canViewHistory) return@LaunchedEffect
            withContext(Dispatchers.IO) { ApiClient.get().orderChanges(orderId, limit = 1) }
                .onSuccess { historyPage = it }
        }
        val printerConfig = remember { ThermalPrinter.configFromPrefs(printerPrefs) }
        val historySubtitleText = stringResource(
            R.string.history_order_subtitle,
            detail.summary.orderNumber,
            detail.summary.customerName.orEmpty(),
        ).let { text -> if (detail.summary.customerName.isNullOrBlank()) text.substringBeforeLast(" · ") else text }
        OrderActionsSheet(
            rows = rows,
            printerSubtitle = OrderActionSheet.printerSubtitle(
                printerConfig.name, printerConfig.ip, stringResource(R.string.order_sheet_printer),
            ),
            notes = detail.summary.notes,
            notePhotos = detail.notesImages.size,
            historySubtitle = historyPage?.let { ChangeHistory.countSummary(it.total, it.latestAt, java.time.Instant.now(), historyTexts) },
            onDismiss = { menuOpen = false },
            onAction = { action ->
                // Same handlers as the old ⋯ menu and the bottom bar
                when (action) {
                    OrderActionSheet.Action.PRINT -> print(detail)
                    OrderActionSheet.Action.NOTES -> openNotes(detail)
                    OrderActionSheet.Action.HISTORY -> if (canViewHistory) onOpenHistory(historySubtitleText)
                    OrderActionSheet.Action.EDIT -> openEdit()
                    OrderActionSheet.Action.SHARE -> {
                        scope.launch { runCatching { shareOrderReceipt(context, detail) }.onFailure { toast(it.message) } }
                    }
                    OrderActionSheet.Action.CANCEL -> { requestCancel() }
                    OrderActionSheet.Action.DELETE -> { confirmDelete = true }
                }
                menuOpen = false
            },
        )
    }

    if (detail != null) {
        when (sheet) {
            // Like iOS (owner 2026-10-05, #448): hand-over and return send only the order update
            // (PUT /api/orders/{id}); no payment is recorded, the API works the balance out itself
            DetailSheet.HAND_OVER -> HandOverSheet(
                detail = detail,
                busy = state.busy,
                onDismiss = {
                    if (!photoPicking) {
                        sheet = null
                        returnToListIfStartedFromRow()
                    }
                },
                onCancel = {
                    vm.clearPickupDraft()
                    sheet = null
                    returnToListIfStartedFromRow()
                },
                photoBlock = {
                    OrderPhotoBlock(
                        photos = state.pickupDraft,
                        compressing = state.pickupCompressing,
                        onAdd = { photoChooseSource = true },
                        onRemove = vm::removePickupDraft,
                        onPreview = { previewImage = it },
                    )
                },
                onConfirm = { papers, securityDeposit ->
                    // Papers and deposit are optional (#427)
                    val fields = OrderDetailLogic.handOverFields(
                        papers, securityDeposit, detail.collateralDetails, detail.securityDeposit,
                    )
                    vm.handOver(fields) { ok ->
                        sheet = null
                        if (ok) returnToListIfStartedFromRow() else startedFromRow = false
                    }
                },
            )
            DetailSheet.COLLATERAL -> CollateralEditSheet(
                detail = detail,
                busy = state.busy,
                onDismiss = { sheet = null },
                onSave = { papers, securityDeposit ->
                    val fields = OrderDetailLogic.collateralEditFields(
                        papers, securityDeposit, detail.collateralDetails, detail.securityDeposit,
                    )
                    vm.saveCollateral(fields) { ok -> if (ok) sheet = null }
                },
            )
            DetailSheet.RETURN -> ReturnSheet(
                detail = detail,
                busy = state.busy,
                // #1419 read only, the same row as on the order detail
                comparePhotos = if (OrderPhotoLogic.returnSheetShowsPhotos(detail.pickupNotesImages.size, state.pickupWaiting.size)) {
                    {
                        OrderPickupPhotosRow(
                            urls = detail.pickupNotesImages,
                            waiting = state.pickupWaiting,
                            id = "order.return.pickupPhotos",
                            onPreview = { previewImage = it },
                        )
                    }
                } else {
                    null
                },
                // #1762: "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" for whoever may edit this order; back on the detail the sheet shows the new amount
                onEdit = if (RentedOrderEdit.showsReturnEditLink(actions?.canEdit == true, detail.summary.orderType, detail.summary.status)) {
                    {
                        sheet = null
                        startedFromRow = false
                        openEdit()
                    }
                } else {
                    null
                },
                onDismiss = {
                    sheet = null
                    returnToListIfStartedFromRow()
                },
                onConfirm = { late, damage, note, onError ->
                    vm.takeReturn(
                        lateFee = late,
                        damageFee = damage,
                        note = note,
                        onError = { onError(ApiErrorMessages.resolve(context, null, it.message.orEmpty())) },
                    ) { ok ->
                        sheet = null
                        if (ok) returnToListIfStartedFromRow() else startedFromRow = false
                    }
                },
                // #1744 "Nhận đồ, trả sau": the order stays PICKUPED; a refusal (RETURN_NOTE_REQUIRED) shows its text
                onReceive = { complete, note, surcharge ->
                    vm.receiveItems(complete, note, surcharge) { ok ->
                        sheet = null
                        if (ok) returnToListIfStartedFromRow() else startedFromRow = false
                    }
                },
            )
            // #477: full-screen editor of board GC-ghi-chu; same state, picker and save as the sheet it replaces
            DetailSheet.NOTES -> NoteEditorV2(
                orderNumber = detail.summary.orderNumber,
                text = notesText,
                onTextChange = { notesText = it },
                kept = notesKept,
                files = notesFiles,
                busy = state.busy,
                error = notesError,
                onRemoveKept = { notesKept = notesKept - it },
                onRemoveFile = { file -> runCatching { file.delete() }; notesFiles = notesFiles - file },
                onAdd = {
                    notesPicking = true
                    picker.launch("image/*")
                },
                onPreview = { previewImage = it },
                onDismiss = { if (!notesPicking) closeNotes() },
                onSave = {
                    notesError = null
                    scope.launch {
                        val bytes = runCatching {
                            withContext(Dispatchers.IO) { notesFiles.map { fileToNotesJpegBytes(it) } }
                        }.getOrElse { notesError = it.message; return@launch }
                        vm.saveNotes(notesText.trim(), notesKept, bytes) { error ->
                            if (error == null) closeNotes() else notesError = error
                        }
                    }
                },
            )
            null -> Unit
        }
    }

    // --- #1199 Thu cọc theo giai đoạn
    if (detail != null) {
        val stages = detail.deposit?.installments.orEmpty()
        collecting?.let { stage ->
            CollectInstallmentSheet(
                detail = detail, stage = stage, number = DepositPlanLogic.stageNumber(stages, stage.key) ?: 1,
                onDismiss = { collecting = null; collectThenHandOver = false; startedFromRow = false },
                onCollected = {
                    collecting = null
                    val handOverNext = collectThenHandOver
                    collectThenHandOver = false
                    vm.depositChanged { fresh ->
                        // more stages left: ask again; none left: the hand-over goes on
                        if (handOverNext && fresh != null) {
                            val left = DepositPlanLogic.unpaidBeforePickup(fresh.deposit?.installments.orEmpty())
                            if (left.isNotEmpty()) showUnpaid = true else sheet = DetailSheet.HAND_OVER
                        }
                    }
                },
            )
        }
        if (showUnpaid && unpaidStages.isNotEmpty()) {
            UnpaidStagesSheet(
                // #1740: stages to collect first: the detail stays open (no going back to the list)
                unpaid = unpaidStages, all = stages, onDismiss = { showUnpaid = false; startedFromRow = false },
                onCollect = { stage -> showUnpaid = false; collectThenHandOver = true; collecting = stage },
            )
        }
        voiding?.let { stage ->
            val number = DepositPlanLogic.stageNumber(stages, stage.key) ?: 1
            AppAlertConfirm(
                title = stringResource(R.string.deposit_void_title, number),
                message = stringResource(R.string.deposit_void_message, formatMoneyVnd(stage.paidAmount)),
                confirmLabel = stringResource(R.string.deposit_void_confirm),
                destructive = true,
                onConfirm = {
                    voiding = null
                    scope.launch {
                        withContext(Dispatchers.IO) { DepositPlanApi.void(orderId, stage.key) }
                            .onSuccess { vm.depositChanged() }
                            .onFailure { voidError = ApiErrorMessages.resolve(context, AppError.from(it).code, it.message.orEmpty()) }
                    }
                },
                onDismiss = { voiding = null },
            )
        }
        if (cancelSheet) {
            CancelDepositOrderSheet(
                orderNumber = OrdersBoardLogic.shortNumber(detail.summary.orderNumber),
                collected = cancelCollected() ?: 0.0,
                policy = detail.deposit?.policy ?: DepositModeStore.latest.value?.cancellationPolicy,
                canKeep = DepositPlanLogic.canKeepOnCancel(role),
                onDismiss = { cancelSheet = false },
                onConfirm = { kept, note -> cancelSheet = false; vm.cancel(kept, note) },
            )
        }
        if (editingPlan) {
            EditDepositPlanScreen(
                detail = detail, canEdit = DepositPlanLogic.canEditPlan(role),
                onDismiss = { editingPlan = false },
                onSaved = { editingPlan = false; vm.depositChanged() },
            )
        }
    }
    voidError?.let { AppAlertError(message = it, onDismiss = { voidError = null }) }
    if (confirmCancel) {
        AppAlertConfirm(
            title = stringResource(R.string.cancel_order),
            message = stringResource(R.string.cancel_order_confirmation),
            confirmLabel = stringResource(R.string.confirm),
            destructive = true,
            onConfirm = {
                confirmCancel = false
                vm.changeStatus("CANCELLED")
            },
            onDismiss = { confirmCancel = false },
        )
    }
    if (confirmDelete) {
        AppAlertConfirm(
            title = stringResource(R.string.delete_order),
            message = stringResource(R.string.delete_order_confirmation),
            confirmLabel = stringResource(R.string.delete),
            destructive = true,
            onConfirm = {
                confirmDelete = false
                scope.launch {
                    withContext(Dispatchers.IO) { ApiParity.deleteOrder(orderId) }
                        .onSuccess {
                            vm.deleted()
                            onBack()
                        }
                        .onFailure { toast(it.message) }
                }
            },
            onDismiss = { confirmDelete = false },
        )
    }
    state.statusError?.let { failure ->
        AppAlertError(
            message = ApiErrorMessages.resolve(context, failure.code, failure.message),
            onDismiss = {
                vm.dismissStatusError()
                // #1199: the hand-over was refused (INSTALLMENT_UNPAID_AT_PICKUP): after the reload, show the stages to collect
                if (failure.code == "INSTALLMENT_UNPAID_AT_PICKUP" && hasPlan) {
                    vm.reloadThen { fresh ->
                        if (fresh != null && DepositPlanLogic.unpaidBeforePickup(fresh.deposit?.installments.orEmpty()).isNotEmpty()) showUnpaid = true
                    }
                }
            },
        )
    }
    if (photoCamera) {
        OrderPhotoCamera(
            onDismiss = { photoCamera = false },
            onCaptured = { file ->
                photoCamera = false
                takePickupPhotos({ listOf(file) }, 1)
            },
            onError = { message ->
                photoCamera = false
                toast(message)
            },
        )
    }
    if (photoCameraDenied) {
        AlertDialog(
            onDismissRequest = { photoCameraDenied = false },
            text = { Text(stringResource(R.string.order_photos_camera_unavailable)) },
            confirmButton = {
                TextButton(onClick = {
                    photoCameraDenied = false
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                    )
                }) { Text(stringResource(R.string.order_photos_open_settings)) }
            },
            dismissButton = {
                TextButton(onClick = { photoCameraDenied = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
    if (photoChooseSource) {
        AlertDialog(
            onDismissRequest = { photoChooseSource = false },
            confirmButton = {
                TextButton(onClick = {
                    photoChooseSource = false
                    openPhotoCamera()
                }) { Text(stringResource(R.string.order_photos_take)) }
            },
            dismissButton = {
                TextButton(onClick = {
                    photoChooseSource = false
                    openPhotoLibrary()
                }) { Text(stringResource(R.string.order_photos_library)) }
            },
        )
    }
    previewImage?.let { FullScreenImagePreview(model = it, onDismiss = { previewImage = null }) }
}

@Composable
private fun DetailHeader(detail: OrderDetail, readyRow: (@Composable () -> Unit)?) {
    val summary = detail.summary
    val isRent = OrderDetailHeader.isRent(summary.orderType)
    val status = summary.status.uppercase()
    val weekdays = stringResource(R.string.order_row_weekdays).split(',').map { it.trim() }
    val lateDays = OrdersHomeLogic.lateDays(
        summary.orderType,
        summary.status,
        OrdersHomeLogic.parseInstant(summary.pickupPlanAt),
        OrdersHomeLogic.parseInstant(summary.returnPlanAt),
        itemsReceivedAt = summary.itemsReceivedAt, // #1744: a received order is never late
    )
        // #643: one light box: status pill + note (rent) or sale day, then the three steps of a rent
        Column(
            Modifier
                .fillMaxWidth()
                // #1279 (owner chose A): edge to edge and square, like iOS; the grey band follows below
                .background(Color(0xFFF8FAFC))
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // #891: the same badge as the order list rows
                val badge = OrderStatusTag.badge(summary.status)
                Tag(stringResource(badge.labelRes), badge.colors, badge.style)
                Spacer(Modifier.weight(1f))
                val note = if (isRent) OrderDetailHeader.note(summary) else null
                val text = if (isRent) note?.let { headerNoteText(it) }.orEmpty() else OrderDetailHeader.saleDay(summary, weekdays)
                if (text.isNotEmpty()) {
                    Text(
                        text,
                        fontSize = DS.TextSize.Secondary,
                        fontWeight = FontWeight.SemiBold,
                        color = if (note?.due is OrderDetailHeader.Due.PastPickup) DS.Status.Late.text else DS.Colors.TextMuted,
                        textAlign = TextAlign.End,
                    )
                }
            }
            val steps = OrderDetailHeader.steps(summary, weekdays)
            if (steps.isNotEmpty()) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    steps.forEach { step ->
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .height(4.dp)
                                    // #1744: "Đã nhận đồ" (money not settled) in orange
                                    .background(
                                        if (step.itemsReceived) ReceivedInk else if (step.done) DS.Colors.Primary else Color(0xFFCBD5E1),
                                        RoundedCornerShape(4.dp),
                                    ),
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(
                                stringResource(
                                    when (step.title) {
                                        OrderDetailHeader.StepTitle.BOOKED -> R.string.detail_step_booked
                                        OrderDetailHeader.StepTitle.HAND_OVER -> R.string.detail_step_hand_over
                                        OrderDetailHeader.StepTitle.HANDED_OVER -> R.string.detail_step_handed_over
                                        OrderDetailHeader.StepTitle.RETURN -> R.string.detail_step_return
                                        OrderDetailHeader.StepTitle.RETURNED -> R.string.detail_step_returned
                                        OrderDetailHeader.StepTitle.ITEMS_RECEIVED -> R.string.detail_step_items_received
                                    },
                                ),
                                fontSize = DS.TextSize.Secondary,
                                color = DS.Colors.TextMuted,
                                maxLines = 1,
                            )
                            // #891: "25/09/26 22:48" shrinks to fit one line (iOS adjustsFontSizeToFitWidth, 0.8)
                            FitOneLineText(
                                step.day,
                                fontSize = DS.TextSize.Body,
                                fontWeight = FontWeight.Bold,
                                color = if (step.itemsReceived) ReceivedInk else if (step.accent) DS.Colors.Primary else DS.Colors.Text,
                            )
                        }
                    }
                }
            }
            // #1618: which branch the order belongs to (owner with 2+ branches), as the web's store line; 8dp above "Người tạo"
            val branch = OrderDetailHeader.branchName(detail.outletName, PermissionManager.role, CurrentOutlet.outlets.size)
            val creator = OrderDetailHeader.creatorName(summary)
            if (branch != null || creator != null) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    branch?.let { name ->
                        val label = stringResource(R.string.booking_outlet) + ": " + name
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = label },
                        ) {
                            Icon(Icons.Filled.Storefront, contentDescription = null, tint = DS.Colors.TextMuted, modifier = Modifier.size(18.dp))
                            Text(name, fontSize = DS.TextSize.Secondary, color = DS.Colors.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    // #891 (owner): who created the order, next to the created step; no line without a name
                    creator?.let {
                        Text(
                            stringResource(R.string.detail_created_by, it),
                            fontSize = DS.TextSize.Secondary,
                            color = DS.Colors.TextMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    // #1285: under the status block: the late banner (off) and "Sẵn sàng giao"; #1744 "Đã nhận đồ · chờ trả tiền"
    val showsBanner = OrderDetailHeader.showsLateBanner && lateDays > 0
    if (showsBanner || (isRent && readyRow != null) || summary.itemsReceived) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (summary.itemsReceived) ItemsReceivedRow(detail)
        if (showsBanner) {
            val returning = status == "PICKUPED"
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(Color(0xFFFEF2F2), RoundedCornerShape(12.dp))
                    .border(1.dp, Color(0xFFFECACA), RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = DS.Status.Late.text, modifier = Modifier.size(DS.Icon.Md))
                Column {
                    Text(
                        pluralStringResource(if (returning) R.plurals.detail_late_return else R.plurals.detail_late_hand_over, lateDays, lateDays),
                        fontWeight = FontWeight.Bold,
                        fontSize = DS.TextSize.Body,
                        color = Color(0xFF991B1B),
                    )
                    Text(
                        stringResource(
                            R.string.detail_due_on,
                            shortDay(if (returning) summary.returnPlanAt else summary.pickupPlanAt),
                        ),
                        fontSize = DS.TextSize.Secondary,
                        color = Color(0xFF991B1B),
                    )
                }
            }
        }
            if (isRent) readyRow?.invoke()
        }
    }
}

/** Mockup 1b: section "KHÁCH HÀNG": the bold name, the phone under it (tap dials) and a call icon at the right (iOS `customerSection`) */
@Composable
private fun CustomerSection(detail: OrderDetail) {
    val context = LocalContext.current
    val summary = detail.summary
    val dial = OrderDetailHeader.dialNumber(summary.customerPhone)
    val callLabel = stringResource(R.string.detail_call_customer)
    val phone = summary.customerPhone?.trim()?.takeIf { it.isNotEmpty() }
    fun call() = context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$dial")))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                OrderDetailHeader.customerName(summary.customerName) ?: stringResource(R.string.detail_walk_in),
                fontSize = DS.TextSize.Name,
                fontWeight = FontWeight.Bold,
                color = DS.Colors.Text,
            )
            if (phone != null) {
                Text(
                    phone,
                    fontSize = DS.TextSize.Secondary,
                    color = DS.Colors.TextMuted,
                    modifier = if (dial != null) Modifier.clickable(onClickLabel = callLabel) { call() } else Modifier,
                )
            }
        }
        if (phone != null && dial != null) {
            IconButton(onClick = { call() }) {
                Icon(Icons.Outlined.Phone, contentDescription = callLabel, tint = DS.Colors.Primary, modifier = Modifier.size(DS.Icon.Md))
            }
        }
    }
}

/** "7 ngày · trả sau 2 ngày" (#643) */
@Composable
private fun headerNoteText(note: OrderDetailHeader.Note): String {
    val days = note.rentalDays?.let { pluralStringResource(R.plurals.detail_note_days, it, it) }
    val due = when (val d = OrderDetailHeader.shownDue(note.due)) {
        is OrderDetailHeader.Due.ReturnIn -> pluralStringResource(R.plurals.detail_note_return_in, d.days, d.days)
        OrderDetailHeader.Due.ReturnToday -> stringResource(R.string.detail_note_return_today)
        is OrderDetailHeader.Due.HandOverIn -> pluralStringResource(R.plurals.detail_note_hand_over_in, d.days, d.days)
        OrderDetailHeader.Due.HandOverToday -> stringResource(R.string.detail_note_hand_over_today)
        is OrderDetailHeader.Due.PastPickup -> pluralStringResource(R.plurals.detail_note_past_pickup, d.days, d.days)
        OrderDetailHeader.Due.Returned -> stringResource(R.string.detail_note_returned)
        null -> null
    }
    return listOfNotNull(days, due).joinToString(" · ")
}

// Same names and values as iOS (OrderDetailViewController.swift). This screen uses fixed light colours like iOS (locked to
// Light), so there is no dark variant. #1430: the owner took the warm note colours back; the band stays.
internal val SectionDividerColor = Color(0xFFEEF0F4)
internal val ItemNoteFill = Color(0xFFFFF7E6)
internal val ItemNoteInk = Color(0xFF7A4A00)
internal val NotesFill = Color(0xFFFFFBEB)
internal val NotesInk = Color(0xFF78350F)

/** #1744 orange of "Đã nhận đồ · chờ trả tiền" (iOS `receivedInk`), its title, fill and border */
internal val ReceivedInk = Color(0xFFC2410C)
internal val ReceivedTitle = Color(0xFF9A3412)
internal val ReceivedFill = Color(0xFFFFF7ED)
internal val ReceivedBorder = Color(0xFFFED7AA)

/** #1744 "Đã nhận đồ · chờ trả tiền", who and when, "Đủ đồ · note" (orange "Thiếu đồ · …"), under the status box */
@Composable
private fun ItemsReceivedRow(detail: OrderDetail) {
    val summary = detail.summary
    val missing = summary.itemsComplete == false
    val by = ItemsReceivedLogic.byLine(
        summary.itemsReceivedByName, OrdersHomeLogic.parseInstant(summary.itemsReceivedAt),
    )
    Column(
        Modifier
            .fillMaxWidth()
            .background(ReceivedFill, RoundedCornerShape(12.dp))
            .border(1.dp, ReceivedBorder, RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .testTag("order.detail.itemsReceived"),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(stringResource(R.string.order_receive_waiting), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = ReceivedTitle, maxLines = 2)
        by?.let { Text(it, fontSize = DS.TextSize.Secondary, color = ReceivedTitle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        Text(
            ItemsReceivedLogic.state(
                summary.itemsComplete, detail.returnNotes,
                stringResource(R.string.order_received_complete), stringResource(R.string.order_received_missing),
            ),
            fontSize = DS.TextSize.Body,
            fontWeight = if (missing) FontWeight.SemiBold else FontWeight.Normal,
            color = if (missing) ReceivedInk else DS.Colors.Text,
            modifier = Modifier.padding(top = 3.dp).testTag("order.detail.itemsReceived.state"),
        )
    }
}

/** The 8dp band between two sections (mockup: #EEF0F4, owner level 2; iOS `sectionBand`) */
@Composable
private fun SectionBand() {
    Box(Modifier.fillMaxWidth().height(8.dp).background(SectionDividerColor))
}

/** A section: small caps title, then its rows in the 16dp gutters (iOS `titledSection`) */
@Composable
private fun DetailSection(title: String?, tag: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 8.dp).let { if (tag != null) it.testTag(tag) else it }) {
        if (title != null) SectionTitle(title)
        content()
    }
}

@Composable
private fun DetailBody(
    detail: OrderDetail,
    depositCard: (@Composable (OrderMoneyPlan) -> Unit)?,
    onPreview: (Any) -> Unit,
    onEditNotes: () -> Unit,
    onOpenItem: (OrderItem) -> Unit = {},
    onEditCollateral: (() -> Unit)? = null,
    /** #1418 the hand-over photos; null while the order has none */
    pickupPhotos: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val summary = detail.summary
    val isRent = summary.orderType.equals("RENT", ignoreCase = true)
    val status = summary.status.uppercase()
    val pickedUp = status == "PICKUPED" || status == "PICKED_UP"
    // #1285 (mockup 1b): customer, items, payment, deposit stages, papers & collateral, notes; an 8dp band between sections
    Column(Modifier.fillMaxWidth()) {
        SectionBand()
        DetailSection(stringResource(R.string.customer).uppercase(), "order.detail.customerSection") { CustomerSection(detail) }
        SectionBand()
        DetailSection(stringResource(R.string.detail_items_count, detail.items.size), "order.detail.itemsSection") {
            // #1435: a rental has "Tạm tính" at the top of THANH TOÁN, so its last row has no line under it
            detail.items.forEachIndexed { index, item -> ItemRow(item, summary.orderType, divider = !isRent || index < detail.items.lastIndex, onOpen = { onOpenItem(item) }) }
            if (!isRent) MoneyRow(stringResource(R.string.subtotal), formatMoneyVnd(OrderDetailLogic.saleSubtotal(detail.items)))
        }
        SectionBand()

        // #1435 (approved mockup, tab "odmoney"): one block. The last "Khi nhận trả" line moves under the papers & collateral
        // section when that shows (iOS `returnLine`); the shop kept / gave back lines read under the stages
        val block = if (isRent) {
            OrderDetailLogic.moneyBlock(
                summary.status, OrderDetailLogic.saleSubtotal(detail.items), detail.discountAmount, summary.totalAmount, summary.depositAmount,
                detail.securityDeposit, detail.lateFee, detail.damageFee, detail.balancePayments(), detail.deposit,
                onEditCollateral != null, summary.cancelKeptAmount, com.anyrent.pos.domain.money.ShopMoney.current,
                detail.pickupTotalAmount,
            )
        } else {
            null
        }
        // #1744: once the items are back the money is settled at "Trả tiền" ("Khi trả tiền: …")
        val settle = summary.itemsReceived
        DetailSection(stringResource(R.string.detail_payment_title), "order.detail.paymentSection") {
            if (block != null) {
                block.lines.forEach { line ->
                    if (line == OrderMoneyLine.Stages) {
                        val plan = block.plan
                        if (plan != null && depositCard != null) {
                            Column(Modifier.fillMaxWidth().testTag("deposit.section")) { depositCard(plan) }
                        }
                    } else {
                        MoneyBlockLine(line, pickedUp, settle = settle)
                    }
                }
            } else {
                if (detail.discountAmount > 0) {
                    MoneyRow(stringResource(R.string.discount), formatMoneyVnd(-detail.discountAmount))
                }
                when (status) {
                    "COMPLETED" -> MoneyRow(stringResource(R.string.detail_paid), formatMoneyVnd(summary.totalAmount), total = true)
                    "RESERVED" -> {
                        val due = OrderDetailLogic.balance(
                            summary.orderType, summary.status, summary.totalAmount, 0.0, 0.0, 0.0, 0.0, detail.balancePayments(),
                        ).amountDue
                        MoneyRow(stringResource(R.string.detail_to_collect), formatMoneyVnd(due), total = true)
                    }
                }
            }
        }
        // #1418: the hand-over photos sit under the papers and collateral. An order without that section gets the photos
        // alone, under their own small heading; an order without photos looks as before.
        val papers = detail.collateralDetails?.takeIf { it.isNotBlank() }
        if (isRent && onEditCollateral != null) {
            SectionBand()
            DetailSection(null) {
                CollateralSection(detail, onEditCollateral)
                block?.returnLine?.let { MoneyBlockLine(it, pickedUp, afterDivider = true, settle = settle) }
                pickupPhotos?.invoke(this)
            }
        } else if (isRent && papers != null) {
            SectionBand()
            DetailSection(null) {
                InfoRow(stringResource(R.string.collateral), papers)
                pickupPhotos?.invoke(this)
            }
        } else if (pickupPhotos != null) {
            SectionBand()
            DetailSection(null) { pickupPhotos() }
        }

        val note = summary.notes?.takeIf { it.isNotBlank() }
        if (note != null || detail.notesImages.isNotEmpty()) {
            SectionBand()
            DetailSection(stringResource(R.string.notes).uppercase(), "order.detail.notesSection") {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(NotesFill, RoundedCornerShape(10.dp))
                        .clickable(onClick = onEditNotes)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    note?.let { Text(it, fontSize = DS.TextSize.Body, color = NotesInk) }
                    if (detail.notesImages.isNotEmpty()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            detail.notesImages.forEach { url -> Thumb(url, 48.dp) { onPreview(url) } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailBottomBar(
    detail: OrderDetail,
    primary: DetailPrimary,
    handOverBlocked: Boolean,
    canCancel: Boolean,
    busy: Boolean,
    onHandOver: () -> Unit,
    onCollectStage: (OrderInstallment) -> Unit,
    onReturn: () -> Unit,
    onCancel: () -> Unit,
    onPrint: () -> Unit,
) {
    val isSale = detail.summary.orderType.equals("SALE", ignoreCase = true)
    HorizontalDivider(color = DS.Colors.Border)
    Row(
        Modifier
            .fillMaxWidth()
            .background(DS.Colors.Surface)
            .navigationBarsPadding()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        when {
            // #930: "In" (no icon) next to Giao đồ / Nhận trả; Sửa đơn and Gia hạn are in the ⋯ sheet
            primary == DetailPrimary.HAND_OVER -> {
                SecondaryBarButton(stringResource(R.string.print), Modifier.weight(1f), true, false, Icons.Outlined.Print, onPrint)
                // #1380: the API refuses the hand-over until the stage is collected. #1400: collect it from here
                val stages = detail.deposit?.installments.orEmpty()
                val stage = DepositPlanLogic.stageToCollectBeforeHandOver(detail.deposit, detail.summary.status)
                val number = stage?.let { DepositPlanLogic.stageNumber(stages, it.key) }
                if (stage != null && number != null) {
                    PrimaryBarButton(
                        stringResource(R.string.deposit_card_collect_stage, number),
                        Modifier.weight(2f).testTag("order.detail.collectStage"),
                        !busy,
                    ) { onCollectStage(stage) }
                } else if (handOverBlocked) {
                    Text(
                        stringResource(R.string.detail_stage_unpaid),
                        Modifier.weight(2f).height(52.dp).wrapContentHeight(Alignment.CenterVertically).testTag("order.detail.stageUnpaid"),
                        fontSize = DS.TextSize.Body,
                        fontWeight = FontWeight.SemiBold,
                        color = DS.Colors.TextMuted,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                } else {
                    val due = OrderDetailLogic.handOver(
                        detail.summary.totalAmount, detail.summary.depositAmount, detail.securityDeposit, detail.balancePayments(),
                    ).collectNow
                    PrimaryBarButton(
                        if (due > 0) stringResource(R.string.detail_hand_over_collect, formatMoneyVnd(due))
                        else stringResource(R.string.detail_hand_over),
                        Modifier.weight(2f),
                        !busy,
                        onHandOver,
                    )
                }
            }
            primary == DetailPrimary.TAKE_RETURN -> {
                SecondaryBarButton(stringResource(R.string.print), Modifier.weight(1f), true, false, Icons.Outlined.Print, onPrint)
                // #1744: the items are back: the money is settled (the same sheet, without the tick). Owner 09/12: "Hoàn tiền N"
                // when the shop gives back, "Thu tiền N" when the customer pays more, "Hoàn tiền" when nothing moves
                if (detail.summary.itemsReceived) {
                    val money = OrderDetailLogic.returnMoney(
                        detail.lateFee, detail.damageFee, detail.securityDeposit, detail.balancePayments(),
                        detail.summary.depositAmount, detail.summary.totalAmount, detail.pickupTotalAmount,
                    )
                    val settle = ItemsReceivedLogic.settleButton(money.refund, money.collect)
                    val title = when {
                        settle.amount == null -> stringResource(R.string.order_settle)
                        settle.kind == SettleKind.COLLECT -> stringResource(R.string.order_settle_collect_amount, formatMoneyVnd(settle.amount))
                        else -> stringResource(R.string.order_settle_refund_amount, formatMoneyVnd(settle.amount))
                    }
                    PrimaryBarButton(title, Modifier.weight(2f).testTag("order.detail.settle"), !busy, Icons.Outlined.Payments, onReturn)
                } else {
                    PrimaryBarButton(stringResource(R.string.detail_take_return), Modifier.weight(2f), !busy, Icons.Outlined.MoveToInbox, onReturn)
                }
            }
            isSale && canCancel -> {
                SecondaryBarButton(stringResource(R.string.cancel_order), Modifier.weight(1f), !busy, destructive = true, onClick = onCancel)
                PrimaryBarButton(stringResource(R.string.detail_print_receipt), Modifier.weight(2f), true, Icons.Outlined.Print, onPrint)
            }
            else -> PrimaryBarButton(stringResource(R.string.detail_print_receipt), Modifier.weight(1f), true, Icons.Outlined.Print, onPrint)
        }
    }
}

@Composable
internal fun PrimaryBarButton(text: String, modifier: Modifier, enabled: Boolean, onClick: () -> Unit) =
    PrimaryBarButton(text, modifier, enabled, null, onClick)

/** #1515: the same button with an icon left of the label */
@Composable
internal fun PrimaryBarButton(text: String, modifier: Modifier, enabled: Boolean, icon: ImageVector?, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(52.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.buttonColors(containerColor = DS.Colors.Primary),
        contentPadding = PaddingValues(horizontal = 12.dp),
    ) {
        // #1515: an icon left of the label when given (Nhận trả, In hoá đơn); decorative, the text says it
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        // #1243: "Giao đồ · thu 12.345.678" wraps to a second line on a small phone; the amount is never cut
        Text(text, fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, maxLines = 2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

@Composable
internal fun SecondaryBarButton(
    text: String,
    modifier: Modifier,
    enabled: Boolean,
    destructive: Boolean = false,
    onClick: () -> Unit,
) = SecondaryBarButton(text, modifier, enabled, destructive, null, onClick)

/** #1515: the same button with an icon left of the label */
@Composable
internal fun SecondaryBarButton(
    text: String,
    modifier: Modifier,
    enabled: Boolean,
    destructive: Boolean,
    icon: ImageVector?,
    onClick: () -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(52.dp),
        shape = RoundedCornerShape(14.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
        colors = ButtonDefaults.outlinedButtonColors(
            contentColor = if (destructive) DS.Status.Late.text else DS.Colors.Text,
        ),
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** #1515 layout D: Đặt lại (blue, only with orders.create), Chia sẻ, Ghi chú · N under the status block, 44 dp tall; borderless (#1744) */
@Composable
private fun QuickActionRow(buttons: List<ReorderCart.Quick>, notesCount: Int, busy: Boolean, onClick: (ReorderCart.Quick) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        buttons.forEach { quick ->
            val (icon, label) = when (quick) {
                ReorderCart.Quick.REORDER -> Icons.Outlined.ContentCopy to stringResource(R.string.order_reorder)
                ReorderCart.Quick.SHARE -> Icons.Outlined.Share to stringResource(R.string.order_quick_share)
                ReorderCart.Quick.NOTES -> Icons.Outlined.StickyNote2 to
                    if (notesCount > 0) stringResource(R.string.order_quick_notes_count, notesCount) else stringResource(R.string.order_quick_notes)
            }
            val tint = if (quick == ReorderCart.Quick.REORDER) DS.Colors.Primary else DS.Colors.Text
            val iconTint = if (quick == ReorderCart.Quick.REORDER) DS.Colors.Primary else DS.Colors.TextMuted
            Row(
                Modifier
                    .weight(1f)
                    .height(44.dp)
                    // #1744 (owner, 09/12): no border on Đặt lại, Chia sẻ, Ghi chú
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(enabled = !busy, role = androidx.compose.ui.semantics.Role.Button) { onClick(quick) }
                    .testTag("order.detail.quick.${quick.name.lowercase()}"),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(icon, contentDescription = null, tint = iconTint, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    label, color = tint, fontSize = DS.TextSize.Secondary,
                    fontWeight = if (quick == ReorderCart.Quick.REORDER) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text,
        fontSize = DS.TextSize.Secondary,
        fontWeight = FontWeight.Bold,
        color = DS.Colors.TextMuted,
        modifier = Modifier.heightIn(min = 38.dp).wrapContentHeight(Alignment.CenterVertically),
    )
}

/** #1279 section "GIẤY TỜ & THẾ CHÂN" with "Sửa" (mockup G22-G24, owner chose A): flat like the items section, two rows like "Đã lấy", no card */
@Composable
private fun CollateralSection(detail: OrderDetail, onEdit: () -> Unit) {
    val none = stringResource(R.string.detail_collateral_none)
    Column(Modifier.fillMaxWidth().testTag("order.detail.collateralSection")) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 10.dp)) {
            Text(
                stringResource(R.string.detail_collateral_card).uppercase(),
                fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = DS.Colors.TextMuted,
                modifier = Modifier.weight(1f),
            )
            Text(
                stringResource(R.string.detail_collateral_edit),
                fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = DS.Colors.Primary,
                modifier = Modifier.heightIn(min = 48.dp).clickable(onClick = onEdit).testTag("order.detail.collateralEdit").wrapContentHeight(Alignment.CenterVertically),
            )
        }
        InfoRow(stringResource(R.string.detail_collateral_papers_row), detail.collateralDetails?.trim()?.takeIf { it.isNotEmpty() } ?: none)
        InfoRow(stringResource(R.string.detail_collateral_money_row), if (detail.securityDeposit > 0) formatMoneyVnd(detail.securityDeposit) else none)
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted)
        // #1435: iOS `keyValue`, not 17 semibold
        Text(
            value,
            fontSize = DS.TextSize.Body,
            color = DS.Colors.Text,
            modifier = Modifier.weight(1f),
            textAlign = androidx.compose.ui.text.style.TextAlign.End,
        )
    }
    HorizontalDivider(color = DS.Colors.Divider)
}

/**
 * "Sẵn sàng giao" (#470, board CT-gon): title, subtitle and a switch that saves at once.
 * [onChange] gets the new value and a revert for a failed save; a reload resets the switch to the order.
 */
@Composable
private fun ReadyToDeliverRow(detail: OrderDetail, saving: Boolean, onChange: (Boolean, () -> Unit) -> Unit) {
    var checked by remember(detail) { mutableStateOf(detail.summary.isReadyToDeliver) }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                stringResource(R.string.ready_to_deliver),
                fontSize = DS.TextSize.Body,
                fontWeight = FontWeight.SemiBold,
                color = DS.Colors.Text,
            )
            Text(
                stringResource(R.string.detail_ready_to_deliver_subtitle),
                fontSize = DS.TextSize.Secondary,
                color = DS.Colors.TextMuted,
            )
        }
        if (saving) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Switch(
            checked = checked,
            enabled = !saving,
            onCheckedChange = { value ->
                val before = checked
                checked = value
                onChange(value) { checked = before }
            },
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = Color(0xFF34C759),
                checkedBorderColor = Color(0xFF34C759),
            ),
        )
    }
    HorizontalDivider(color = DS.Colors.Divider)
}

@Composable
internal fun MoneyRow(label: String, value: String, total: Boolean = false, valueColor: Color = DS.Colors.Text) {
    if (total) HorizontalDivider(color = Color(0xFFE2E8F0))
    Row(
        Modifier.fillMaxWidth().heightIn(min = if (total) 48.dp else 36.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            fontSize = if (total) DS.TextSize.Name else DS.TextSize.Body,
            fontWeight = if (total) FontWeight.SemiBold else FontWeight.Normal,
            color = if (total) DS.Colors.Text else DS.Colors.TextMuted,
            modifier = Modifier.weight(1f),
        )
        Text(
            value,
            fontSize = if (total) DS.TextSize.Amount else DS.TextSize.Body,
            fontWeight = if (total) FontWeight.Bold else FontWeight.Normal,
            color = valueColor,
        )
    }
}

/**
 * #1435 the text of the money block: Inter with its own line height, so the block is as tall as on iOS. [tabular] for amounts:
 * every digit as wide as another.
 */
@Composable
internal fun moneyTextStyle(tabular: Boolean = false) = LocalTextStyle.current.copy(
    lineHeight = androidx.compose.ui.unit.TextUnit.Unspecified,
    fontFeatureSettings = if (tabular) "tnum" else null,
)

/**
 * #1435 a line of the money block of a rental. On a rented order the fees are red with a "+", Android's own.
 * [settle] (#1744): the items are back, so "Khi nhận trả" reads "Khi trả tiền".
 */
@Composable
private fun MoneyBlockLine(line: OrderMoneyLine, pickedUp: Boolean, afterDivider: Boolean = false, settle: Boolean = false) {
    val giveBackLabel = stringResource(if (settle) R.string.order_settle_give_back else R.string.detail_on_return_refund)
    val collectLabel = stringResource(if (settle) R.string.order_settle_collect else R.string.detail_on_return_collect)
    val late = DS.Status.Late.text
    when (line) {
        is OrderMoneyLine.Subtotal -> MoneyBlockRow(stringResource(R.string.subtotal), formatMoneyVnd(line.amount))
        is OrderMoneyLine.Discount -> MoneyBlockRow(stringResource(R.string.discount), formatMoneyVnd(-line.amount))
        is OrderMoneyLine.RentalTotal -> MoneyBlockRow(stringResource(R.string.detail_rent_total), formatMoneyVnd(line.amount), bold = true)
        is OrderMoneyLine.DepositPaid -> MoneyBlockRow(stringResource(R.string.share_deposit_paid), formatMoneyVnd(line.amount))
        is OrderMoneyLine.CancelKept -> MoneyBlockRow(stringResource(R.string.deposit_cancel_kept), formatMoneyVnd(line.amount))
        is OrderMoneyLine.CancelRefund -> MoneyBlockRow(stringResource(R.string.deposit_cancel_refund), formatMoneyVnd(line.amount))
        is OrderMoneyLine.CollateralMoney -> MoneyBlockRow(stringResource(R.string.detail_collateral_money), formatMoneyVnd(line.amount))
        is OrderMoneyLine.AlreadyCollected -> MoneyBlockRow(stringResource(R.string.detail_paid_before), formatMoneyVnd(-line.amount))
        is OrderMoneyLine.LateFee ->
            if (pickedUp) MoneyBlockRow(stringResource(R.string.detail_late_fee), "+" + formatMoneyVnd(line.amount), valueColor = late)
            else MoneyBlockRow(stringResource(R.string.detail_late_fee), formatMoneyVnd(line.amount))
        is OrderMoneyLine.DamageFee ->
            // #1494: the extra fee is the "Phụ thu"
            if (pickedUp) MoneyBlockRow(stringResource(R.string.surcharge), "+" + formatMoneyVnd(line.amount), valueColor = late)
            else MoneyBlockRow(stringResource(R.string.surcharge), formatMoneyVnd(line.amount))
        // #1750: a Gia hạn's extra rent (+) or a total lowered after hand-over (−), settled at return
        is OrderMoneyLine.RentChange -> MoneyBlockRow(
            stringResource(R.string.detail_rent_change),
            if (line.amount > 0) "+" + formatMoneyVnd(line.amount) else formatMoneyVnd(line.amount),
        )
        is OrderMoneyLine.CollateralBack -> MoneyBlockRow(stringResource(R.string.detail_return_collateral), formatMoneyVnd(-line.amount))
        is OrderMoneyLine.SettledBefore -> MoneyBlockRow(stringResource(R.string.detail_settled_before), formatMoneyVnd(-line.amount))
        is OrderMoneyLine.CollectAtHandOver -> MoneyBlockDue(stringResource(R.string.detail_collect_at_hand_over), formatMoneyVnd(line.amount))
        is OrderMoneyLine.CashAtHandOver -> MoneyBlockDue(
            stringResource(R.string.share_cash_at_handover),
            formatMoneyVnd(line.lines.cash),
            stringResource(R.string.detail_cash_breakdown, formatMoneyVnd(line.lines.rentalLeft), formatMoneyVnd(line.lines.collateral)),
        )
        is OrderMoneyLine.GiveBackAtReturn -> MoneyBlockDue(giveBackLabel, formatMoneyVnd(line.amount), afterDivider = afterDivider)
        is OrderMoneyLine.CollectAtReturn ->
            if (line.isLarge) MoneyBlockDue(collectLabel, formatMoneyVnd(line.amount), afterDivider = afterDivider)
            else MoneyBlockRow(collectLabel, formatMoneyVnd(line.amount))
        OrderMoneyLine.Stages -> Unit // drawn by the caller, which holds the stages
    }
}

/** #1435 label 15 grey, amount 15 black, tabular digits; bold for "Tổng tiền thuê". Its own function: [MoneyRow] belongs to the sheets too */
@Composable
private fun MoneyBlockRow(label: String, value: String, bold: Boolean = false, valueColor: Color = DS.Colors.Text) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 30.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            label, style = moneyTextStyle(), fontSize = DS.TextSize.Body,
            fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
            color = if (bold) DS.Colors.Text else DS.Colors.TextMuted,
            modifier = Modifier.weight(1f),
        )
        Text(value, style = moneyTextStyle(tabular = true), fontSize = DS.TextSize.Body, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, color = valueColor)
    }
}

/** #1435 the amount due now, the only large figure: label 15 bold, amount 20 bold, and a 14 line under them. The label wraps, never "…" */
@Composable
private fun MoneyBlockDue(label: String, value: String, sub: String? = null, afterDivider: Boolean = false) {
    Column(Modifier.fillMaxWidth().padding(top = if (afterDivider) 0.dp else 4.dp)) {
        HorizontalDivider(color = Color(0xFFE2E8F0))
        Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = if (sub == null) 4.dp else 0.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                label, style = moneyTextStyle(), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                modifier = Modifier.weight(1f).alignByBaseline(),
            )
            Text(
                value, style = moneyTextStyle(tabular = true), fontSize = DS.TextSize.Amount, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                modifier = Modifier.alignByBaseline(),
            )
        }
        if (sub != null) {
            Text(sub, style = moneyTextStyle(tabular = true), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted, modifier = Modifier.padding(top = 2.dp, bottom = 4.dp))
        }
    }
}

/** Bottom line of an order detail item: "1 × 400.000đ × 3 ngày" (days only for a daily rent); the total sits at the right of the name */
@Composable
private fun orderItemQuantityLine(quantity: Int, unitPrice: Double, pricingType: String?, rentalDays: Int, isSale: Boolean): String {
    val money = formatMoneyVnd(unitPrice)
    val type = pricingType?.takeIf { it.isNotBlank() } ?: "FIXED"
    if (isSale || !type.equals("DAILY", ignoreCase = true)) return "$quantity × $money"
    val days = rentalDays.coerceAtLeast(1)
    return "$quantity × $money × " + pluralStringResource(R.plurals.v2_cart_days, days, days)
}

/**
 * Mockup 1b, item style B (iOS `itemRow`): a 36dp photo, the name with the line total at the right, "SL × giá" under the name
 * (a day block adds its sum, "120.000 (3 ngày) + 2 × 20.000"), and the item note in the yellow box (#891) as the last line
 */
@Composable
private fun ItemRow(item: OrderItem, orderType: String, divider: Boolean, onOpen: () -> Unit = {}) {
    val isRent = orderType.equals("RENT", ignoreCase = true)
    val block = if (isRent) item.blockDetailLines(LocalContext.current.resources) else null
    // #1814: the whole line is one button (the product name is its label) that opens the product detail; no new control
    Row(
        Modifier
            .fillMaxWidth()
            .testTag("order.detail.item.${item.productId}")
            .clickable(onClickLabel = item.productName, role = Role.Button, onClick = onOpen)
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Thumb(item.imageUrl, 36.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Text(
                    item.productName ?: "—",
                    fontSize = DS.TextSize.Body,
                    fontWeight = FontWeight.Bold,
                    color = DS.Colors.Text,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(formatMoneyVnd(item.totalPrice), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = DS.Colors.Text)
            }
            Text(
                block?.first ?: orderItemQuantityLine(item.quantity, item.unitPrice, item.pricingType, item.rentalDays, !isRent),
                fontSize = DS.TextSize.Secondary,
                color = DS.Colors.TextMuted,
            )
            block?.second?.let { formula ->
                Text(formula, fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted, modifier = Modifier.semantics { contentDescription = "orderDetail.item.blockFormula" })
            }
            // #891 (owner): the item note is the last line of the item
            CartV2Logic.noteText(item.note)?.let { note -> ItemNoteBox(note) }
        }
    }
    if (divider) HorizontalDivider(color = DS.Colors.Divider)
}

/** Board D2: the item note on a light yellow box with a pencil, so it does not read as part of the name */
@Composable
private fun ItemNoteBox(note: String) {
    val ink = ItemNoteInk
    val label = stringResource(R.string.v2_item_note_label)
    Row(
        Modifier
            .padding(top = 2.dp)
            .fillMaxWidth()
            .background(ItemNoteFill, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp)
            .semantics(mergeDescendants = true) { contentDescription = "$label: $note" },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Outlined.StickyNote2, contentDescription = null, tint = ink, modifier = Modifier.padding(top = 2.dp).size(16.dp))
        Text(note, fontSize = DS.TextSize.Secondary, color = ink)
    }
}

@Composable
internal fun Thumb(model: Any?, size: Dp, onClick: (() -> Unit)? = null) {
    val base = Modifier
        .size(size)
        .background(Color(0xFFE2E8F0), RoundedCornerShape(10.dp))
        .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(10.dp))
    Box(if (onClick != null) base.clickable(onClick = onClick) else base, contentAlignment = Alignment.Center) {
        if (model == null) {
            Icon(Icons.Outlined.Image, contentDescription = null, tint = DS.Colors.TextMuted, modifier = Modifier.size(DS.Icon.Md))
        } else {
            AsyncImage(
                model = model,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.size(size).clip(RoundedCornerShape(10.dp)),
            )
        }
    }
}

/** One line that shrinks (down to 70%) instead of wrapping or clipping, like iOS `adjustsFontSizeToFitWidth` */
@Composable
private fun FitOneLineText(text: String, fontSize: androidx.compose.ui.unit.TextUnit, fontWeight: FontWeight, color: Color) {
    var size by remember(text) { mutableStateOf(fontSize) }
    Text(
        text,
        fontSize = size,
        fontWeight = fontWeight,
        color = color,
        maxLines = 1,
        softWrap = false,
        onTextLayout = { layout ->
            if (layout.didOverflowWidth && size.value > fontSize.value * 0.7f) size = (size.value * 0.92f).sp
        },
    )
}
