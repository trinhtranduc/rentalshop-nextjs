package com.anyrent.pos.ui.home.v2

import kotlinx.coroutines.delay
import com.anyrent.pos.domain.guide.FirstRunCoachRules
import com.anyrent.pos.domain.guide.CoachScreen
import com.anyrent.pos.domain.guide.CoachBubble
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.runtime.SideEffect
import com.anyrent.pos.data.CurrentOutlet
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.ui.draw.alpha
import com.anyrent.pos.domain.products.BranchListing
import com.anyrent.pos.domain.products.BranchOutlet
import com.anyrent.pos.domain.products.BranchTickRow
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogWindowProvider
import coil.compose.AsyncImage
import com.anyrent.pos.R
import com.anyrent.pos.data.ApiParity
import com.anyrent.pos.data.PermissionManager
import com.anyrent.pos.data.PRICING_SCHEMA_VERSION
import com.anyrent.pos.data.ProductsV2Api
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.data.FeatureFlags
import com.anyrent.pos.data.model.ProductGroup
import com.anyrent.pos.domain.appconfig.MobileFeature
import com.anyrent.pos.domain.products.ProductVariants
import com.anyrent.pos.domain.products.ProductVariants.VariantDraft
import org.json.JSONArray
import org.json.JSONObject
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.domain.money.ShopMoney
import com.anyrent.pos.domain.products.BarcodeMatch
import com.anyrent.pos.domain.products.BlockPricing
import com.anyrent.pos.domain.products.BlockTable
import com.anyrent.pos.domain.products.BlockText
import com.anyrent.pos.domain.products.PriceForm
import com.anyrent.pos.domain.products.PriceFormState
import com.anyrent.pos.domain.products.ProductBarcode
import com.anyrent.pos.domain.products.CategoryRules
import com.anyrent.pos.domain.products.MoneyInput
import com.anyrent.pos.domain.products.ProductCostPrice
import com.anyrent.pos.domain.products.PricingMode
import com.anyrent.pos.domain.products.ProductAccess
import com.anyrent.pos.domain.products.ProductImages
import com.anyrent.pos.domain.products.ProductFormInput
import com.anyrent.pos.domain.products.ProductFormIssue
import com.anyrent.pos.domain.products.ProductFormValidator
import com.anyrent.pos.domain.products.ProductPricing
import com.anyrent.pos.domain.products.ProductStock
import com.anyrent.pos.domain.products.barcodeText
import com.anyrent.pos.ui.common.AppAlertError
import com.anyrent.pos.ui.common.AppFormSheet
import com.anyrent.pos.ui.common.AppIcons
import com.anyrent.pos.ui.common.AppPrimaryButton
import com.anyrent.pos.ui.common.copyUriToCacheFile
import com.anyrent.pos.ui.common.fileToProductJpegFile
import com.anyrent.pos.ui.home.BarcodeMode
import com.anyrent.pos.ui.home.CameraBarcodeScreen
import com.anyrent.pos.ui.theme.DS
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private sealed class FormPhoto {
    data class Remote(val url: String) : FormPhoto()
    data class Local(val file: File) : FormPhoto()
}

/**
 * Redesigned add / edit product (#373, flag `newProducts`, boards SP-tao, SP-sua): photos (first is the cover),
 * name, category, barcode with scan, prices (not for OUTLET_STAFF), deposit, quantity.
 */
@Composable
fun ProductFormV2Screen(
    initial: Product?,
    onBack: () -> Unit,
    onSaved: (Product) -> Unit,
    /** #1305: the loại of a main product being edited (the detail reads them from `GET /api/product-groups/{id}`) */
    initialGroup: ProductGroup? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // AppFormSheet(fullScreen) hosts the form in its own dialog window, which does not resize for the
    // keyboard; resize it so the save bar sits above the keyboard (#461). No-op outside a dialog.
    val hostView = LocalView.current
    DisposableEffect(hostView) {
        val window = (hostView.parent as? DialogWindowProvider)?.window
        val previous = window?.attributes?.softInputMode
        @Suppress("DEPRECATION")
        window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        onDispose { if (window != null && previous != null) window.setSoftInputMode(previous) }
    }
    val showsPrices = ProductAccess.showsPriceFields(PermissionManager.role)
    // #1305: the main product is named without its loại ("Áo dài cưới đỏ", not "Áo dài cưới đỏ · S")
    var name by remember { mutableStateOf(initialGroup?.name ?: initial?.name.orEmpty()) }
    var barcode by remember {
        mutableStateOf(if (initial == null) ProductBarcode.generate() else initial.barcodeText.orEmpty())
    }
    // #1305: the price of a main product is the group's: the first loại without "Giá riêng"
    val priceSource = remember { if (initialGroup != null && initial?.ownPrice == true) ProductVariants.sharedPriceSource(initialGroup) else initial }
    var barcodeWarning by remember { mutableStateOf<String?>(null) }
    var categoryId by remember { mutableStateOf(initial?.categoryId) }
    var categoryName by remember { mutableStateOf(initial?.categoryName) }
    var perRental by remember { mutableStateOf(MoneyInput.display(priceSource?.let { ProductPricing.perRental(it) })) }
    // #1249 (mockup v179): Theo lần, Theo mỗi ngày and Theo block ngày all exist together (no radio); the table is set up on its own screen.
    val opened = remember { PriceForm.open(priceSource) }
    var perDay by remember { mutableStateOf(MoneyInput.display(opened.perDay)) }
    var block by remember { mutableStateOf(opened.block) }
    var showBlockScreen by remember { mutableStateOf(false) }
    fun priceState() = PriceFormState(MoneyInput.parse(perRental), MoneyInput.parse(perDay), block)
    var sale by remember { mutableStateOf(MoneyInput.display(priceSource?.let { ProductPricing.sale(it) })) }
    var deposit by remember { mutableStateOf(MoneyInput.display(priceSource?.deposit?.takeIf { it > 0 })) }
    // #887: Giá vốn (optional, prices only)
    var cost by remember { mutableStateOf(MoneyInput.display(initial?.costPrice?.takeIf { it > 0 })) }
    var merchantOutlets by remember { mutableStateOf<List<Pair<Int, Boolean>>>(emptyList()) }
    var outletsError by remember { mutableStateOf<String?>(null) }
    val outletId = ProductStock.outletFor(CurrentOutlet.id, initial, merchantOutlets)
    val counts = initial?.let { ProductStock.counts(it, outletId) }
    var quantity by remember { mutableIntStateOf(counts?.total ?: 1) }
    // #1346 "Hiện ở chi nhánh": the owner's tick per branch, or a branch role's own dimmed row (iOS ProductFormViewController)
    val isOwner = BranchListing.canSet(PermissionManager.role)
    val openedTicks = remember { makeTickRows(initial, isOwner) }
    var tickRows by remember { mutableStateOf(openedTicks) }
    var tickOriginal by remember { mutableStateOf(openedTicks) }
    // #1607 (#1603): Save was tapped with no branch ticked; the box says so until a branch is ticked
    var showsBranchError by remember { mutableStateOf(false) }
    // #1305 sản phẩm con: only while the flag is on, and never on a loại opened alone (no group read)
    val canVariants = remember { FeatureFlags.isOn(MobileFeature.PRODUCT_VARIANTS) && (initial == null || initialGroup != null || initial.groupId == null) }
    val originalDrafts = remember { initialGroup?.let { ProductVariants.draftsOf(it) } ?: emptyList() }
    var drafts by remember { mutableStateOf(originalDrafts) }
    var variantIssue by remember { mutableStateOf<Pair<Int, ProductVariants.NameIssue>?>(null) }
    var openVariant by remember { mutableStateOf<Int?>(null) }
    // A plain product that becomes the first loại: its row as it was, to find what changed (spec rule 10)
    var convertOriginal by remember { mutableStateOf<VariantDraft?>(null) }
    var variantKey by remember { mutableIntStateOf(0) }
    val convertingId = if (initial != null && initialGroup == null && initial.groupId == null) initial.id else null
    val variantMode = drafts.isNotEmpty()
    val nameFocus = remember { FocusRequester() }
    val priceFocus = remember { FocusRequester() }
    val formScroll = rememberScrollState()
    var formTop by remember { mutableStateOf(0f) }
    val photos = remember {
        mutableStateListOf<FormPhoto>().apply {
            addAll((initial?.images?.ifEmpty { listOfNotNull(initial.imageUrl) } ?: emptyList()).map { FormPhoto.Remote(it) })
        }
    }
    var categories by remember { mutableStateOf<List<ApiParity.Category>>(emptyList()) }
    var showCategories by remember { mutableStateOf(false) }
    var showScan by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val issueText = mapOf(
        "name" to stringResource(R.string.v2_form_error_name),
        "negative" to stringResource(R.string.v2_form_error_negative),
        "daily" to stringResource(R.string.v2_form_error_daily_default),
        "quantity" to stringResource(R.string.v2_form_error_quantity),
        "outlet" to stringResource(R.string.v2_form_error_outlet),
    )
    val belowRented = stringResource(R.string.v2_form_error_below_rented)
    val tooManyPhotos = stringResource(R.string.v2_form_error_photos)
    val barcodeUsed = stringResource(R.string.v2_form_barcode_used)
    val unreadable = stringResource(R.string.v2_form_photo_unreadable)
    val saveFailed = stringResource(R.string.products_listing_save_failed)

    LaunchedEffect(Unit) {
        categories = withContext(Dispatchers.IO) { ApiParity.listCategories().getOrDefault(emptyList()) }
        if (CurrentOutlet.id == null) {
            val result = withContext(Dispatchers.IO) { ProductsV2Api.listOutlets() }
            merchantOutlets = result.getOrDefault(emptyList())
            // #756: keep why the list was refused (blocked subscription ...), not "could not tell which store"
            outletsError = result.exceptionOrNull()?.message?.takeIf { it.isNotBlank() }
        }
    }
    LaunchedEffect(counts?.total) { if (initial != null && counts != null) quantity = counts.total }

    // ---- #1305 sản phẩm con: the rows of the "Sản phẩm con" block ----
    val stockKey = outletId ?: ProductVariants.UNSET_OUTLET
    // The branch became known after a row was made: its units move to that branch
    LaunchedEffect(outletId) { if (outletId != null) drafts = drafts.map { ProductVariants.resolveOutlet(it, outletId) } }
    fun newVariantKey(): String { variantKey += 1; return "n$variantKey" }
    fun addVariant() {
        if (drafts.isEmpty()) {
            // The first loại: a saved plain product is itself the first row (spec rule 10); a new product's first row takes its quantity
            val first = if (initial != null && initialGroup == null) {
                val stock = initial.outletStock.associate { it.outletId to it.stock }.ifEmpty { mapOf(stockKey to (counts?.total ?: quantity)) }
                VariantDraft(key = "p${initial.id}", id = initial.id, name = "", stock = stock, barcode = initial.barcodeText, renting = counts?.rented ?: 0)
                    .also { convertOriginal = it }
            } else {
                VariantDraft(key = newVariantKey(), name = "", stock = mapOf(stockKey to quantity))
            }
            drafts = listOf(first, VariantDraft(key = newVariantKey(), stock = mapOf(stockKey to 1)))
        } else if (ProductVariants.canAddMore(drafts)) {
            drafts = drafts + VariantDraft(key = newVariantKey(), stock = mapOf(stockKey to 1))
        }
        variantIssue = null
    }
    // What a saved row was when the form opened (a saved loại, or the plain product that is becoming the first)
    fun originalOf(draft: VariantDraft): VariantDraft? =
        originalDrafts.firstOrNull { it.id == draft.id && draft.id != null } ?: convertOriginal?.takeIf { it.id == draft.id }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null || photos.size >= ProductFormValidator.MAX_PHOTOS) return@rememberLauncherForActivityResult
        scope.launch {
            val file = withContext(Dispatchers.IO) { runCatching { context.copyUriToCacheFile(uri, prefix = "product_v2") }.getOrNull() }
            if (file == null) error = unreadable else photos.add(FormPhoto.Local(file))
        }
    }

    fun checkBarcode(code: String) {
        if (code.isBlank() || code == initial?.barcode) return
        scope.launch {
            val page = withContext(Dispatchers.IO) { ProductsV2Api.listProducts(1, 20, code, applyBranchListing = false) }
            val match = page.getOrNull()?.let { BarcodeMatch.exact(code, it.items) }
            if (barcode == code && match != null && match.id != initial?.id) barcodeWarning = barcodeUsed.format(match.name)
        }
    }

    /** What the changed saved loại send: stock of the branches that moved, barcode, "Giá riêng" (a loại with nothing changed sends nothing) */
    fun applyVariantChanges(rows: List<VariantDraft>, priceType: String) {
        rows.filter { it.isSaved }.forEach { now ->
            val was = originalOf(now) ?: return@forEach
            val body = ProductVariants.changesJson(was, now, priceType, showsPrices)
            if (body.length() > 0) ProductsV2Api.updateVariant(now.id as Int, body).getOrThrow()
        }
    }

    /**
     * #1305 save with loại, in this order: the main part (a new main product with its loại in one call; a plain product saved
     * as today, then its loại added with the first one being itself; an existing main product through its group route), the
     * new loại, then each saved loại that changed. Runs off the main thread.
     */
    fun saveVariantProduct(price: PriceFormState, input: ProductFormInput, target: Int): Product {
        val files = photos.filterIsInstance<FormPhoto.Local>().map { fileToProductJpegFile(it.file, context.cacheDir) }
        val kept = photos.filterIsInstance<FormPhoto.Remote>().map { it.url }
        val rows = drafts.map { ProductVariants.resolveOutlet(it, target) }
        val prices = if (showsPrices) {
            ProductsV2Api.Prices(
                options = PriceForm.options(price),
                pricingSchemaVersion = PRICING_SCHEMA_VERSION,
                salePrice = input.salePrice,
                deposit = input.deposit,
                costPrice = MoneyInput.parse(cost).let { typed -> if (initial == null) typed else ProductCostPrice.toSend(typed, initial.costPrice) },
            )
        } else null
        // An own price is set in the way the main price is: per day when that is the only price
        val priceType = if (price.perRental == null && price.perDay != null) "DAILY" else "FIXED"
        val api = com.anyrent.pos.data.ApiClient.get()
        if (initial == null) {
            val fields = ProductsV2Api.ProductFields(
                name = name.trim(), barcode = null, categoryId = categoryId, prices = prices, outletId = target, quantity = input.quantity,
                variants = ProductVariants.newVariantsJson(rows, target, showsPrices),
            )
            return ProductsV2Api.saveProduct(null, fields, kept, files).getOrThrow()
        }
        val newRows = rows.filter { !it.isSaved }
        if (convertingId != null) {
            // A plain product: saved as today (no stock, no barcode: the loại's own changes go after), then it becomes the first loại
            val fields = ProductsV2Api.ProductFields(
                name = name.trim(), barcode = null, categoryId = categoryId, prices = prices, outletId = target, quantity = 0, editStock = emptyList(),
            )
            ProductsV2Api.saveProduct(initial.id, fields, kept, files).getOrThrow()
            val first = rows.first { it.id == convertingId }
            ProductsV2Api.addVariants(initial.id, first.name, ProductVariants.newVariantsJson(newRows, target, showsPrices)).getOrThrow()
            applyVariantChanges(rows, priceType)
            return api.getProduct(initial.id).getOrThrow()
        }
        // A main product: new photos go through the first loại (they reach every loại), the rest through the group route
        val group = initialGroup ?: error("group")
        val anchor = rows.firstOrNull { it.isSaved }?.id ?: error("no variant")
        if (files.isNotEmpty()) {
            val anchorName = group.variants.firstOrNull { it.id == anchor }?.name ?: initial.name
            val photoFields = ProductsV2Api.ProductFields(
                name = anchorName, barcode = null, categoryId = null, prices = null, outletId = target, quantity = 0, editStock = emptyList(),
            )
            ProductsV2Api.saveProduct(anchor, photoFields, kept, files).getOrThrow()
        }
        val body = JSONObject().put("name", name.trim())
        categoryId?.let { body.put("categoryId", it) }
        if (files.isEmpty() && kept != ProductImages.viewerUrls(initial)) body.put("images", JSONArray(kept))
        if (showsPrices) {
            body.put("deposit", input.deposit ?: 0.0)
            body.put("salePrice", input.salePrice ?: 0.0)
            prices?.costPrice?.let { body.put("costPrice", it) }
            // The group route takes per-rental and per-day prices; a day-block table stays as it is (it is not edited here)
            if (price.block == null) {
                val options = PriceForm.options(price)
                options.firstOrNull { it.isDefault }?.let { body.put("rentPrice", it.price) }
                body.put("pricingOptions", JSONArray(options.map { JSONObject().put("type", it.type).put("price", it.price).put("isDefault", it.isDefault) }))
            }
        }
        ProductsV2Api.updateGroup(group.id, body).getOrThrow()
        if (newRows.isNotEmpty()) ProductsV2Api.addVariants(anchor, null, ProductVariants.newVariantsJson(newRows, target, showsPrices)).getOrThrow()
        applyVariantChanges(rows, priceType)
        return api.getProduct(anchor).getOrThrow()
    }

    fun save() {
        val price = priceState()
        // #1607: with the box, the quantity is the sum of the branches and each branch checks its own units on rent
        // #1305: with loại the quantity is the sum of the loại and each loại checks its own units on rent
        val boxed = !variantMode && tickRows.isNotEmpty()
        val input = ProductFormInput(
            name = name,
            perRental = price.perRental,
            perDay = price.perDay,
            defaultMode = PricingMode.PER_RENTAL,
            block = price.block,
            salePrice = MoneyInput.parse(sale),
            deposit = MoneyInput.parse(deposit),
            quantity = if (variantMode) ProductVariants.mainQuantity(drafts) else if (boxed) BranchListing.total(tickRows) else quantity,
            rented = if (boxed || variantMode) 0 else counts?.rented ?: 0,
            photoCount = photos.size,
            showsPrices = showsPrices,
            savedQuantity = if (initial != null) counts?.total else null,
        )
        val low = if (boxed) BranchListing.belowRented(tickRows, tickOriginal) else null
        val issues = ProductFormValidator.validate(input) + listOfNotNull(low?.let { ProductFormIssue.QuantityBelowRented(it.renting) })
        if (issues.isNotEmpty()) {
            error = issues.joinToString("\n") { issue ->
                when (issue) {
                    ProductFormIssue.NameRequired -> issueText.getValue("name")
                    ProductFormIssue.NegativeAmount -> issueText.getValue("negative")
                    ProductFormIssue.PerDayDefaultNeedsPrice -> issueText.getValue("daily")
                    ProductFormIssue.NegativeQuantity -> issueText.getValue("quantity")
                    is ProductFormIssue.QuantityBelowRented -> belowRented.format(issue.rented)
                    is ProductFormIssue.TooManyPhotos -> tooManyPhotos.format(issue.max)
                }
            }
            return
        }
        if (variantMode) {
            ProductVariants.firstIssue(drafts)?.let { found ->
                variantIssue = found
                scope.launch { formScroll.animateScrollTo(formScroll.maxValue) }
                return
            }
            val low = drafts.firstOrNull { d ->
                ProductVariants.belowRented(d, outletId, originalOf(d)?.let { ProductVariants.quantityAt(it, outletId) })
            }
            if (low != null) {
                error = belowRented.format(low.renting)
                return
            }
        }
        // #1607 (#1603): the owner keeps one branch ticked; the box says so and nothing is sent
        if (boxed && isOwner && BranchListing.needsBranch(tickRows)) {
            showsBranchError = true
            scope.launch { formScroll.animateScrollTo(formScroll.maxValue) }
            return
        }
        val target = outletId ?: run {
            error = outletsError ?: issueText.getValue("outlet")
            return
        }
        loading = true
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    if (variantMode) {
                        val product = saveVariantProduct(price, input, target)
                        return@runCatching Triple(product, emptyList<com.anyrent.pos.domain.products.BranchTickChange>(), null as String?)
                    }
                    val files = photos.filterIsInstance<FormPhoto.Local>().map { fileToProductJpegFile(it.file, context.cacheDir) }
                    val fields = ProductsV2Api.ProductFields(
                        name = name.trim(),
                        barcode = barcode.trim().ifBlank { null },
                        categoryId = categoryId,
                        prices = if (showsPrices) {
                            ProductsV2Api.Prices(
                                options = PriceForm.options(price),
                                // #1189: this form sends every option, BLOCK included, so the API replaces the stored table with ours
                                pricingSchemaVersion = PRICING_SCHEMA_VERSION,
                                salePrice = input.salePrice,
                                deposit = input.deposit,
                                // #887: a create sends the typed cost; an update only a typed or cleared one
                                costPrice = MoneyInput.parse(cost).let { typed ->
                                    if (initial == null) typed else ProductCostPrice.toSend(typed, initial.costPrice)
                                },
                            )
                        } else null,
                        outletId = target,
                        quantity = input.quantity,
                        // #1607: the owner's box sends every branch with its own quantity and tick; a branch role sends one row
                        createStock = if (initial == null && isOwner && boxed) BranchListing.createStock(tickRows) else null,
                        // #1607: an edit with the box sends only the branches whose quantity changed
                        editStock = if (initial != null && boxed) BranchListing.stockWrites(tickOriginal, tickRows) else null,
                    )
                    val saved = ProductsV2Api.saveProduct(initial?.id, fields, photos.filterIsInstance<FormPhoto.Remote>().map { it.url }, files).getOrThrow()
                    // #1346: the owner's moved ticks go to PUT /api/products/listing after the product is saved
                    val moved = if (initial != null && isOwner) BranchListing.changes(tickOriginal, tickRows) else emptyList()
                    val applied = mutableListOf<com.anyrent.pos.domain.products.BranchTickChange>()
                    var tickError: String? = null
                    for (change in moved) {
                        val r = ProductsV2Api.setBranchListing(change.outletId, saved.id, change.isListed)
                        if (r.isFailure) { tickError = r.exceptionOrNull()?.message.orEmpty(); break }
                        applied += change
                    }
                    // Read the product again so the list gets the new `isListed`
                    val product = if (applied.isNotEmpty()) com.anyrent.pos.data.ApiClient.get().getProduct(saved.id).getOrNull() ?: saved else saved
                    Triple(product, applied.toList(), tickError)
                }
            }
            loading = false
            result.onSuccess { (product, applied, tickError) ->
                // A retry sends only the ticks that are not saved yet; the quantities are saved (#1607)
                tickOriginal = tickOriginal.mapIndexed { index, row ->
                    val saved = row.copy(stock = tickRows.getOrNull(index)?.stock ?: row.stock)
                    applied.firstOrNull { it.outletId == row.outletId }?.let { saved.copy(listed = it.isListed) } ?: saved
                }
                if (tickError == null) {
                    onSaved(product)
                } else {
                    // The product is saved: the list gets it, the form stays for a retry
                    error = saveFailed + "\n" + tickError
                }
            }.onFailure { error = it.message }
        }
    }

    // #1412: what the guide asks of this form, and where its cursor goes. Only while a run is on: the normal form has no such rules.
    val coachBubble = FirstRunCoachRules.next(FirstRunCoach.run, CoachScreen.PRODUCT_FORM, FirstRunCoach.passed)
    // Read here, not inside SideEffect: only a read in composition brings this function back when a photo is added
    val coachValid = buildSet {
        if (FirstRunCoachRules.photoIsValid(photos.size)) add(CoachBubble.PRODUCT_PHOTO)
        if (ProductFormValidator.isNameValid(name)) add(CoachBubble.PRODUCT_NAME)
        if (FirstRunCoachRules.priceIsValid(MoneyInput.parse(perRental), MoneyInput.parse(perDay))) add(CoachBubble.PRODUCT_PRICE)
    }
    // The barcode fills itself and the quantity starts at 1: neither is something the owner typed
    val coachHasInput = listOf(name, perRental, perDay, sale, deposit, cost).any { it.isNotEmpty() } ||
        photos.isNotEmpty() || categoryId != null || quantity != 1
    SideEffect {
        if (coachBubble != null) {
            FirstRunCoach.formValid = coachValid
            FirstRunCoach.formHasInput = coachHasInput
        }
    }
    val coachFocus = LocalFocusManager.current
    LaunchedEffect(coachBubble) {
        delay(150) // the field is laid out
        when (coachBubble) {
            CoachBubble.PRODUCT_NAME -> runCatching { nameFocus.requestFocus() }
            CoachBubble.PRODUCT_PRICE -> runCatching { priceFocus.requestFocus() }
            CoachBubble.PRODUCT_SAVE -> coachFocus.clearFocus()
            else -> Unit
        }
    }
    DisposableEffect(Unit) { onDispose { FirstRunCoach.formClosed(CoachScreen.PRODUCT_FORM) } }
    CoachScroll(CoachScreen.PRODUCT_FORM, formScroll, formTop)

    // imePadding on the whole screen keeps the save bar above the keyboard (#461)
    Column(Modifier.fillMaxSize().background(Color.White).statusBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.close), modifier = Modifier.size(DS.Icon.Lg)) }
            Text(
                stringResource(if (initial == null) R.string.v2_form_add_title else R.string.v2_form_edit_title),
                fontSize = 20.sp, fontWeight = FontWeight.Bold,
            )
        }
        HorizontalDivider(color = DS.Colors.Border)
        Column(Modifier.weight(1f).onGloballyPositioned { formTop = it.positionInWindow().y }.verticalScroll(formScroll)) {
            // Photos
            LazyRow(
                modifier = Modifier.coachAnchor("product.form.photos"),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                itemsIndexed(photos) { index, photo ->
                    Box(Modifier.size(84.dp).clip(RoundedCornerShape(12.dp)).border(1.dp, V2Colors.Line, RoundedCornerShape(12.dp))) {
                        AsyncImage(
                            model = when (photo) { is FormPhoto.Remote -> photo.url; is FormPhoto.Local -> photo.file },
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize(),
                        )
                        if (index == 0) {
                            Text(
                                stringResource(R.string.v2_form_cover), fontSize = DS.TextSize.Pill, fontWeight = FontWeight.Bold, color = Color.White,
                                modifier = Modifier.align(Alignment.BottomStart).padding(4.dp)
                                    .clip(RoundedCornerShape(4.dp)).background(DS.Colors.Text.copy(alpha = 0.7f)).padding(horizontal = 4.dp, vertical = 1.dp),
                            )
                        }
                        IconButton(onClick = { photos.removeAt(index) }, modifier = Modifier.align(Alignment.TopEnd).size(44.dp)) {
                            Icon(Icons.Filled.Cancel, contentDescription = stringResource(R.string.v2_form_remove_photo), tint = Color.White)
                        }
                    }
                }
                if (photos.size < ProductFormValidator.MAX_PHOTOS) {
                    item {
                        Column(
                            Modifier.size(84.dp).clip(RoundedCornerShape(12.dp)).background(V2Colors.Section)
                                .border(1.5.dp, Color(0xFF94A3B8), RoundedCornerShape(12.dp))
                                .clickable { picker.launch("image/*") },
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Icon(Icons.Outlined.PhotoCamera, contentDescription = null, tint = DS.Colors.Primary, modifier = Modifier.size(DS.Icon.Lg))
                            Text(stringResource(R.string.v2_form_add_photo), fontSize = DS.TextSize.Pill, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary)
                        }
                    }
                }
            }
            Text(
                stringResource(R.string.v2_form_photos_hint, ProductFormValidator.MAX_PHOTOS),
                fontSize = DS.TextSize.Pill, color = DS.Colors.TextMuted, modifier = Modifier.padding(horizontal = 16.dp),
            )

            FormField(stringResource(R.string.v2_form_name), required = true, value = name, onChange = { name = it },
                placeholder = stringResource(R.string.v2_form_name_placeholder), fieldTag = "product.form.name",
                modifier = Modifier.coachAnchor("product.form.nameRow"), focusRequester = nameFocus)
            Row(
                Modifier.fillMaxWidth().clickable { showCategories = true }.heightIn(min = 52.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(stringResource(R.string.v2_form_category), fontSize = DS.TextSize.Body, modifier = Modifier.weight(1f))
                Text(categoryName ?: stringResource(R.string.v2_form_choose), fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted)
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(16.dp))
            }
            HorizontalDivider(color = DS.Colors.Divider)
            // #1305: with loại each one has its own barcode (its screen); the main product has none
            if (!variantMode && initialGroup == null) FormField(
                stringResource(R.string.v2_form_barcode), value = barcode,
                onChange = { barcode = it; barcodeWarning = null },
                placeholder = stringResource(R.string.v2_form_barcode_placeholder),
                onDone = { checkBarcode(barcode.trim()) },
                trailing = {
                    Row {
                        IconButton(onClick = {
                            barcode = ProductBarcode.generate()
                            barcodeWarning = null
                        }) {
                            Icon(
                                Icons.Filled.Refresh,
                                contentDescription = stringResource(R.string.v2_form_regenerate_barcode),
                                modifier = Modifier.size(DS.Icon.Md),
                            )
                        }
                        IconButton(onClick = { showScan = true }) {
                            Icon(AppIcons.Barcode, contentDescription = stringResource(R.string.camera_scan), modifier = Modifier.size(DS.Icon.Md))
                        }
                    }
                },
            )
            barcodeWarning?.let { Text(it, fontSize = DS.TextSize.Secondary, color = V2Colors.Danger, modifier = Modifier.padding(horizontal = 16.dp)) }

            if (showsPrices) {
                SectionBand(stringResource(R.string.v2_form_prices))
                // #1412: the price bubble lights the two together
                Column(Modifier.fillMaxWidth().coachAnchor("product.form.prices")) {
                    FormField(stringResource(R.string.v2_form_per_rental), value = perRental, onChange = { perRental = MoneyInput.display(MoneyInput.parse(it)) },
                        fieldTag = "product.form.perRental", placeholder = "0", numeric = true, modifier = Modifier.fillMaxWidth(), unit = stringResource(R.string.v2_form_unit_per_rental, ShopMoney.symbol()), focusRequester = priceFocus)
                    FormField(stringResource(R.string.v2_form_per_day), value = perDay, onChange = { perDay = MoneyInput.display(MoneyInput.parse(it)) },
                        fieldTag = "product.form.perDay", placeholder = "0", numeric = true, modifier = Modifier.fillMaxWidth(), unit = stringResource(R.string.v2_form_unit_per_day, ShopMoney.symbol()))
                }
                // #1305: the group route has no day-block table: a main product keeps the one it has
                if (initialGroup == null) Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(stringResource(R.string.v2_form_per_block), fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold)
                    val res = LocalContext.current.resources
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 52.dp)
                            .border(1.dp, Color(0xFFCBD5E1), RoundedCornerShape(10.dp))
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { showBlockScreen = true }.semantics { contentDescription = "block.summary" }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            val table = block
                            if (table != null) {
                                Text(BlockText.rowSummary(res, table), fontSize = DS.TextSize.Input, fontWeight = FontWeight.Bold)
                                Text(BlockText.rangeSummary(res, table), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
                            } else {
                                Text(stringResource(R.string.v2_form_block_not_set), fontSize = DS.TextSize.Input, color = DS.Colors.TextMuted)
                            }
                        }
                        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(20.dp))
                    }
                }
                Row {
                    FormField(stringResource(R.string.v2_form_sale_price), value = sale, onChange = { sale = MoneyInput.display(MoneyInput.parse(it)) },
                        placeholder = stringResource(R.string.v2_form_not_for_sale), numeric = true, modifier = Modifier.weight(1f), end = 6.dp)
                    FormField(stringResource(R.string.v2_form_deposit), value = deposit, onChange = { deposit = MoneyInput.display(MoneyInput.parse(it)) },
                        placeholder = "0", numeric = true, modifier = Modifier.weight(1f), start = 6.dp)
                }
                FormField(stringResource(R.string.v2_form_cost_price), value = cost, onChange = { cost = MoneyInput.display(MoneyInput.parse(it)) },
                    placeholder = stringResource(R.string.v2_form_cost_placeholder), numeric = true, modifier = Modifier.fillMaxWidth())
            }

            if (variantMode) {
                // #1305 rule 21: locked quantity = the sum, one row per loại, "+ Thêm loại"
                VariantsFormBlock(
                    drafts = drafts,
                    // #1840: the branch in use, as the − / + edit it (iOS shows the same); null only before the branch is known
                    outletId = outletId,
                    nameEditableId = convertingId,
                    showNote = ProductVariants.showsFirstVariantNote(convertingId != null && (counts?.total ?: 0) > 0, drafts),
                    issue = variantIssue,
                    onName = { i, text ->
                        drafts = drafts.toMutableList().also { it[i] = it[i].copy(name = text) }
                        variantIssue = null
                    },
                    onQuantity = { i, units -> drafts = drafts.toMutableList().also { it[i] = ProductVariants.withQuantity(it[i], stockKey, units) } },
                    onRemove = { i -> drafts = drafts.toMutableList().also { it.removeAt(i) }; variantIssue = null },
                    onOpen = { i -> openVariant = i },
                    onAdd = ::addVariant,
                )
            } else if (tickRows.isEmpty()) {
                SectionBand(stringResource(R.string.v2_form_stock))
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.v2_form_quantity), fontSize = DS.TextSize.Body)
                        counts?.let { Text(stringResource(R.string.v2_form_stock_note, it.rented, it.free), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted) }
                    }
                    V2Stepper(value = quantity, onChange = { quantity = it }, minimum = 0)
                }
            } else {
                // #1607 "Tồn và hiện ở chi nhánh": a tick and a quantity per branch (iOS renderStockSection)
                SectionBand(stringResource(R.string.products_listing_box_title)) {
                    Text(
                        stringResource(R.string.products_listing_total, BranchListing.total(tickRows)),
                        fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
                        modifier = Modifier.testTag("product.form.stock.total"),
                    )
                }
                if (isOwner) {
                    Text(
                        stringResource(R.string.products_listing_tip),
                        fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 2.dp),
                    )
                }
                if (showsBranchError) {
                    Text(
                        stringResource(R.string.products_listing_need_one),
                        fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.Bold, color = BRANCH_ERROR,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 2.dp).fillMaxWidth()
                            .border(1.dp, BRANCH_ERROR, RoundedCornerShape(8.dp))
                            .background(BRANCH_ERROR.copy(alpha = 0.06f), RoundedCornerShape(8.dp))
                            .padding(horizontal = 10.dp, vertical = 8.dp)
                            .testTag("product.form.listing.error"),
                    )
                }
                tickRows.forEachIndexed { index, row ->
                    BranchStockRowView(
                        row = row,
                        manyRows = tickRows.size > 1,
                        isNew = initial == null,
                        isCurrent = row.outletId == CurrentOutlet.id,
                        enabled = isOwner,
                        error = showsBranchError,
                        onToggle = {
                            tickRows = tickRows.toMutableList().also { it[index] = row.copy(listed = !row.listed) }
                            if (!BranchListing.needsBranch(tickRows)) showsBranchError = false
                        },
                        onQuantity = { value -> tickRows = tickRows.toMutableList().also { it[index] = it[index].copy(stock = value) } },
                    )
                    BranchListing.reminder(row)?.let { reminder ->
                        Text(
                            stringResource(reminder.stringRes, *reminder.args.toTypedArray()),
                            fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                            modifier = Modifier.padding(start = 50.dp, end = 16.dp, top = 0.dp, bottom = 8.dp).testTag("product.form.listing.reminder"),
                        )
                    }
                }
                if (!isOwner) {
                    Text(
                        stringResource(R.string.products_listing_owner_only),
                        fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 0.dp, bottom = 8.dp),
                    )
                }
            }
            // #1305 rule 21: below Số lượng, "+ Thêm loại" (first one of this product)
            if (canVariants && !variantMode) AddVariantButton(::addVariant)
            androidx.compose.foundation.layout.Spacer(Modifier.height(24.dp))
        }
        HorizontalDivider(color = DS.Colors.Border)
        Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp)) {
            AppPrimaryButton(
                stringResource(if (initial == null) R.string.v2_form_save else R.string.v2_form_save_changes),
                onClick = ::save, enabled = !loading, loading = loading, modifier = Modifier.fillMaxWidth().coachAnchor("product.form.save"),
            )
        }
    }

    // #632: the category screen in pick mode (search, + add, ⋯ rename / delete by role); a tap picks and comes back
    if (showCategories) {
        CategoryManageScreen(
            onDismiss = { showCategories = false },
            onChanged = { fresh ->
                categories = fresh
                val chosen = fresh.firstOrNull { it.id == categoryId }
                if (categoryId != null && chosen == null) categoryId = null
                if (chosen != null) categoryName = chosen.name else if (categoryId == null) categoryName = null
            },
            selectedId = categoryId,
            onPick = { picked ->
                if (picked != null && categories.none { it.id == picked.id }) categories = categories + picked
                categoryId = picked?.id
                categoryName = picked?.name
            },
        )
    }
    if (showScan) {
        AppFormSheet(onDismiss = { showScan = false }, nested = true) {
            CameraBarcodeScreen(
                mode = BarcodeMode.CODE,
                onBack = { showScan = false },
                onCode = { code ->
                    barcode = code
                    barcodeWarning = null
                    checkBarcode(code)
                },
                embeddedInSheet = true,
            )
        }
    }
    if (showBlockScreen) {
        AppFormSheet(onDismiss = { showBlockScreen = false }, fullScreen = true, nested = true) {
            BlockPriceScreen(
                initial = block,
                currentProductId = initial?.id,
                onSave = { table -> block = PriceForm.saveBlock(priceState(), table).block; showBlockScreen = false },
                onTurnOff = { block = PriceForm.turnOffBlock(priceState()).block; showBlockScreen = false },
                onClose = { showBlockScreen = false },
            )
        }
    }
    openVariant?.let { index ->
        val draft = drafts.getOrNull(index)
        if (draft != null) {
            val savedCount = drafts.count { it.isSaved }
            AppFormSheet(onDismiss = { openVariant = null }, fullScreen = true, nested = true) {
                VariantScreen(
                    draft = draft,
                    nameEditable = !draft.isSaved || draft.id == convertingId,
                    otherNames = ProductVariants.othersOf(drafts, index),
                    outletId = outletId,
                    branches = if (isOwner && CurrentOutlet.outlets.size > 1) CurrentOutlet.outlets.map { it.id to it.name } else emptyList(),
                    canSetPrice = showsPrices,
                    // A saved loại of a main product goes at once (after a confirm); the last one goes with the main product
                    canDelete = draft.isSaved && draft.id != convertingId && initialGroup != null && savedCount > 1 && ProductAccess.canDelete(PermissionManager.role),
                    onDone = { edited ->
                        drafts = drafts.toMutableList().also { it[index] = edited }
                        variantIssue = null
                        openVariant = null
                    },
                    onDelete = {
                        val id = draft.id ?: return@VariantScreen
                        scope.launch {
                            val result = withContext(Dispatchers.IO) { runCatching { com.anyrent.pos.data.ApiClient.get().authedDelete("/api/products/$id") } }
                            result.onSuccess {
                                // The main product now starts at the next loại: the screen behind reads it again
                                val next = drafts.first { it.isSaved && it.id != id }.id as Int
                                val product = withContext(Dispatchers.IO) { com.anyrent.pos.data.ApiClient.get().getProduct(next) }
                                openVariant = null
                                product.onSuccess { onSaved(it) }.onFailure { error = it.message }
                            }.onFailure { error = it.message }
                        }
                    },
                    onClose = { openVariant = null },
                )
            }
        }
    }
    error?.let { message -> AppAlertError(message = message, onDismiss = { error = null }) }
}

/**
 * Lines of the "Hiện ở chi nhánh" box (iOS `makeTickRows`). Owner: every active branch of the shop. Branch role: its own
 * branch, only when the product has rows at two or more branches (it cannot count the shop's branches).
 */
private fun makeTickRows(product: Product?, isOwner: Boolean): List<BranchTickRow> {
    val role = PermissionManager.role
    if (isOwner) {
        val outlets = CurrentOutlet.outlets.map { BranchOutlet(it.id, it.name, it.isDefault) }
        if (!BranchListing.showsTick(role, outlets.size, 0)) return emptyList()
        return BranchListing.rows(outlets, product, CurrentOutlet.id)
    }
    val own = CurrentOutlet.id ?: return emptyList()
    if (product == null || !BranchListing.showsTick(role, 0, product.outletStock.size)) return emptyList()
    return BranchListing.rows(listOf(BranchOutlet(own, CurrentOutlet.name.orEmpty(), isDefault = false)), product, null)
}

/** #1607 (#1603): the red of "Chọn ít nhất 1 chi nhánh để hiện sản phẩm" (iOS V2.danger) */
private val BRANCH_ERROR = Color(0xFFB91C1C)

/** #1607: one branch of the box: the tick (owner only) with the name and a caption, then the branch's own quantity */
@Composable
private fun BranchStockRowView(
    row: BranchTickRow,
    manyRows: Boolean,
    isNew: Boolean,
    isCurrent: Boolean,
    enabled: Boolean,
    error: Boolean,
    onToggle: () -> Unit,
    onQuantity: (Int) -> Unit,
) {
    val title = if (row.isDefault && manyRows) stringResource(R.string.products_listing_branch_main, row.name) else row.name
    val caption = when {
        !isNew -> stringResource(R.string.v2_form_stock_note, row.renting, (row.stock - row.renting).coerceAtLeast(0))
        isCurrent -> stringResource(R.string.products_listing_current)
        else -> ""
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            Modifier.weight(1f).heightIn(min = 48.dp)
                .alpha(if (enabled) 1f else 0.5f)
                .clickable(enabled = enabled, role = Role.Checkbox, onClick = onToggle)
                .semantics { contentDescription = "product.form.listing.${row.outletId}" },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Checkbox(
                checked = row.listed, onCheckedChange = null, enabled = enabled,
                colors = if (error && !row.listed) CheckboxDefaults.colors(uncheckedColor = BRANCH_ERROR) else CheckboxDefaults.colors(),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, fontSize = DS.TextSize.Body, fontWeight = if (row.listed) FontWeight.Bold else FontWeight.Normal)
                if (caption.isNotEmpty()) Text(
                    caption, fontSize = DS.TextSize.Secondary,
                    fontWeight = if (isNew) FontWeight.Bold else FontWeight.Normal,
                    color = if (isNew) DS.Colors.Primary else DS.Colors.TextMuted,
                )
            }
        }
        Box(Modifier.semantics { contentDescription = "product.form.stock.${row.outletId}" }) {
            V2Stepper(value = row.stock, onChange = onQuantity, minimum = row.renting, compact = true)
        }
    }
}

@Composable
internal fun FormField(
    title: String,
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    numeric: Boolean = false,
    unit: String? = null,
    label: Boolean = true,
    description: String = title,
    start: androidx.compose.ui.unit.Dp = 16.dp,
    end: androidx.compose.ui.unit.Dp = 16.dp,
    onDone: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    /** #1393: the input's test tag */
    fieldTag: String? = null,
    /** #1412: the guide moves the cursor here */
    focusRequester: FocusRequester? = null,
) {
    var hadFocus by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    Column(modifier.padding(start = start, end = end, top = 8.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label) Text(
            buildAnnotatedString {
                append(title)
                if (required) withStyle(SpanStyle(color = V2Colors.Danger)) { append(" *") }
            },
            fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold,
        )
        Row(
            Modifier.fillMaxWidth().height(48.dp).border(1.dp, V2Colors.Border, RoundedCornerShape(12.dp)).padding(start = 12.dp, end = if (trailing == null) 12.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f)) {
                if (value.isEmpty()) Text(placeholder, fontSize = DS.TextSize.Input, color = Color(0xFF94A3B8))
                val fieldModifier = Modifier.fillMaxWidth().semantics { contentDescription = description }
                    .then(if (fieldTag != null) Modifier.testTag(fieldTag) else Modifier)
                    .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                    .onFocusChanged { focus ->
                        if (focus.isFocused) {
                            hadFocus = true
                        } else if (hadFocus) {
                            hadFocus = false
                            onDone?.invoke()
                        }
                    }
                if (numeric) {
                    // Grouping dots are re-inserted on each key, so the cursor stays at the end
                    BasicTextField(
                        value = TextFieldValue(value, selection = TextRange(value.length)),
                        onValueChange = { onChange(it.text) },
                        singleLine = true,
                        textStyle = TextStyle(fontSize = DS.TextSize.Input, color = DS.Colors.Text),
                        // Done closes the pad, like "Xong" on iOS (#461)
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { focusManager.clearFocus() }),
                        modifier = fieldModifier,
                    )
                } else {
                    BasicTextField(
                        value = value,
                        onValueChange = onChange,
                        singleLine = true,
                        textStyle = TextStyle(fontSize = DS.TextSize.Input, color = DS.Colors.Text),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
                        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { onDone?.invoke() }),
                        modifier = fieldModifier,
                    )
                }
            }
            unit?.let { Text(it, fontSize = DS.TextSize.Body, color = DS.Colors.TextMuted) }
            trailing?.invoke()
        }
    }
}
