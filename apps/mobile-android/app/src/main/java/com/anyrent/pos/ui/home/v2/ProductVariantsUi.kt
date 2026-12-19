package com.anyrent.pos.ui.home.v2

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.anyrent.pos.AnyRentApp
import com.anyrent.pos.R
import com.anyrent.pos.data.CartStore
import com.anyrent.pos.data.SessionStore
import com.anyrent.pos.data.model.Product
import com.anyrent.pos.domain.availability.AvailabilityRequest
import com.anyrent.pos.domain.products.MoneyInput
import com.anyrent.pos.domain.products.ProductBarcode
import com.anyrent.pos.domain.products.ProductVariants
import com.anyrent.pos.domain.products.ProductVariants.NameIssue
import com.anyrent.pos.domain.products.ProductVariants.VariantDraft
import com.anyrent.pos.domain.products.QuantityEntry
import com.anyrent.pos.domain.ShopTime
import com.anyrent.pos.ui.common.AppAlertConfirm
import com.anyrent.pos.ui.common.AppFormSheet
import com.anyrent.pos.ui.common.AppIcons
import com.anyrent.pos.ui.common.AppPrimaryButton
import com.anyrent.pos.ui.common.AppSheetHeader
import com.anyrent.pos.ui.home.BarcodeMode
import com.anyrent.pos.ui.home.CameraBarcodeScreen
import com.anyrent.pos.ui.theme.DS
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/*
 * #1305 sản phẩm con (loại), Android part. iOS is the reference. Three pieces:
 * - [VariantPickerSheet]: "Chọn loại" when "+" is tapped on a main product (rule 18);
 * - [VariantsFormBlock] and [VariantScreen]: the "Sản phẩm con" block of the product form and one loại's screen (rules 21, 22);
 * - the detail section lives in ProductDetailScreen.
 */

private fun nameIssueText(issue: NameIssue, resources: android.content.res.Resources): String = resources.getString(
    when (issue) {
        NameIssue.REQUIRED -> R.string.variants_error_name_required
        NameIssue.TOO_LONG -> R.string.variants_error_name_too_long
        NameIssue.DUPLICATE -> R.string.variants_error_name_duplicate
    },
)

// ---------------------------------------------------------------------------------------------
// "Chọn loại" (rule 18)
// ---------------------------------------------------------------------------------------------

/**
 * The sheet a "+" on a main product opens: each loại with its free count for the cart's days and − / +, "Thêm vào giỏ · N món".
 * The days are the cart's (pickup to return of a rental with dates chosen), else today. A loại with nothing free is dimmed unless
 * the shop lets orders overlap (#518).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun VariantPickerSheet(product: Product, onDismiss: () -> Unit) {
    val variants = ProductVariants.variantsOf(product)
    val app = LocalContext.current.applicationContext as AnyRentApp
    val allowOverlap by SessionStore.allowOverlappingOrdersFlow.collectAsState()
    val orderType by CartStore.orderType.collectAsState()
    val datesChosen by CartStore.datesChosen.collectAsState()
    val pickup by CartStore.pickupDate.collectAsState()
    val returnDate by CartStore.returnDate.collectAsState()
    val isSale = orderType == "SALE"
    val today = ShopTime.today()
    val from = if (!isSale && datesChosen) pickup else today
    val to = if (!isSale && datesChosen) returnDate else today
    // null while unknown (not read yet, or the read failed): then nothing stops a + (the order screen checks again)
    val free = remember { mutableStateMapOf<Int, Int>() }
    val picked = remember { mutableStateMapOf<Int, Int>() }
    LaunchedEffect(product.id, from, to) {
        val result = runCatching {
            withContext(Dispatchers.IO) {
                app.container.availabilityRepository.checkBatchAvailability(
                    requests = variants.map { AvailabilityRequest(it.id, 1) },
                    startDate = from,
                    endDate = to,
                )
            }
        }.getOrNull()
        result?.forEach { (id, a) -> free[id] = a.effectivelyAvailable.coerceAtLeast(0) }
    }
    val units = ProductVariants.pickedUnits(picked)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color.White,
        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
        tonalElevation = 0.dp,
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().testTag("variants.picker")) {
            AppSheetHeader(stringResource(R.string.variants_choose))
            Text(
                ProductVariants.displayName(product), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                modifier = Modifier.padding(horizontal = 16.dp).padding(bottom = 6.dp),
            )
            HorizontalDivider(color = DS.Colors.Divider)
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                variants.forEach { variant ->
                    val left = free[variant.id]
                    val dimmed = ProductVariants.isDimmed(left, allowOverlap)
                    val count = picked[variant.id] ?: 0
                    val max = if (!allowOverlap && left != null) left else QuantityEntry.maximum
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 8.dp).alpha(if (dimmed) 0.45f else 1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(ProductVariants.variantLabel(variant), fontSize = DS.TextSize.Name, fontWeight = FontWeight.Medium, color = DS.Colors.Text, maxLines = 2)
                            if (left != null) {
                                Text(
                                    stringResource(if (left > 0) R.string.variants_free else R.string.variants_out, left),
                                    fontSize = 13.sp,
                                    color = when {
                                        left <= 0 -> V2Colors.Danger
                                        left == 1 -> V2Colors.Warn
                                        else -> V2Colors.Ok
                                    },
                                )
                            }
                        }
                        if (!dimmed) {
                            Box(Modifier.testTag("variants.picker.stepper.${variant.id}")) {
                                V2Stepper(value = count, onChange = { picked[variant.id] = it.coerceAtMost(max).coerceAtLeast(0) }, minimum = 0)
                            }
                        }
                    }
                    HorizontalDivider(color = DS.Colors.Divider)
                }
            }
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
                AppPrimaryButton(
                    stringResource(R.string.variants_add_to_cart, units),
                    onClick = {
                        ProductVariants.picks(variants, picked).forEach { (variant, qty) -> CartStore.addProduct(variant, qty) }
                        onDismiss()
                    },
                    enabled = units > 0,
                    modifier = Modifier.testTag("variants.picker.add"),
                )
            }
        }
    }
}


// ---------------------------------------------------------------------------------------------
// The form's "Sản phẩm con" block (rule 21)
// ---------------------------------------------------------------------------------------------

/**
 * "Số lượng" locked to the sum, one row per loại (name, − / +, ›, ✕ for an unsaved one), "+ Thêm loại", and the first-loại note.
 * [nameEditableId] is the product id whose name is still free to type (a plain product that is becoming the first loại).
 */
@Composable
internal fun VariantsFormBlock(
    drafts: List<VariantDraft>,
    outletId: Int?,
    nameEditableId: Int?,
    showNote: Boolean,
    issue: Pair<Int, NameIssue>?,
    onName: (Int, String) -> Unit,
    onQuantity: (Int, Int) -> Unit,
    onRemove: (Int) -> Unit,
    onOpen: (Int) -> Unit,
    onAdd: () -> Unit,
    focusLastName: Int = 0,
) {
    val resources = LocalContext.current.resources
    SectionBand(stringResource(R.string.variants_title))
    // Main quantity: locked, the sum of the loại (spec rule 7)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.v2_form_quantity), fontSize = DS.TextSize.Body)
            Text(stringResource(R.string.variants_main_locked), fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted)
        }
        Text(
            ProductVariants.mainQuantity(drafts, outletId).toString(),
            fontSize = DS.TextSize.Name, fontWeight = FontWeight.Bold, color = DS.Colors.Text,
            modifier = Modifier.testTag("variants.form.total"),
        )
    }
    HorizontalDivider(color = DS.Colors.Divider)
    if (showNote) {
        Text(
            stringResource(R.string.variants_first_note),
            fontSize = DS.TextSize.Secondary, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
                .clip(RoundedCornerShape(8.dp)).background(Color(0xFFEFF4FF)).padding(horizontal = 12.dp, vertical = 10.dp)
                .testTag("variants.form.note"),
        )
    }
    drafts.forEachIndexed { index, draft ->
        val nameEditable = !draft.isSaved || draft.id == nameEditableId
        val rowIssue = issue?.takeIf { it.first == index }?.second
        Column(Modifier.fillMaxWidth().testTag("variants.form.row.$index")) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = if (draft.isSaved) 16.dp else 4.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (!draft.isSaved) {
                    IconButton(onClick = { onRemove(index) }, modifier = Modifier.size(40.dp)) {
                        Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.variants_remove_row), modifier = Modifier.size(DS.Icon.Sm), tint = DS.Colors.TextMuted)
                    }
                }
                if (nameEditable) {
                    Box(
                        Modifier.weight(1f).height(44.dp)
                            .border(1.dp, if (rowIssue != null) V2Colors.Danger else V2Colors.Border, RoundedCornerShape(10.dp))
                            .padding(horizontal = 10.dp),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        if (draft.name.isEmpty()) Text(stringResource(R.string.variants_name_label), fontSize = DS.TextSize.Input, color = Color(0xFF94A3B8), maxLines = 1)
                        val label = stringResource(R.string.variants_name_label)
                        BasicTextField(
                            value = draft.name,
                            onValueChange = { onName(index, it.take(ProductVariants.NAME_MAX + 10)) },
                            singleLine = true,
                            textStyle = TextStyle(fontSize = DS.TextSize.Input, color = DS.Colors.Text),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, imeAction = ImeAction.Next),
                            modifier = Modifier.fillMaxWidth().semantics { contentDescription = label }.testTag("variants.form.name.$index"),
                        )
                    }
                } else {
                    Text(draft.name, fontSize = DS.TextSize.Body, fontWeight = FontWeight.Medium, color = DS.Colors.Text, maxLines = 2, modifier = Modifier.weight(1f).heightIn(min = 44.dp).clickable { onOpen(index) }.wrapContentHeight(Alignment.CenterVertically))
                }
                Box(Modifier.testTag("variants.form.stepper.$index")) {
                    V2Stepper(
                        value = ProductVariants.quantityAt(draft, outletId),
                        onChange = { onQuantity(index, it) },
                        minimum = draft.renting.coerceAtMost(ProductVariants.quantityAt(draft, outletId)),
                        compact = true,
                    )
                }
                val open = stringResource(R.string.variants_open_row, draft.name.ifBlank { stringResource(R.string.variants_new) })
                Box(
                    Modifier.size(40.dp).clickable { onOpen(index) }.semantics { contentDescription = open; role = Role.Button }.testTag("variants.form.open.$index"),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(DS.Icon.Sm))
                }
            }
            if (rowIssue != null) {
                Text(
                    nameIssueText(rowIssue, resources), fontSize = DS.TextSize.Secondary, color = V2Colors.Danger,
                    modifier = Modifier.padding(start = 16.dp, bottom = 6.dp),
                )
            }
            HorizontalDivider(color = DS.Colors.Divider)
        }
    }
    if (ProductVariants.canAddMore(drafts)) {
        AddVariantButton(onAdd)
    }
}

/** "+ Thêm loại" */
@Composable
internal fun AddVariantButton(onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = onClick).padding(horizontal = 16.dp).testTag("variants.form.add"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(stringResource(R.string.variants_add), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Primary)
    }
}

// ---------------------------------------------------------------------------------------------
// One loại (rule 22)
// ---------------------------------------------------------------------------------------------

/**
 * One loại's screen: name, quantity (one stepper, or one per branch for an owner of several), barcode (edit, regenerate or
 * scan), "Giá riêng" with its price (not for roles without prices), "Xoá loại". "Xong" hands the edited row back; the product
 * form saves it with the rest. Only "Xoá loại" acts at once (after a confirm).
 */
@Composable
internal fun VariantScreen(
    draft: VariantDraft,
    nameEditable: Boolean,
    otherNames: List<String>,
    outletId: Int?,
    /** (outlet id, name) of each branch when the owner has several; empty = one stepper at [outletId] */
    branches: List<Pair<Int, String>>,
    canSetPrice: Boolean,
    canDelete: Boolean,
    onDone: (VariantDraft) -> Unit,
    onDelete: () -> Unit,
    onClose: () -> Unit,
) {
    val resources = LocalContext.current.resources
    var name by remember { mutableStateOf(draft.name) }
    var stock by remember { mutableStateOf(draft.stock) }
    var barcode by remember { mutableStateOf(draft.barcode.orEmpty()) }
    var ownPrice by remember { mutableStateOf(draft.ownPrice) }
    var price by remember { mutableStateOf(MoneyInput.display(draft.price)) }
    var showScan by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var showIssue by remember { mutableStateOf(false) }
    val issue = if (nameEditable) ProductVariants.nameIssue(name, otherNames) else null
    Column(Modifier.fillMaxSize().background(Color.White).statusBarsPadding().imePadding().testTag("variants.screen")) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onClose) { Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.close), modifier = Modifier.size(DS.Icon.Lg)) }
            Text(
                name.trim().ifEmpty { stringResource(R.string.variants_new) },
                fontSize = 20.sp, fontWeight = FontWeight.Bold, maxLines = 1,
            )
        }
        HorizontalDivider(color = DS.Colors.Border)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            if (nameEditable) {
                FormField(
                    stringResource(R.string.variants_name_label), required = true, value = name,
                    onChange = { name = it.take(ProductVariants.NAME_MAX + 10); showIssue = true },
                    placeholder = stringResource(R.string.variants_name_placeholder), fieldTag = "variants.screen.name",
                )
                if (showIssue && issue != null) {
                    Text(nameIssueText(issue, resources), fontSize = DS.TextSize.Secondary, color = V2Colors.Danger, modifier = Modifier.padding(horizontal = 16.dp))
                }
            } else {
                Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.variants_name_label), fontSize = DS.TextSize.Body, modifier = Modifier.weight(1f))
                    Text(draft.name, fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = DS.Colors.Text)
                }
                HorizontalDivider(color = DS.Colors.Divider)
            }

            SectionBand(stringResource(R.string.v2_form_stock))
            if (branches.size > 1) {
                branches.forEach { (id, branchName) ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(branchName, fontSize = DS.TextSize.Body, modifier = Modifier.weight(1f))
                        V2Stepper(value = stock[id] ?: 0, onChange = { stock = stock + (id to it) }, minimum = 0, compact = true)
                    }
                }
            } else {
                val at = outletId ?: branches.firstOrNull()?.first
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.v2_form_quantity), fontSize = DS.TextSize.Body)
                        if (draft.isSaved) {
                            val units = at?.let { stock[it] } ?: draft.total
                            Text(
                                stringResource(R.string.v2_form_stock_note, draft.renting, (units - draft.renting).coerceAtLeast(0)),
                                fontSize = DS.TextSize.Secondary, color = DS.Colors.TextMuted,
                            )
                        }
                    }
                    V2Stepper(
                        value = if (at != null) stock[at] ?: 0 else draft.total,
                        onChange = { v -> if (at != null) stock = stock + (at to v) },
                        minimum = 0,
                    )
                }
            }

            FormField(
                stringResource(R.string.v2_form_barcode), value = barcode, onChange = { barcode = it },
                placeholder = stringResource(R.string.v2_form_barcode_placeholder), fieldTag = "variants.screen.barcode",
                trailing = {
                    Row {
                        IconButton(onClick = { barcode = ProductBarcode.generate() }) {
                            Icon(Icons.Filled.Refresh, contentDescription = stringResource(R.string.v2_form_regenerate_barcode), modifier = Modifier.size(DS.Icon.Md))
                        }
                        IconButton(onClick = { showScan = true }) {
                            Icon(AppIcons.Barcode, contentDescription = stringResource(R.string.camera_scan), modifier = Modifier.size(DS.Icon.Md))
                        }
                    }
                },
            )

            if (canSetPrice) {
                SectionBand(stringResource(R.string.v2_form_prices))
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.variants_own_price), fontSize = DS.TextSize.Body, modifier = Modifier.weight(1f))
                    Switch(checked = ownPrice, onCheckedChange = { ownPrice = it }, modifier = Modifier.testTag("variants.screen.ownPrice"))
                }
                if (ownPrice) {
                    FormField(
                        stringResource(R.string.variants_price_hint), value = price, onChange = { price = MoneyInput.display(MoneyInput.parse(it)) },
                        placeholder = "0", numeric = true, fieldTag = "variants.screen.price",
                        unit = stringResource(R.string.v2_form_unit_per_rental, com.anyrent.pos.domain.money.ShopMoney.symbol()),
                    )
                }
            }

            if (canDelete) {
                Spacer(Modifier.height(16.dp))
                Text(
                    stringResource(R.string.variants_delete), fontSize = DS.TextSize.Body, fontWeight = FontWeight.SemiBold, color = V2Colors.Danger,
                    modifier = Modifier.fillMaxWidth().clickable { confirmDelete = true }.heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 14.dp)
                        .semantics { role = Role.Button }.testTag("variants.screen.delete"),
                )
            }
            Spacer(Modifier.height(24.dp))
        }
        HorizontalDivider(color = DS.Colors.Border)
        Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp)) {
            AppPrimaryButton(
                stringResource(R.string.variants_done),
                onClick = {
                    if (issue != null) {
                        showIssue = true
                    } else {
                        onDone(
                            draft.copy(
                                name = name.trim(), stock = stock, barcode = barcode.trim().ifBlank { null },
                                ownPrice = canSetPrice && ownPrice, price = if (canSetPrice && ownPrice) MoneyInput.parse(price) else draft.price,
                            ),
                        )
                    }
                },
                modifier = Modifier.testTag("variants.screen.done"),
            )
        }
    }
    if (showScan) {
        AppFormSheet(onDismiss = { showScan = false }, nested = true) {
            CameraBarcodeScreen(
                mode = BarcodeMode.CODE,
                onBack = { showScan = false },
                onCode = { barcode = it },
                embeddedInSheet = true,
            )
        }
    }
    if (confirmDelete) {
        AppAlertConfirm(
            title = stringResource(R.string.variants_delete_confirm_title, draft.name),
            message = stringResource(R.string.variants_delete_confirm_message),
            confirmLabel = stringResource(R.string.variants_delete),
            destructive = true,
            onConfirm = {
                confirmDelete = false
                onDelete()
            },
            onDismiss = { confirmDelete = false },
        )
    }
}

