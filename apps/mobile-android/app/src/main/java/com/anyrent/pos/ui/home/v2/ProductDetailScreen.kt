package com.anyrent.pos.ui.home.v2

import com.anyrent.pos.data.CurrentOutlet
import android.widget.Toast
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Checkroom
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.anyrent.pos.R
import com.anyrent.pos.ui.orders.v2.orderRowTexts
import com.anyrent.pos.data.ApiClient
import com.anyrent.pos.data.FeatureFlags
import com.anyrent.pos.data.model.ProductGroup
import com.anyrent.pos.domain.appconfig.MobileFeature
import com.anyrent.pos.domain.products.ProductVariants
import com.anyrent.pos.data.CartStore
import com.anyrent.pos.data.PermissionManager
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.data.UserRole
import com.anyrent.pos.domain.products.BranchListing
import com.anyrent.pos.data.model.OrderSummary
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.data.ProductsV2Api
import com.anyrent.pos.domain.products.FreeStripDay
import com.anyrent.pos.domain.products.ProductAccess
import com.anyrent.pos.domain.products.ProductCostPrice
import com.anyrent.pos.domain.products.ProductDetailLogic
import com.anyrent.pos.domain.products.ProductImageViewerRequest
import com.anyrent.pos.domain.products.ProductImages
import com.anyrent.pos.domain.products.ProductOrderRowState
import com.anyrent.pos.domain.products.ProductOrdersChip
import com.anyrent.pos.domain.products.ProductPricing
import com.anyrent.pos.domain.products.ProductStock
import com.anyrent.pos.domain.products.BlockTable
import com.anyrent.pos.domain.products.BlockTableRows
import com.anyrent.pos.domain.products.barcodeText
import com.anyrent.pos.data.PublicPriceStore
import com.anyrent.pos.domain.settings.PublicPriceLine
import com.anyrent.pos.domain.settings.PublicPriceStatus
import com.anyrent.pos.ui.common.AppFormSheet
import com.anyrent.pos.ui.common.AppAlertConfirm
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.common.AppPrimaryButton
import com.anyrent.pos.ui.common.AppSecondaryButton
import com.anyrent.pos.ui.common.FullScreenImagePreview
import com.anyrent.pos.ui.common.LoadingBox
import com.anyrent.pos.ui.common.OrderStatusStyle
import com.anyrent.pos.ui.common.StatusBadge
import com.anyrent.pos.ui.common.dayKey
import com.anyrent.pos.ui.common.formatMoneyVnd
import com.anyrent.pos.ui.theme.DS
import com.anyrent.pos.domain.history.ChangeHistory
import com.anyrent.pos.ui.history.changeHistoryTexts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant

/**
 * Redesigned product detail (#373, flag `newProducts`, board SP-chi-tiet): photos, prices per rental / per day /
 * sale, rented and free units, and the product's orders.
 * #388: 7-day free strip, chips Sắp tới / Đang thuê / Đã xong, "Tất cả N" opens every order of the product.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ProductDetailScreen(
    productId: Int,
    onBack: () -> Unit,
    onOpenOrder: (Int) -> Unit,
    onOpenCalendar: (Int) -> Unit,
    onOpenAllOrders: (Int) -> Unit = {},
    /** #519 "Lịch sử thay đổi" of the product, with the screen subtitle "<name> · <barcode>" */
    onOpenHistory: (productId: Int, subtitle: String) -> Unit = { _, _ -> },
) {
    val context = LocalContext.current
    var product by remember { mutableStateOf<Product?>(null) }
    var chipOrders by remember { mutableStateOf<Map<ProductOrdersChip, List<OrderSummary>>>(emptyMap()) }
    var chipTotals by remember { mutableStateOf<Map<ProductOrdersChip, Int>>(emptyMap()) }
    var chip by remember { mutableStateOf(ProductOrdersChip.UPCOMING) }
    var ordersTotal by remember { mutableIntStateOf(0) }
    var strip by remember { mutableStateOf<List<FreeStripDay>>(emptyList()) }
    var stripStock by remember { mutableStateOf<Int?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }
    var showEdit by remember { mutableStateOf(false) }
    // #1305 sản phẩm con: the id the detail reads (the first loại of a main product; it moves when that loại is deleted),
    // the main product's loại, the loại the calendar and orders show (null = Tất cả) and each loại's free days
    val variantsOn = remember { FeatureFlags.isOn(MobileFeature.PRODUCT_VARIANTS) }
    var activeId by remember { mutableIntStateOf(productId) }
    var group by remember { mutableStateOf<ProductGroup?>(null) }
    var chosenVariant by remember { mutableStateOf<Int?>(null) }
    var variantFree by remember { mutableStateOf<Map<Int, ProductsV2Api.FreeDays>>(emptyMap()) }
    var showPicker by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var deleteError by remember { mutableStateOf<String?>(null) }
    var viewer by remember { mutableStateOf<ProductImageViewerRequest?>(null) }
    // #519: "N lần thay đổi · gần nhất …" under the "Lịch sử thay đổi" row
    var historyPage by remember { mutableStateOf<ChangeHistory.Page?>(null) }
    val historyTexts = remember { changeHistoryTexts(context.resources) }
    // #670: OUTLET_STAFF gets no history row and no changes request (the API answers 403)
    val canViewHistory = remember { PermissionManager.canViewChangeHistory() }
    val scope = rememberCoroutineScope()
    val added = stringResource(R.string.v2_added_to_cart)
    val deletedText = stringResource(R.string.v2_product_deleted)
    val viewLabel = stringResource(R.string.v2_view_image_hint)
    // #1710: what the public shop page shows for this product, for the roles that see price fields; no line until read
    val seesPrices = ProductAccess.showsPriceFields(PermissionManager.role)
    val publicPrice by PublicPriceStore.settings.collectAsState()
    LaunchedEffect(seesPrices) { if (seesPrices) PublicPriceStore.refresh() }

    LaunchedEffect(activeId, reloadKey) {
        withContext(Dispatchers.IO) { ApiClient.get().getProduct(activeId) }
            .onSuccess { product = it; error = null }
            .onFailure { if (product == null) error = it.message }
        val todayKey = dayKey(Instant.now())
        val keys = ProductDetailLogic.weekKeys(todayKey, ProductDetailLogic.DETAIL_STRIP_DAYS)
        // #1305: a main product reads its loại, then each loại's free days (the calendar adds them up for "Tất cả")
        val groupId = product?.groupId
        val loaded = if (variantsOn && groupId != null) withContext(Dispatchers.IO) { ProductsV2Api.getGroup(groupId) }.getOrNull() else null
        group = loaded
        if (loaded != null) {
            variantFree = withContext(Dispatchers.IO) {
                loaded.variants.mapNotNull { v ->
                    ProductsV2Api.availabilityCalendar(v.id, keys.first(), keys.last(), CurrentOutlet.id).getOrNull()?.let { v.id to it }
                }.toMap()
            }
            if (chosenVariant != null && loaded.variants.none { it.id == chosenVariant }) chosenVariant = null
        } else {
            variantFree = emptyMap()
            withContext(Dispatchers.IO) { ProductsV2Api.availabilityCalendar(activeId, keys.first(), keys.last(), CurrentOutlet.id) }
                .onSuccess {
                    strip = ProductDetailLogic.strip(todayKey, it.available, ProductDetailLogic.DETAIL_STRIP_DAYS)
                    stripStock = it.stock
                }
        }
        if (canViewHistory) {
            withContext(Dispatchers.IO) { ApiClient.get().productChanges(activeId, limit = 1) }
                .onSuccess { historyPage = it }
        }
    }
    // Orders of this product, or of the chosen loại, or of every loại of a main product ("Tất cả")
    val orderIds = group?.let { g -> chosenVariant?.let { listOf(it) } ?: g.variants.map { it.id } } ?: listOf(activeId)
    LaunchedEffect(orderIds, reloadKey) {
        ordersTotal = withContext(Dispatchers.IO) {
            orderIds.sumOf { id -> ApiClient.get().searchProductOrders(id, page = 1, limit = 1).getOrNull()?.let { it.total ?: it.items.size } ?: 0 }
        }
        // One call per status of each chip (and per loại)
        val results = withContext(Dispatchers.IO) {
            ProductOrdersChip.entries.associateWith { c ->
                c.statuses.map { status ->
                    orderIds.map { id ->
                        ApiClient.get().searchOrders(page = 1, limit = 20, status = status, productId = id, sortBy = c.sortBy, sortOrder = c.sortOrder)
                            .getOrNull()
                    }
                }
            }
        }
        chipOrders = results.mapValues { (c, byStatus) ->
            val lists = byStatus.map { perId -> ProductVariants.mergeOrders(perId.map { it?.items.orEmpty() }, { o -> orderSortKey(c, o) }) }
            if (c == ProductOrdersChip.DONE) ProductDetailLogic.mergeDone(lists) else lists.flatten()
        }
        chipTotals = results.mapValues { (_, byStatus) -> byStatus.sumOf { perId -> perId.sumOf { it?.total ?: it?.items?.size ?: 0 } } }
    }
    val orders = chipOrders[chip].orEmpty()

    val current = product
    // #1305: the strip and the stock of a main product follow the chooser (Tất cả = the sum of every loại)
    val todayKeyNow = remember { dayKey(Instant.now()) }
    val variantDays = group?.let { g ->
        (chosenVariant?.let { listOf(it) } ?: g.variants.map { it.id }).mapNotNull { variantFree[it] }
    }
    val shownStrip = if (variantDays != null) {
        if (variantDays.isEmpty()) emptyList()
        else ProductDetailLogic.strip(todayKeyNow, ProductVariants.sumFree(variantDays.map { it.available }), ProductDetailLogic.DETAIL_STRIP_DAYS)
    } else strip
    val shownStripStock = if (variantDays != null) variantDays.sumOf { it.stock ?: 0 } else stripStock
    val mainProduct = if (current != null && group != null) current.copy(group = group) else null
    Column(Modifier.fillMaxSize().background(Color.White)) {
        if (current == null) {
            Box(Modifier.fillMaxSize().statusBarsPadding()) {
                if (error != null) Text(error!!, modifier = Modifier.padding(32.dp)) else LoadingBox()
                RoundButton(onClick = onBack, label = stringResource(R.string.back), modifier = Modifier.padding(12.dp)) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, modifier = Modifier.size(DS.Icon.Md))
                }
            }
            return@Column
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            // Photos with back / edit on top
            val urls = ProductImages.viewerUrls(current)
            Box(Modifier.fillMaxWidth().aspectRatio(1.6f).background(V2Colors.Chip)) {
                if (urls.isEmpty()) {
                    Icon(Icons.Outlined.Checkroom, contentDescription = null, tint = DS.Colors.TextMuted, modifier = Modifier.size(64.dp).align(Alignment.Center))
                } else {
                    val pager = rememberPagerState { urls.size }
                    HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
                        // #472: a tap opens the photo full screen
                        AsyncImage(
                            model = urls[page], contentDescription = current.name, contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize().clickable(onClickLabel = viewLabel) { viewer = ProductImages.detailTap(current, page) },
                        )
                    }
                    if (urls.size > 1) {
                        Text(
                            "${pager.currentPage + 1}/${urls.size}",
                            fontSize = DS.TextSize.Pill, fontWeight = FontWeight.SemiBold, color = Color.White,
                            modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp)
                                .clip(RoundedCornerShape(999.dp)).background(DS.Colors.Text.copy(alpha = 0.6f))
                                .padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }
                Row(Modifier.fillMaxWidth().statusBarsPadding().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    RoundButton(onClick = onBack, label = stringResource(R.string.back)) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, modifier = Modifier.size(DS.Icon.Md))
                    }
                    Spacer(Modifier.weight(1f))
                    // #390: delete needs products.manage (never OUTLET_STAFF); the API also refuses it
                    if (ProductAccess.canDelete(PermissionManager.role)) {
                        RoundButton(onClick = { confirmDelete = true }, label = stringResource(R.string.delete_product)) {
                            // #1792: icon + text, both red
                            Row(Modifier.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Icon(Icons.Outlined.DeleteOutline, contentDescription = null, tint = V2Colors.Danger, modifier = Modifier.size(DS.Icon.Md))
                                Text(stringResource(R.string.delete), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = V2Colors.Danger)
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                    }
                    if (ProductAccess.canEdit(PermissionManager.role)) {
                        RoundButton(onClick = { showEdit = true }, label = stringResource(R.string.edit_product)) {
                            Row(Modifier.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(DS.Icon.Md))
                                Text(stringResource(R.string.v2_detail_edit), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }

            // Name, meta, prices, stock
            Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(group?.name ?: current.name, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DS.Colors.Text)
                val meta = listOfNotNull(
                    // #1305: each loại has its own barcode (listed below); the main product shows none
                    current.categoryName, current.barcodeText.takeIf { group == null },
                    current.deposit.takeIf { it > 0 }?.let { stringResource(R.string.v2_detail_deposit, formatMoneyVnd(it)) },
                    // #887: Giá vốn for roles that may see prices (never OUTLET_STAFF)
                    ProductCostPrice.shown(current, ProductAccess.showsPriceFields(PermissionManager.role))
                        // Non-breaking spaces: "Giá vốn 700.000" wraps as one piece
                        ?.let { (stringResource(R.string.v2_form_cost_price) + " " + formatMoneyVnd(it)).replace(' ', '\u00A0') },
                ).filter { it.isNotBlank() }
                if (meta.isNotEmpty()) Text(meta.joinToString(" · "), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
                val tiles = listOfNotNull(
                    ProductPricing.perRental(current)?.let { stringResource(R.string.v2_price_per_rental) to it },
                    ProductPricing.perDay(current)?.let { stringResource(R.string.v2_price_per_day) to it },
                    // #1710: the day-block table is listed in full below, in place of its day-1 tile (#1189)
                    ProductPricing.sale(current)?.let { stringResource(R.string.v2_price_sale) to it },
                )
                if (tiles.isNotEmpty()) {
                    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        tiles.forEach { (title, value) -> PriceTile(title, value, Modifier.weight(1f)) }
                    }
                }
                ProductPricing.block(current)?.let { BlockTableSection(it, Modifier.padding(top = 4.dp)) }
                PublicPriceStatus.line(publicPrice, current, seesPrices)?.let { PublicPriceLineText(it, Modifier.padding(top = 2.dp)) }
                // #1305 rule 23: the chooser Tất cả / each loại above the 7-day free calendar
                group?.let { g ->
                    androidx.compose.foundation.lazy.LazyRow(
                        modifier = Modifier.padding(top = 4.dp).testTag("product.detail.variantChooser"),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        item { OrdersChip(stringResource(R.string.variants_all), selected = chosenVariant == null) { chosenVariant = null } }
                        items(g.variants.size) { i ->
                            val v = g.variants[i]
                            OrdersChip(ProductVariants.variantLabel(v), selected = chosenVariant == v.id) { chosenVariant = v.id }
                        }
                    }
                }
                if (shownStrip.isEmpty()) {
                    val counts = if (group != null) {
                        val picked = group!!.variants.filter { chosenVariant == null || it.id == chosenVariant }
                        com.anyrent.pos.domain.products.StockCounts(
                            picked.sumOf { ProductStock.counts(it, CurrentOutlet.id).total },
                            picked.sumOf { ProductStock.counts(it, CurrentOutlet.id).rented },
                            picked.sumOf { ProductStock.counts(it, CurrentOutlet.id).free },
                        )
                    } else ProductStock.counts(current, CurrentOutlet.id)
                    Text(
                        stringResource(R.string.v2_stock_summary, counts.rented, counts.free, counts.total),
                        fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted, modifier = Modifier.padding(top = 4.dp),
                    )
                } else {
                    FreeStrip(shownStrip, onOpenCalendar = { onOpenCalendar(chosenVariant ?: current.id) }, modifier = Modifier.padding(top = 4.dp))
                    Text(stringResource(R.string.v2_detail_strip_caption, shownStripStock ?: 0), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
                }
                // #1346: OUTLET_STAFF has no edit form, so the greyed "Hiện ở chi nhánh" line lives here (board B5b); only
                // when the product has rows at two or more branches (as the web)
                val ownBranch = CurrentOutlet.id
                if (PermissionManager.role == UserRole.OUTLET_STAFF && ownBranch != null &&
                    BranchListing.showsTick(PermissionManager.role, 0, current.outletStock.size)
                ) {
                    val mark = if (BranchListing.isListedAt(current, ownBranch)) "☑" else "☐"
                    Text(
                        stringResource(R.string.products_listing_title) + ": " + mark + " " + CurrentOutlet.name.orEmpty() + " · " +
                            stringResource(R.string.products_listing_owner_only),
                        fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                        modifier = Modifier.padding(top = 4.dp).alpha(0.6f).testTag("product.detail.listing"),
                    )
                }
            }
            Spacer(Modifier.fillMaxWidth().height(8.dp).background(DS.Colors.Background))

            // #1305 rule 23: "Sản phẩm con (N)": each loại with its quantity, on rent, barcode and what is free today
            group?.let { g ->
                Text(
                    stringResource(R.string.variants_title_count, g.variants.size), fontSize = DS.TextSize.Name, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp).testTag("product.detail.variants"),
                )
                g.variants.forEach { v ->
                    val counts = ProductStock.counts(v, CurrentOutlet.id)
                    val freeToday = variantFree[v.id]?.available?.get(todayKeyNow) ?: counts.free
                    Row(
                        Modifier.fillMaxWidth().clickable { chosenVariant = v.id }.heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(ProductVariants.variantLabel(v), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Medium, color = DS.Colors.Text)
                            Text(
                                listOfNotNull(stringResource(R.string.variants_row_meta, counts.total, counts.rented), v.barcodeText).joinToString(" · "),
                                fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                            )
                        }
                        Text(
                            stringResource(if (freeToday > 0) R.string.variants_free else R.string.variants_out, freeToday),
                            fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold,
                            color = when { freeToday <= 0 -> V2Colors.Danger; freeToday == 1 -> V2Colors.Warn; else -> V2Colors.Ok },
                        )
                    }
                    HorizontalDivider(color = DS.Colors.Divider)
                }
                Spacer(Modifier.fillMaxWidth().height(8.dp).background(DS.Colors.Background))
            }

            if (canViewHistory) {
                // #519: "Lịch sử thay đổi" (read only screen, newest first)
                val historySubtitle = listOfNotNull(current.name.takeIf { it.isNotBlank() }, current.barcodeText?.takeIf { it.isNotBlank() })
                    .joinToString(" · ")
                Row(
                    Modifier.fillMaxWidth().clickable { onOpenHistory(current.id, historySubtitle) }
                        .semantics { role = Role.Button }
                        .heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(Icons.Outlined.History, contentDescription = null, tint = DS.Colors.Text, modifier = Modifier.size(DS.Icon.Md))
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.history_title), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Medium, color = DS.Colors.Text)
                        historyPage?.let { ChangeHistory.countSummary(it.total, it.latestAt, Instant.now(), historyTexts) }?.let {
                            Text(it, fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
                        }
                    }
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(DS.Icon.Sm))
                }
                Spacer(Modifier.fillMaxWidth().height(8.dp).background(DS.Colors.Background))
            }

            // Orders
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.v2_detail_orders), fontSize = DS.TextSize.Name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (ordersTotal > 0) {
                    Text(
                        stringResource(R.string.v2_detail_orders_count, ordersTotal), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary,
                        modifier = Modifier.heightIn(min = 40.dp).clickable { onOpenAllOrders(productId) }.wrapContentHeight(Alignment.CenterVertically),
                    )
                }
            }
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ProductOrdersChip.entries.forEach { c ->
                    val title = stringResource(
                        when (c) {
                            ProductOrdersChip.UPCOMING -> R.string.v2_detail_chip_upcoming
                            ProductOrdersChip.RENTING -> R.string.v2_detail_chip_renting
                            ProductOrdersChip.DONE -> R.string.v2_detail_chip_done
                        },
                    )
                    OrdersChip(title + (chipTotals[c]?.let { " $it" } ?: ""), selected = c == chip) { chip = c }
                }
            }
            if (orders.isEmpty()) {
                Text(stringResource(R.string.v2_detail_no_orders), fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
            }
            // #891 (owner): the order list row plus "× qty" of this product
            orders.forEach { order ->
                com.anyrent.pos.ui.orders.v2.ProductOrderRow(
                    order, com.anyrent.pos.domain.products.ProductCalendarLogic.quantity(order, productId),
                ) { onOpenOrder(order.id) }
            }
            Spacer(Modifier.height(24.dp))
        }

        // Bottom action (#642: "Lịch trống" moved to the calendar tile of the strip)
        HorizontalDivider(color = DS.Colors.Border)
        AppPrimaryButton(
            stringResource(R.string.v2_detail_add_to_cart),
            onClick = {
                if (mainProduct != null) {
                    // #1305 rule 18: a main product asks which loại
                    showPicker = true
                } else {
                    CartStore.addProduct(current)
                    Toast.makeText(context, added, Toast.LENGTH_SHORT).show()
                }
            },
            modifier = Modifier.navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp),
        )
    }

    if (showPicker && mainProduct != null) VariantPickerSheet(product = mainProduct, onDismiss = { showPicker = false })
    if (confirmDelete && current != null) {
        AppAlertConfirm(
            title = stringResource(R.string.delete_product),
            message = stringResource(R.string.delete_product_confirmation, group?.name ?: current.name),
            confirmLabel = stringResource(R.string.delete),
            destructive = true,
            confirmLoading = deleting,
            dismissEnabled = !deleting,
            onConfirm = {
                if (!deleting) {
                    deleting = true
                    scope.launch {
                        // #1305: a main product goes with every loại (blocked while one is on an open order)
                        val result = withContext(Dispatchers.IO) {
                            val g = group
                            if (g != null) runCatching { ApiClient.get().authedDelete("/api/product-groups/${g.id}"); Unit }
                            else ApiClient.get().deleteProduct(current.id)
                        }
                        deleting = false
                        confirmDelete = false
                        result
                            .onSuccess {
                                DeletedProducts.add(current.id)
                                Toast.makeText(context, deletedText, Toast.LENGTH_SHORT).show()
                                onBack()
                            }
                            // 409 PRODUCT_HAS_OPEN_ORDERS arrives already mapped (ApiErrorMessages)
                            .onFailure { deleteError = it.message }
                    }
                }
            },
            onDismiss = { if (!deleting) confirmDelete = false },
        )
    }
    deleteError?.let { AppAlertError(message = it, onDismiss = { deleteError = null }) }
    viewer?.let { FullScreenImagePreview(models = it.urls, startIndex = it.startIndex, onDismiss = { viewer = null }) }

    if (showEdit && current != null) {
        AppFormSheet(onDismiss = { showEdit = false }, fullScreen = true) {
            ProductFormV2Screen(
                initial = current,
                initialGroup = group,
                onBack = { showEdit = false },
                onSaved = {
                    showEdit = false
                    product = it
                    // #1305: the first loại may be another one now (the old first was deleted)
                    activeId = it.id
                    SavedProducts.add(it)
                    reloadKey += 1
                },
            )
        }
    }
}

@Composable
private fun RoundButton(onClick: () -> Unit, label: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(
        modifier
            .height(44.dp)
            .widthIn(min = 44.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(Color.White.copy(alpha = 0.92f))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp)
            .semantics { contentDescription = label; role = Role.Button },
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun PriceTile(title: String, value: Double, modifier: Modifier = Modifier) {
    Column(
        modifier
            .border(1.dp, V2Colors.Line, RoundedCornerShape(12.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
    ) {
        Text(title, fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
        Text(formatMoneyVnd(value), fontSize = DS.TextSize.Name, fontWeight = FontWeight.Bold, color = DS.Colors.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** #1710 "BẢNG GIÁ BLOCK NGÀY": every tier "N ngày — price", then "Quá N ngày" with "+X / ngày" or "Giữ giá khối cuối" */
@Composable
private fun BlockTableSection(table: BlockTable, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().border(1.dp, V2Colors.Line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag("product.detail.blockTable"),
    ) {
        Text(
            stringResource(R.string.public_block_table_title).uppercase(),
            fontSize = DS.TextSize.Pill, fontWeight = FontWeight.Bold, color = DS.Colors.TextMuted, modifier = Modifier.padding(bottom = 4.dp),
        )
        BlockTableRows.rows(table).forEach { row ->
            BlockTableRow(pluralStringResource(R.plurals.public_block_tier_days, row.days, row.days), formatMoneyVnd(row.price))
        }
        val last = BlockTableRows.lastDay(table)
        BlockTableRow(
            pluralStringResource(R.plurals.public_block_beyond, last, last),
            BlockTableRows.extraPerDay(table)?.let { stringResource(R.string.public_block_extra, formatMoneyVnd(it)) }
                ?: stringResource(R.string.public_block_hold),
            muted = true,
        )
    }
}

@Composable
private fun BlockTableRow(label: String, value: String, muted: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = DS.TextSize.Body, color = if (muted) DS.Colors.TextMuted else DS.Colors.Text, modifier = Modifier.weight(1f))
        Text(
            value, fontSize = DS.TextSize.Body, fontWeight = if (muted) FontWeight.Normal else FontWeight.SemiBold,
            color = if (muted) DS.Colors.TextMuted else DS.Colors.Text,
        )
    }
}

/** #1710 "Trang shop đang hiện: …": green when the page shows a price, orange when it shows "Liên hệ" (with the reason) */
@Composable
private fun PublicPriceLineText(line: PublicPriceLine, modifier: Modifier = Modifier) {
    val money = line.amount?.let { formatMoneyVnd(it) }.orEmpty()
    val contact = stringResource(R.string.public_status_contact)
    val shown = when (line.kind) {
        PublicPriceLine.Kind.PRICES_OFF -> contact + " · " + stringResource(R.string.public_status_off)
        PublicPriceLine.Kind.PER_RENTAL -> stringResource(R.string.public_status_per_rental, money)
        PublicPriceLine.Kind.NO_PER_RENTAL -> contact + " · " + stringResource(R.string.public_status_no_per_rental)
        PublicPriceLine.Kind.BLOCK -> stringResource(R.string.public_status_block, money)
        PublicPriceLine.Kind.PER_DAY -> stringResource(R.string.public_status_per_day, money)
        PublicPriceLine.Kind.NO_DAILY -> contact + " · " + stringResource(R.string.public_status_no_daily)
        PublicPriceLine.Kind.NO_BLOCK -> contact + " · " + stringResource(R.string.public_status_no_block)
    }
    Text(
        stringResource(R.string.public_status_line, shown),
        fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Medium,
        color = if (line.isWarning) V2Colors.Warn else V2Colors.Ok,
        modifier = modifier.testTag("product.detail.publicPrice"),
    )
}

@Composable
private fun FreeStrip(days: List<FreeStripDay>, onOpenCalendar: () -> Unit, modifier: Modifier = Modifier) {
    val description = stringResource(R.string.v2_detail_strip_accessibility) + ": " + days.joinToString(", ") { "${it.day}: ${it.free}" }
    val calendarLabel = stringResource(R.string.v2_detail_free_calendar)
    Row(modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        days.forEachIndexed { index, day ->
            val (fill, text) = when (day.tone) {
                FreeStripDay.Tone.NONE -> Color(0xFFFEE2E2) to Color(0xFF991B1B)
                FreeStripDay.Tone.LOW -> Color(0xFFFFEDD5) to Color(0xFF9A3412)
                FreeStripDay.Tone.OK -> Color(0xFFD1FAE5) to Color(0xFF065F46)
            }
            val shape = RoundedCornerShape(10.dp)
            Column(
                Modifier.weight(1f).clip(shape).background(fill)
                    .then(if (day.isToday) Modifier.border(2.dp, DS.Colors.Text, shape) else Modifier)
                    // The whole strip is read once, on the first tile
                    .then(if (index == 0) Modifier.clearAndSetSemantics { contentDescription = description } else Modifier.clearAndSetSemantics { })
                    .padding(vertical = 5.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(day.day, fontSize = DS.TextSize.Pill, color = text)
                Text(day.free.toString(), fontSize = DS.TextSize.Body, fontWeight = FontWeight.Bold, color = text)
            }
        }
        // #642: 7th tile, same size: the month calendar ("Lịch trống")
        val shape = RoundedCornerShape(10.dp)
        Box(
            Modifier.weight(1f).fillMaxHeight().clip(shape).background(Color.White)
                .border(1.5.dp, DS.Colors.Primary, shape)
                .clickable(onClick = onOpenCalendar)
                .semantics { contentDescription = calendarLabel; role = Role.Button },
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.CalendarMonth, contentDescription = null, tint = DS.Colors.Primary, modifier = Modifier.size(DS.Icon.Md))
        }
    }
}

@Composable
private fun OrdersChip(title: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(999.dp)
    Box(
        Modifier.height(36.dp).clip(shape)
            .background(if (selected) DS.Colors.Text else Color.White)
            .then(if (selected) Modifier else Modifier.border(1.dp, V2Colors.Line, shape))
            .clickable(onClick = onClick)
            .semantics { role = Role.Button; this.selected = selected }
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            title, fontSize = DS.TextSize.Secondary, maxLines = 1,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            color = if (selected) Color.White else DS.Colors.Text,
        )
    }
}

/** The key an orders chip sorts by (#1056): pickup, return or creation day, newest first */
private fun orderSortKey(chip: ProductOrdersChip, order: OrderSummary): String? = when (chip) {
    ProductOrdersChip.UPCOMING -> order.pickupPlanAt
    ProductOrdersChip.RENTING -> order.returnPlanAt
    ProductOrdersChip.DONE -> order.createdAt
}
