//
//  ProductFormViewController.swift
//  POS ADBD
//
//  Redesigned add / edit product (#373, flag `newProducts`, boards SP-tao, SP-sua): photos (first is the cover),
//  name, category, barcode with scan, prices (not for OUTLET_STAFF), deposit, quantity.
//

import UIKit
import SnapKit
import QRCodeReader
import AVFoundation
import AudioToolbox
import IQKeyboardManagerSwift

final class ProductFormViewController: BaseViewControler {
    private enum Photo {
        case remote(String)
        case local(UIImage)
    }

    private let product: Product?
    var onSaved: ((Product) -> Void)?

    private let showsPrices = ProductAccess.showsPriceFields(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions)
    private var photos: [Photo] = []
    private var categories: [Category] = []
    private var categoryId: Int?
    private var merchantOutlets: [(id: Int, isDefault: Bool)] = []
    /// #1249 (mockup v179): Theo lần, Theo mỗi ngày and Theo block ngày (the table, set up on its own screen) all exist
    /// together and are all sent when filled; no radio, no "mặc định tính" switch.
    private var priceDraft = ProductPriceDraft()
    private let perDayField = UITextField()
    private let blockSummaryTitle = V2.label(size: DS.TextSize.input, weight: .bold)
    private let blockSummaryRange = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted)
    private var blockRowView: UIView?
    private let blockNotSet = V2.label("products.form.block.notSet".localized(), size: DS.TextSize.input, color: DS.Color.textMuted)
    private var keyboardManagerWasEnabled = true

    private let scroll = UIScrollView()
    private let form = UIStackView()
    private let photoStrip = UIStackView()
    private let nameField = UITextField()
    private let categoryRow = V2ValueRow(title: "products.form.category".localized())
    private let barcodeField = UITextField()
    private let barcodeWarning = V2.label(size: DS.TextSize.secondary, color: V2.danger, lines: 0)
    private let perRentalField = UITextField()
    private let saleField = UITextField()
    private let depositField = UITextField()
    /// #887: Giá vốn (optional, prices only)
    private let costField = UITextField()
    private let quantityStepper = V2Stepper()
    private let stockNote = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted)

    private lazy var reader: QRCodeReaderViewController = {
        let builder = QRCodeReaderViewControllerBuilder {
            $0.reader = QRCodeReader(metadataObjectTypes: [.code39, .code128], captureDevicePosition: .back)
        }
        return QRCodeReaderViewController(builder: builder)
    }()

    private lazy var picker: UIImagePickerController = {
        let picker = UIImagePickerController()
        picker.delegate = self
        return picker
    }()

    private var isEdit: Bool { product != nil }

    private var stockCounts: ProductStockCounts? {
        guard let product else { return nil }
        let outlet = ProductOutletChoice.outletId(userOutletId: userOutletId, product: product, merchantOutlets: merchantOutlets)
        return ProductStock.counts(product, outletId: outlet)
    }

    private var outletsLoadError: String?

    // MARK: Child products (#1305)
    /// The "Sản phẩm con" block: one draft per loại. Empty = a plain product, saved as before.
    private var variantDrafts: [VariantDraft] = []
    private let variantsBlock = UIStackView()
    private var barcodeRows: [UIView] = []
    /// The photos and the main name as the form opened (a main product saves only what changed)
    private var originalPhotoUrls: [String] = []
    private var originalPriceDraft = ProductPriceDraft()
    private var originalSale: Double?
    private var originalCost: Double?
    private var originalDeposit: Double?
    /// The flag is on and the form may add loại (the roles that create or edit products)
    private var variantsOn: Bool { ProductVariants.isOn }
    private var hasVariants: Bool { variantsOn && !variantDrafts.isEmpty }
    /// Editing a main product (its first loại with `group`)
    private var isMainEdit: Bool { variantsOn && product?.group != nil }

    /// #1346 "Hiện ở chi nhánh": the owner's tick per branch, or the branch role's own dimmed row
    private var tickRows: [BranchTickRow] = []
    private var tickOriginal: [BranchTickRow] = []
    /// #1607: "Tồn và hiện ở chi nhánh" with a tick and a quantity per branch, or the single "Số lượng" (one-branch shop,
    /// a branch role creating a product)
    private let stockSection = UIStackView()
    private let stockTotal = V2.label(size: DS.TextSize.secondary, weight: .bold, color: DS.Color.text)
    /// #1607 (#1603): Save was tapped with no branch ticked; the box says so until a branch is ticked
    private var showsBranchError = false
    private var isOwner: Bool { BranchListing.canSet(role: ProductAccess.currentRole) }

    private var userOutletId: Int? { CurrentOutlet.shared.id }

    init(product: Product?) {
        self.product = product
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        FirstRunCoach.shared.formOpened(.productForm)
        buildLayout()
        fill()
        loadTickRows()
        loadCategories()
        if userOutletId == nil { loadOutlets() }
        let tap = UITapGestureRecognizer(target: self, action: #selector(endEditing))
        tap.cancelsTouchesInView = false
        tap.delegate = self // #1411
        view.addGestureRecognizer(tap)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardDidShow),
                                               name: NSNotification.Name.UIKeyboardDidShow, object: nil)
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        // The save bar rides on the keyboard and the form scrolls itself (#461); IQKeyboardManager would also
        // shift the form, as on the new customer screens
        keyboardManagerWasEnabled = IQKeyboardManager.shared.enable
        IQKeyboardManager.shared.enable = false
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        FirstRunCoach.shared.screenChanged(self, screen: .productForm) // #1394, #1411
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        IQKeyboardManager.shared.enable = keyboardManagerWasEnabled
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: - Layout

    private func buildLayout() {
        let header = UIView()
        let close = UIButton(type: .system)
        close.setImage(DS.symbol("xmark", DS.Icon.lg, weight: .semibold), for: .normal)
        close.tintColor = DS.Color.text
        close.accessibilityLabel = "Close".localized()
        close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
        let title = V2.label((isEdit ? "products.form.editTitle" : "products.form.addTitle").localized(), size: 20, weight: .bold)
        header.addSubview(close)
        header.addSubview(title)
        let headerLine = V2.divider()
        headerLine.backgroundColor = DS.Color.border
        header.addSubview(headerLine)
        view.addSubview(header)
        header.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide)
            make.leading.trailing.equalToSuperview()
            make.height.equalTo(56)
        }
        close.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(8)
            make.centerY.equalToSuperview()
            make.width.height.equalTo(DS.touchTarget)
        }
        title.snp.makeConstraints { make in
            make.leading.equalTo(close.snp.trailing).offset(4)
            make.centerY.equalToSuperview()
        }
        headerLine.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }

        let bottom = UIView()
        bottom.backgroundColor = .white
        let bottomLine = V2.divider()
        bottomLine.backgroundColor = DS.Color.border
        bottom.addSubview(bottomLine)
        let save = V2.primaryButton((isEdit ? "products.form.saveChanges" : "products.form.save").localized())
        save.addTarget(self, action: #selector(saveTapped), for: .touchUpInside)
        save.accessibilityIdentifier = "product.form.save"
        bottom.addSubview(save)
        view.addSubview(bottom)
        bottom.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        bottomLine.snp.makeConstraints { make in make.top.leading.trailing.equalToSuperview() }
        save.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(12)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            // On the keyboard while it is up, else on the safe area (#461)
            make.bottom.equalTo(view.keyboardLayoutGuide.snp.top).offset(-8)
        }

        view.addSubview(scroll)
        scroll.keyboardDismissMode = .interactive
        scroll.snp.makeConstraints { make in
            make.top.equalTo(header.snp.bottom)
            make.leading.trailing.equalToSuperview()
            make.bottom.equalTo(bottom.snp.top)
        }
        form.axis = .vertical
        scroll.addSubview(form)
        form.snp.makeConstraints { make in
            make.edges.equalToSuperview()
            make.width.equalToSuperview()
        }

        // Photos
        let photoScroll = UIScrollView()
        photoScroll.showsHorizontalScrollIndicator = false
        photoStrip.axis = .horizontal
        photoStrip.spacing = 10
        photoScroll.addSubview(photoStrip)
        photoStrip.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 14, left: DS.Spacing.lg, bottom: 6, right: DS.Spacing.lg))
            make.height.equalTo(84)
        }
        photoScroll.snp.makeConstraints { make in make.height.equalTo(104) }
        photoStrip.accessibilityIdentifier = "product.form.photos"
        form.addArrangedSubview(photoScroll)
        form.addArrangedSubview(padded(V2.label(String(format: "products.form.photosHint".localized(), ProductFormValidator.maxPhotos), // board SP-sua: hint stays 12/400
                                                size: DS.TextSize.pill, color: DS.Color.textMuted, lines: 0), top: 0, bottom: 6))

        // Name, category, barcode
        configure(nameField, placeholder: "products.form.namePlaceholder".localized(), numeric: false)
        nameField.accessibilityIdentifier = "product.form.name"
        let nameRow = field(title: "products.form.name".localized(), required: true, input: nameField)
        nameRow.accessibilityIdentifier = "product.form.nameRow"
        form.addArrangedSubview(nameRow)
        categoryRow.addTarget(self, action: #selector(pickCategory), for: .touchUpInside)
        form.addArrangedSubview(categoryRow)
        form.addArrangedSubview(V2.divider())
        configure(barcodeField, placeholder: "products.form.barcodePlaceholder".localized(), numeric: false)
        barcodeField.autocapitalizationType = .allCharacters
        barcodeField.addTarget(self, action: #selector(barcodeEdited), for: .editingChanged)
        let regenerate = UIButton(type: .system)
        regenerate.setImage(DS.symbol("arrow.clockwise", DS.Icon.md), for: .normal)
        regenerate.tintColor = DS.Color.text
        regenerate.accessibilityLabel = "products.form.regenerateBarcode".localized()
        regenerate.addTarget(self, action: #selector(regenerateBarcode), for: .touchUpInside)
        regenerate.snp.makeConstraints { make in make.width.height.equalTo(DS.touchTarget) }
        let scan = UIButton(type: .system)
        scan.setImage(DS.symbol("barcode.viewfinder", DS.Icon.md), for: .normal)
        scan.tintColor = DS.Color.text
        scan.accessibilityLabel = "common.action.scanBarcode".localized()
        scan.addTarget(self, action: #selector(scanBarcode), for: .touchUpInside)
        scan.snp.makeConstraints { make in make.width.height.equalTo(DS.touchTarget) }
        let tools = UIStackView(arrangedSubviews: [regenerate, scan])
        tools.axis = .horizontal
        tools.alignment = .center
        let barcodeRow = field(title: "products.form.barcode".localized(), required: false, input: barcodeField, accessory: tools)
        form.addArrangedSubview(barcodeRow)
        barcodeWarning.isHidden = true
        let barcodeWarningRow = padded(barcodeWarning, top: 0, bottom: 4)
        form.addArrangedSubview(barcodeWarningRow)
        // #1305: a main product has no barcode of its own; each loại has one (its screen)
        barcodeRows = [barcodeRow, barcodeWarningRow]

        // Prices (not for OUTLET_STAFF)
        if showsPrices {
            form.addArrangedSubview(V2.sectionHeader("products.form.prices".localized()))
            configure(perRentalField, placeholder: "0", numeric: true)
            perRentalField.accessibilityIdentifier = "product.form.perRental"
            let perRentalRow = field(title: "products.form.perRental".localized(), required: false, input: perRentalField,
                                     unit: MoneyFormatter.unitLabel(daily: false) + " " + "products.form.unit.once".localized())
            configure(perDayField, placeholder: "0", numeric: true)
            perDayField.accessibilityIdentifier = "product.form.perDay"
            let perDayRow = field(title: "products.form.perDay".localized(), required: false, input: perDayField,
                                  unit: MoneyFormatter.unitLabel(daily: false) + " " + "products.form.unit.day".localized())
            // #1411: the price bubble lights the two together
            let prices = UIStackView(arrangedSubviews: [perRentalRow, perDayRow])
            prices.axis = .vertical
            prices.accessibilityIdentifier = "product.form.prices"
            form.addArrangedSubview(prices)
            form.addArrangedSubview(blockRow())
            renderBlock()
            configure(saleField, placeholder: "products.form.notForSale".localized(), numeric: true)
            configure(depositField, placeholder: "0", numeric: true)
            form.addArrangedSubview(pair(field(title: "products.form.salePrice".localized(), required: false, input: saleField),
                                         field(title: "products.form.deposit".localized(), required: false, input: depositField)))
            configure(costField, placeholder: "product.form.costPrice.placeholder".localized(), numeric: true)
            form.addArrangedSubview(field(title: "product.form.costPrice".localized(), required: false, input: costField))
        }

        // Stock: #1607 one box "Tồn và hiện ở chi nhánh", or the single quantity (renderStockSection)
        stockSection.axis = .vertical
        form.addArrangedSubview(stockSection)
        // #1305: "Sản phẩm con" under the quantity (flag on only)
        if variantsOn {
            variantsBlock.axis = .vertical
            variantsBlock.accessibilityIdentifier = "product.form.variants"
            form.addArrangedSubview(variantsBlock)
        }
        form.addArrangedSubview(UIView())
    }

    // MARK: - Hiện ở chi nhánh (#1346)

    /// Rows for the box. Owner: every active branch of the shop. Branch role: its own branch, only when the product has
    /// rows at two or more branches (it cannot count the shop's branches).
    private func makeTickRows() -> [BranchTickRow] {
        let role = ProductAccess.currentRole
        if isOwner {
            let outlets = CurrentOutlet.shared.outlets.map { (id: $0.id, name: $0.name, isDefault: $0.isDefault == true) }
            guard BranchListing.showsTick(role: role, activeOutletCount: outlets.count, productOutletRows: 0) else { return [] }
            return BranchListing.rows(outlets: outlets, product: product, creatingAt: userOutletId)
        }
        guard let product, let own = userOutletId,
              BranchListing.showsTick(role: role, activeOutletCount: 0, productOutletRows: product.outletStock?.count ?? 0) else { return [] }
        let ownName = CurrentOutlet.shared.name ?? ""
        return BranchListing.rows(outlets: [(id: own, name: ownName, isDefault: false)], product: product, creatingAt: nil)
    }

    private func loadTickRows() {
        tickRows = makeTickRows()
        tickOriginal = tickRows
        renderStockSection()
    }

    /// #1607: the box "Tồn và hiện ở chi nhánh" when there are rows (owner of a shop with 2+ branches; a branch role editing a
    /// product held at 2+ branches), else the single "Số lượng" as before
    private func renderStockSection() {
        stockSection.arrangedSubviews.forEach { $0.removeFromSuperview() }
        // #1305 (rule 21): with loại the quantity is the sum of the loại and cannot be typed
        if hasVariants && tickRows.isEmpty {
            stockSection.addArrangedSubview(V2.sectionHeader("products.form.stock".localized()))
            let title = V2.label("products.form.quantity".localized(), size: DS.TextSize.body)
            let note = V2.label("products.variants.sumNote".localized(), size: DS.TextSize.secondary, color: DS.Color.textMuted)
            let texts = UIStackView(arrangedSubviews: [title, note])
            texts.axis = .vertical
            let total = V2.label("\(VariantFormLogic.total(variantDrafts))", size: DS.TextSize.name, weight: .bold)
            total.accessibilityIdentifier = "product.form.quantity.locked"
            stockSection.addArrangedSubview(padded(UIStackView(arrangedSubviews: [texts, UIView(), total]), top: 8, bottom: 8))
            return
        }
        guard !tickRows.isEmpty else {
            stockSection.addArrangedSubview(V2.sectionHeader("products.form.stock".localized()))
            let quantityTitle = V2.label("products.form.quantity".localized(), size: DS.TextSize.body)
            let quantityTexts = UIStackView(arrangedSubviews: [quantityTitle, stockNote])
            quantityTexts.axis = .vertical
            let quantityRow = UIStackView(arrangedSubviews: [quantityTexts, UIView(), quantityStepper])
            quantityRow.alignment = .center
            stockSection.addArrangedSubview(padded(quantityRow, top: 8, bottom: 8))
            return
        }
        stockTotal.text = String(format: "products.listing.total".localized(), hasVariants ? VariantFormLogic.total(variantDrafts) : BranchListing.total(tickRows))
        stockTotal.accessibilityIdentifier = "product.form.stock.total"
        stockSection.addArrangedSubview(V2.sectionHeader("products.listing.boxTitle".localized(), trailing: stockTotal))
        if isOwner {
            let tip = V2.label((hasVariants ? "products.variants.sumNote" : "products.listing.tip").localized(), size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
            stockSection.addArrangedSubview(padded(tip, top: 8, bottom: 2))
        }
        if showsBranchError {
            let error = V2.label("products.listing.needOne".localized(), size: DS.TextSize.secondary, weight: .bold, color: V2.danger, lines: 0)
            error.accessibilityIdentifier = "product.form.listing.error"
            let frame = UIView()
            frame.layer.cornerRadius = 8
            frame.layer.borderWidth = 1
            frame.layer.borderColor = V2.danger.cgColor
            frame.backgroundColor = V2.danger.withAlphaComponent(0.06)
            frame.addSubview(error)
            error.snp.makeConstraints { make in make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: 10, bottom: 8, right: 10)) }
            stockSection.addArrangedSubview(padded(frame, top: 8, bottom: 2))
        }
        for (index, row) in tickRows.enumerated() {
            stockSection.addArrangedSubview(branchRowView(row, index: index))
            if let reminder = BranchListing.reminder(for: row) {
                let label = V2.label(reminder.text, size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
                label.accessibilityIdentifier = "product.form.listing.reminder"
                let wrap = padded(label, top: 0, bottom: 8)
                wrap.layoutMargins.left = DS.Spacing.lg + 34
                stockSection.addArrangedSubview(wrap)
            }
        }
        if !isOwner {
            let note = V2.label("products.listing.ownerOnly".localized(), size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
            stockSection.addArrangedSubview(padded(note, top: 0, bottom: 16))
        }
    }

    /// One branch: the tick (owner only) with the name and a caption, then the branch's own quantity
    private func branchRowView(_ row: BranchTickRow, index: Int) -> UIView {
        let tick = UIButton(type: .custom)
        tick.tag = index
        tick.isEnabled = isOwner
        tick.alpha = isOwner ? 1 : 0.5
        let box = UIImageView(image: DS.symbol(row.listed ? "checkmark.square.fill" : "square", DS.Icon.lg))
        box.tintColor = row.listed ? DS.Color.primary : (showsBranchError ? V2.danger : DS.Color.textMuted)
        box.setContentHuggingPriority(.required, for: .horizontal)
        let title = row.isDefault && tickRows.count > 1
            ? String(format: "products.listing.branchMain".localized(), row.name) : row.name
        let name = V2.label(title, size: DS.TextSize.body, weight: row.listed ? .bold : .regular, lines: 0)
        var caption = ""
        if isEdit {
            caption = String(format: "products.form.stockNote".localized(), row.renting, max(0, row.stock - row.renting))
        } else if row.outletId == userOutletId {
            caption = "products.listing.current".localized()
        }
        let captionLabel = V2.label(caption, size: DS.TextSize.secondary, weight: isEdit ? .regular : .bold,
                                    color: isEdit ? DS.Color.textMuted : DS.Color.primary, lines: 0)
        captionLabel.isHidden = caption.isEmpty
        let texts = UIStackView(arrangedSubviews: [name, captionLabel])
        texts.axis = .vertical
        texts.spacing = 2
        let inner = UIStackView(arrangedSubviews: [box, texts])
        inner.alignment = .center
        inner.spacing = 10
        inner.isUserInteractionEnabled = false
        tick.addSubview(inner)
        inner.snp.makeConstraints { make in make.edges.equalToSuperview() }
        tick.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(DS.touchTarget) }
        tick.addTarget(self, action: #selector(tickTapped(_:)), for: .touchUpInside)
        tick.accessibilityIdentifier = "product.form.listing.\(row.outletId)"
        tick.accessibilityLabel = "\("products.listing.title".localized()) \(row.name)"
        tick.accessibilityValue = row.listed ? "1" : "0"
        tick.accessibilityTraits = isOwner ? UIAccessibilityTraitButton : UIAccessibilityTraitNotEnabled

        let stepper = V2Stepper(compact: true)
        stepper.minimum = row.renting
        stepper.value = row.stock
        stepper.accessibilityIdentifier = "product.form.stock.\(row.outletId)"
        stepper.setContentHuggingPriority(.required, for: .horizontal)
        stepper.setContentCompressionResistancePriority(.required, for: .horizontal)
        // Same width on every row (− 44 · number 44 · + 44), whatever the branch name wraps to
        stepper.snp.makeConstraints { make in make.width.equalTo(132) }
        stepper.onChange = { [weak self] value in
            guard let self, index < self.tickRows.count else { return }
            self.tickRows[index].stock = value
            self.renderStockSection()
        }
        // #1305: with loại the quantities are the loại's (their screens); the box keeps only the tick
        stepper.isHidden = hasVariants
        let line = UIStackView(arrangedSubviews: [tick, stepper])
        line.alignment = .center
        line.spacing = 10
        return padded(line, top: 4, bottom: 4)
    }

    @objc private func tickTapped(_ sender: UIButton) {
        guard isOwner, sender.tag < tickRows.count else { return }
        tickRows[sender.tag].listed.toggle()
        if !BranchListing.needsBranch(tickRows) { showsBranchError = false }
        renderStockSection()
    }

    private func configure(_ field: UITextField, placeholder: String, numeric: Bool) {
        field.placeholder = placeholder
        field.font = Utils.regularFont(size: DS.TextSize.input)
        field.textColor = DS.Color.text
        field.autocorrectionType = .no
        field.delegate = self
        if numeric {
            field.keyboardType = .numberPad
            field.addTarget(self, action: #selector(formatMoney(_:)), for: .editingChanged)
            // #952 (owner): no "Xong" bar; a tap outside a field or a drag of the form closes the keyboard
        }
    }

    private func field(title: String, required: Bool, input: UITextField, unit: String? = nil, accessory: UIView? = nil) -> UIView {
        let titleLabel = V2.label(title, size: DS.TextSize.body, weight: .bold)
        if required {
            let text = NSMutableAttributedString(string: title + " ", attributes: [NSAttributedString.Key.font: Utils.boldFont(size: DS.TextSize.body)])
            text.append(NSAttributedString(string: "*", attributes: [NSAttributedString.Key.foregroundColor: V2.danger,
                                                                     NSAttributedString.Key.font: Utils.boldFont(size: DS.TextSize.body)]))
            titleLabel.attributedText = text
        }
        input.accessibilityLabel = title
        let box = UIView()
        box.layer.cornerRadius = 12
        box.layer.borderWidth = 1
        box.layer.borderColor = V2.border.cgColor
        input.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [input])
        row.alignment = .center
        row.spacing = 8
        if let unit {
            let unitLabel = V2.label(unit, size: DS.TextSize.body, color: DS.Color.textMuted)
            unitLabel.setContentHuggingPriority(.required, for: .horizontal)
            unitLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
            row.addArrangedSubview(unitLabel)
        }
        if let accessory { row.addArrangedSubview(accessory) }
        box.addSubview(row)
        row.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(12)
            make.trailing.equalToSuperview().offset(accessory == nil ? -12 : 0)
            make.top.bottom.equalToSuperview()
        }
        box.snp.makeConstraints { make in make.height.equalTo(48) }
        let stack = UIStackView(arrangedSubviews: [titleLabel, box])
        stack.axis = .vertical
        stack.spacing = 6
        return padded(stack, top: 8, bottom: 8)
    }

    private func pair(_ left: UIView, _ right: UIView) -> UIView {
        let stack = UIStackView(arrangedSubviews: [left, right])
        stack.distribution = .fillEqually
        (left as? UIStackView)?.layoutMargins.right = 6
        (right as? UIStackView)?.layoutMargins.left = 6
        return stack
    }

    private func padded(_ view: UIView, top: CGFloat, bottom: CGFloat) -> UIStackView {
        let wrap = UIStackView(arrangedSubviews: [view])
        wrap.isLayoutMarginsRelativeArrangement = true
        wrap.layoutMargins = UIEdgeInsets(top: top, left: DS.Spacing.lg, bottom: bottom, right: DS.Spacing.lg)
        return wrap
    }

    // MARK: - Fill

    private func fill() {
        guard let product else {
            barcodeField.text = ProductBarcode.generate()
            quantityStepper.value = 1
            stockNote.isHidden = true
            renderPhotos()
            renderCategory()
            renderVariantsBlock()
            return
        }
        // #1305: a main product edits the main name and the shared price; its loại are the block below
        let priceSource = isMainEdit ? ProductVariants.priceSource(product).product : product
        nameField.text = isMainEdit ? ProductVariants.displayName(product) : product.name
        barcodeField.text = product.barcode
        barcodeRows.forEach { $0.isHidden = isMainEdit }
        categoryId = product.categoryId ?? product.category?.id
        priceDraft = ProductPriceDraft(product: priceSource)
        originalPriceDraft = priceDraft
        originalSale = ProductPricing.sale(priceSource)
        originalCost = priceSource.costPrice.flatMap { $0 > 0 ? $0 : nil }
        originalDeposit = product.deposit
        perRentalField.text = MoneyInput.display(priceDraft.perRental)
        perDayField.text = MoneyInput.display(priceDraft.perDay)
        saleField.text = MoneyInput.display(ProductPricing.sale(product))
        if let deposit = product.deposit, deposit > 0 { depositField.text = MoneyInput.display(deposit) }
        if let cost = product.costPrice, cost > 0 { costField.text = MoneyInput.display(cost) }
        renderBlock()
        photos = (product.images?.isEmpty == false ? product.images! : [product.image_url].compactMap { $0 })
            .filter { !$0.isEmpty }.map { .remote($0) }
        originalPhotoUrls = photos.compactMap { if case .remote(let url) = $0 { return url }; return nil }
        if isMainEdit {
            let outlet = ProductOutletChoice.outletId(userOutletId: userOutletId, product: product, merchantOutlets: merchantOutlets)
            variantDrafts = ProductVariants.variants(of: product).map { VariantDraft(variant: $0, outletId: outlet) }
        }
        renderStock()
        renderPhotos()
        renderCategory()
        renderVariantsBlock()
    }

    private func renderStock() {
        guard !hasVariants, let counts = stockCounts else { return }
        quantityStepper.value = counts.total
        stockNote.isHidden = false
        stockNote.text = String(format: "products.form.stockNote".localized(), counts.rented, counts.free)
    }

    private func renderCategory() {
        let name = categories.first(where: { $0.id == categoryId })?.name ?? product?.category?.name
        categoryRow.valueLabel.text = categoryId == nil ? "products.form.choose".localized() : (name ?? "products.form.choose".localized())
    }

    private func renderPhotos() {
        photoStrip.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for (index, photo) in photos.enumerated() {
            let tile = UIImageView()
            tile.contentMode = .scaleAspectFill
            tile.clipsToBounds = true
            tile.layer.cornerRadius = 12
            tile.layer.borderWidth = 1
            tile.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
            tile.isUserInteractionEnabled = true
            switch photo {
            case .remote(let url): V2.setImage(tile, url: url)
            case .local(let image): tile.image = image
            }
            tile.snp.makeConstraints { make in make.width.height.equalTo(84) }
            if index == 0 {
                let cover = V2.label(" " + "products.form.cover".localized() + " ", size: DS.TextSize.pill, weight: .bold, color: .white)
                cover.backgroundColor = DS.Color.text.withAlphaComponent(0.7)
                cover.layer.cornerRadius = 4
                cover.clipsToBounds = true
                tile.addSubview(cover)
                cover.snp.makeConstraints { make in make.leading.bottom.equalToSuperview().inset(4) }
            }
            let remove = UIButton(type: .system)
            remove.setImage(UIImage(systemName: "xmark.circle.fill"), for: .normal)
            remove.tintColor = .white
            remove.layer.shadowOpacity = 0.4
            remove.layer.shadowRadius = 2
            remove.tag = index
            remove.accessibilityLabel = "products.form.removePhoto".localized()
            remove.addTarget(self, action: #selector(removePhoto(_:)), for: .touchUpInside)
            tile.addSubview(remove)
            remove.snp.makeConstraints { make in
                make.top.trailing.equalToSuperview()
                make.width.height.equalTo(DS.touchTarget)
            }
            photoStrip.addArrangedSubview(tile)
        }
        if photos.count < ProductFormValidator.maxPhotos {
            let add = UIButton(type: .system)
            add.setImage(DS.symbol("camera", DS.Icon.lg), for: .normal)
            add.setTitle("products.form.addPhoto".localized(), for: .normal)
            add.titleLabel?.font = Utils.boldFont(size: DS.TextSize.pill)
            add.tintColor = DS.Color.primary
            add.backgroundColor = V2.sectionFill
            add.layer.cornerRadius = 12
            add.layer.borderWidth = 1.5
            add.layer.borderColor = UIColor(hexString: "94A3B8").cgColor
            add.imageEdgeInsets = UIEdgeInsets(top: -18, left: 24, bottom: 0, right: 0)
            add.titleEdgeInsets = UIEdgeInsets(top: 30, left: -24, bottom: 0, right: 0)
            add.addTarget(self, action: #selector(addPhoto(_:)), for: .touchUpInside)
            add.snp.makeConstraints { make in make.width.height.equalTo(84) }
            photoStrip.addArrangedSubview(add)
        }
    }

    // MARK: - Data

    private func loadCategories() {
        CategoryService.shared.loadCategories(keyword: nil, page: 1, limit: 100) { [weak self] response, _ in
            DispatchQueue.main.async {
                self?.categories = (response?.categories ?? []).filter { $0.isActive != false && $0.id != nil }
                self?.renderCategory()
            }
        }
    }

    private func loadOutlets() {
        OutletService.shared.getOutlets { [weak self] outlets, error in
            DispatchQueue.main.async {
                self?.merchantOutlets = (outlets ?? []).filter { $0.isActive != false }.map { (id: $0.id, isDefault: $0.isDefault == true) }
                // #756: keep why the list was refused (blocked subscription ...), not "could not tell which store"
                self?.outletsLoadError = error?.localizedDescription
                self?.renderStock()
            }
        }
    }

    // MARK: - Actions

    @objc private func endEditing() {
        view.endEditing(true)
    }

    /// Scrolls the focused field's box above the keyboard (the scroll view ends at the save bar)
    @objc private func keyboardDidShow() {
        revealFocusedField()
    }

    private func revealFocusedField() {
        guard let field = [nameField, barcodeField, perRentalField, perDayField, saleField, depositField, costField].first(where: { $0.isFirstResponder }),
              let box = field.superview?.superview else { return }
        scroll.scrollRectToVisible(box.convert(box.bounds, to: scroll).insetBy(dx: 0, dy: -12), animated: true)
    }

    @objc private func closeTapped() {
        dismiss(animated: true)
    }

    @objc private func formatMoney(_ field: UITextField) {
        field.text = MoneyInput.display(MoneyInput.parse(field.text))
    }

    /// "Theo block ngày": a title and a bordered row with the table summary ("Chưa cài" when none); a tap opens the setup screen
    private func blockRow() -> UIView {
        let title = V2.label("products.form.perBlock".localized(), size: DS.TextSize.body, weight: .bold)
        blockSummaryTitle.numberOfLines = 1
        let texts = UIStackView(arrangedSubviews: [blockSummaryTitle, blockSummaryRange, blockNotSet])
        texts.axis = .vertical
        texts.spacing = 2
        let chevron = UIImageView(image: DS.symbol("chevron.right", 14, weight: .semibold))
        chevron.tintColor = DS.Color.textMuted
        chevron.setContentHuggingPriority(.required, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [texts, UIView(), chevron])
        row.alignment = .center
        row.isLayoutMarginsRelativeArrangement = true
        row.layoutMargins = UIEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        row.layer.cornerRadius = 12
        row.layer.borderWidth = 1
        row.layer.borderColor = V2.border.cgColor
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(48) }
        row.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(openBlockSetup)))
        row.isAccessibilityElement = true
        row.accessibilityTraits = UIAccessibilityTraitButton
        row.accessibilityIdentifier = "product.form.blockSummary"
        row.accessibilityLabel = title.text
        blockRowView = row
        let stack = UIStackView(arrangedSubviews: [title, row])
        stack.axis = .vertical
        stack.spacing = 6
        return padded(stack, top: 8, bottom: 8)
    }

    /// The summary of the table, or "Chưa cài"
    private func renderBlock() {
        guard showsPrices else { return }
        let table = priceDraft.block
        blockSummaryTitle.isHidden = table == nil
        blockSummaryRange.isHidden = table == nil
        blockNotSet.isHidden = table != nil
        blockRowView?.accessibilityValue = table.map { BlockPricing.rowSummary($0) } ?? blockNotSet.text
        if let table {
            blockSummaryTitle.text = BlockPricing.rowSummary(table)
            blockSummaryRange.text = BlockPricing.rangeSummary(table)
        }
    }

    /// The setup screen. Back without saving leaves the draft as it was.
    @objc private func openBlockSetup() {
        view.endEditing(true)
        syncDraftFromBoxes()
        let screen = BlockPriceViewController(table: priceDraft.block)
        screen.onSave = { [weak self] table in
            self?.priceDraft.saveTable(table)
            self?.renderBlock()
        }
        screen.onTurnOff = { [weak self] in
            self?.priceDraft.turnOffTable()
            self?.renderBlock()
        }
        navigationController?.pushViewController(screen, animated: true)
    }

    private func syncDraftFromBoxes() {
        guard showsPrices else { return }
        priceDraft.perRental = MoneyInput.parse(perRentalField.text)
        priceDraft.perDay = MoneyInput.parse(perDayField.text)
    }

    @objc private func barcodeEdited() {
        barcodeWarning.isHidden = true
    }

    @objc private func removePhoto(_ sender: UIButton) {
        guard sender.tag < photos.count else { return }
        photos.remove(at: sender.tag)
        renderPhotos()
    }

    @objc private func addPhoto(_ sender: UIView) {
        let sheet = UIAlertController(title: "Select Image Source".localized(), message: nil, preferredStyle: .actionSheet)
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
            sheet.addAction(UIAlertAction(title: "Camera".localized(), style: .default) { [weak self] _ in
                guard let self, self.coachAllowsCamera() else { return }
                self.picker.sourceType = .camera
                self.present(self.picker, animated: true)
            })
        }
        sheet.addAction(UIAlertAction(title: "Photo Library".localized(), style: .default) { [weak self] _ in
            guard let self else { return }
            self.picker.sourceType = .photoLibrary
            self.present(self.picker, animated: true)
        })
        sheet.addAction(UIAlertAction(title: "Cancel".localized(), style: .cancel))
        sheet.popoverPresentationController?.sourceView = sender
        sheet.popoverPresentationController?.sourceRect = sender.bounds
        present(sheet, animated: true)
    }

    /// #1411: only while the guide waits for a photo. A denied camera says so in the bubble, instead of the picker's black screen.
    /// True: open the camera as the form always does.
    private func coachAllowsCamera() -> Bool {
        guard FirstRunCoach.shared.isShowing(.productPhoto) else { return true }
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        switch FirstRunCoachRules.cameraRoute(authorized: status == .authorized, undetermined: status == .notDetermined) {
        case .open:
            return true
        case .denied:
            FirstRunCoach.shared.showCameraDenied()
            return false
        case .ask:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if granted {
                        self.picker.sourceType = .camera
                        self.present(self.picker, animated: true)
                    } else {
                        FirstRunCoach.shared.showCameraDenied()
                    }
                }
            }
            return false
        }
    }

    /// #632: the category screen in pick mode (search, + add, ⋯ rename / delete by role); a tap picks and comes back
    @objc private func pickCategory() {
        let screen = CategoryManageViewController()
        screen.selectedId = categoryId
        screen.onChange = { [weak self] categories in
            guard let self else { return }
            self.categories = categories
            if let id = self.categoryId, !categories.contains(where: { $0.id == id }) {
                self.categoryId = nil
            }
            self.renderCategory()
        }
        screen.onPick = { [weak self] category in
            guard let self else { return }
            if let category, !self.categories.contains(where: { $0.id == category.id }) {
                self.categories.append(category)
            }
            self.categoryId = category?.id
            self.renderCategory()
        }
        if let nav = navigationController {
            nav.pushViewController(screen, animated: true)
        } else {
            presentWithHiddenNavigationBar(screen, fullScreen: true)
        }
    }

    @objc private func regenerateBarcode() {
        barcodeField.text = ProductBarcode.generate()
        barcodeWarning.isHidden = true
    }

    @objc private func scanBarcode() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                if granted { DispatchQueue.main.async { self.scanBarcode() } }
            }
        case .authorized:
            reader.delegate = self
            reader.modalPresentationStyle = .formSheet
            present(reader, animated: true)
        default:
            UIAlertController.alert(parent: self, title: "common.permission.camera.title".localized(),
                                    message: "common.permission.camera.settingsMessage".localized())
        }
    }

    /// A code already used by another product shows a warning; the shop decides
    private func checkBarcode(_ code: String) {
        let ownId = product.map { $0.id ?? $0.product_id }
        LiveProductsHomeDataSource(applyBranchListing: false).loadProducts(query: code, page: 1, limit: 20) { [weak self] page, _ in
            DispatchQueue.main.async {
                guard let self, self.barcodeField.text == code else { return }
                if let match = ProductVariants.exactBarcode(code, in: page?.products ?? []), (match.id ?? match.product_id) != ownId {
                    self.barcodeWarning.text = String(format: "products.form.barcodeUsed".localized(), match.name ?? "")
                    self.barcodeWarning.isHidden = false
                }
            }
        }
    }

    @objc private func saveTapped() {
        view.endEditing(true)
        let rented = stockCounts?.rented ?? 0
        syncDraftFromBoxes()
        // #1607: with the box, the quantity is the sum of the branches and each branch checks its own units on rent
        let boxed = !tickRows.isEmpty
        let input = ProductFormInput(
            name: nameField.text ?? "",
            perRental: priceDraft.perRental,
            perDay: priceDraft.perDay,
            defaultMode: .perRental,
            block: priceDraft.block,
            salePrice: MoneyInput.parse(saleField.text),
            deposit: MoneyInput.parse(depositField.text),
            // #1305: with loại the quantity is the sum of the loại, and each loại checks its own units on rent
            quantity: hasVariants ? VariantFormLogic.total(variantDrafts) : (boxed ? BranchListing.total(tickRows) : quantityStepper.value),
            rented: (boxed || hasVariants) ? 0 : (isEdit ? rented : 0),
            photoCount: photos.count,
            showsPrices: showsPrices,
            savedQuantity: (isEdit && !hasVariants) ? stockCounts?.total : nil
        )
        var issues = ProductFormValidator.validate(input)
        if boxed, !hasVariants, let low = BranchListing.belowRented(tickRows, original: tickOriginal) { issues.append(.quantityBelowRented(low.renting)) }
        guard issues.isEmpty else {
            UIAlertController.alert(parent: self, title: "Error".localized(), message: issues.map { $0.message }.joined(separator: "\n"))
            return
        }
        // #1305 (rule 6): a name for every loại, not used twice
        if hasVariants, let issue = VariantFormLogic.nameIssue(variantDrafts) {
            UIAlertController.alert(parent: self, title: "Error".localized(), message: issue.message)
            return
        }
        // #1607 (#1603): the owner keeps one branch ticked; the box says so and nothing is sent
        if boxed && isOwner && BranchListing.needsBranch(tickRows) {
            showsBranchError = true
            renderStockSection()
            scroll.layoutIfNeeded()
            scroll.scrollRectToVisible(stockSection.convert(stockSection.bounds, to: scroll), animated: true)
            return
        }
        guard let outletId = ProductOutletChoice.outletId(userOutletId: userOutletId, product: product, merchantOutlets: merchantOutlets) else {
            UIAlertController.alert(parent: self, title: "Error".localized(), message: outletsLoadError ?? "products.form.error.outlet".localized())
            return
        }
        save(input, outletId: outletId)
    }

    /// #1346: one PUT per moved tick, then the product is read again so the list gets the new `isListed`. A failure keeps the
    /// form open (the product is saved); a retry sends only the ticks not saved yet.
    private func applyTicks(_ moved: [BranchTickChange], productId: Int, saved: Product) {
        var remaining = moved
        func next() {
            guard let change = remaining.first else {
                ProductService.shared.loadProduct(productId: productId) { [weak self] fresh, _ in
                    DispatchQueue.main.async {
                        guard let self else { return }
                        self.hideProgress()
                        self.onSaved?(fresh ?? saved)
                        self.dismiss(animated: true)
                    }
                }
                return
            }
            remaining.removeFirst()
            ProductService.shared.setBranchListing(outletId: change.outletId, productId: productId, isListed: change.isListed) { [weak self] _, error in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if let error {
                        self.hideProgress()
                        self.onSaved?(saved)
                        UIAlertController.alert(parent: self, title: "Error".localized(),
                                                message: "products.listing.saveFailed".localized() + "\n" + error.localizedDescription)
                        return
                    }
                    if let index = self.tickOriginal.firstIndex(where: { $0.outletId == change.outletId }) {
                        self.tickOriginal[index].listed = change.isListed
                    }
                    next()
                }
            }
        }
        next()
    }

    private func save(_ input: ProductFormInput, outletId: Int) {
        let name = input.name.trimmingCharacters(in: .whitespacesAndNewlines)
        let barcode = (barcodeField.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let keptUrls = photos.compactMap { photo -> String? in if case .remote(let url) = photo { return url }; return nil }
        let newImages = photos.compactMap { photo -> UIImage? in if case .local(let image) = photo { return image }; return nil }
        let options = showsPrices ? priceDraft.options : nil
        let merchantId = User.current()?.merchant?.id ?? User.current()?.merchantId

        let completion: (Product?, NSError?) -> Void = { [weak self] saved, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.hideProgress()
                    UIAlertController.errorAlert(parent: self, error: error)
                    return
                }
                guard let saved else { self.hideProgress(); return }
                self.finishSave(saved)
            }
        }

        showProgressText(text: "Loading...".localized())
        // #1305: a main product saves its shared part and its loại through the group routes
        if variantsOn, let product, isMainEdit {
            saveMain(product, input: input, outletId: outletId, name: name, keptUrls: keptUrls, newImages: newImages)
            return
        }
        if let product {
            // Prices only when the user may set them (the API also strips them without products.manage)
            let request = UpdateProductRequest(
                name: name,
                description: nil,
                barcode: barcode.isEmpty ? nil : barcode,
                rentPrice: showsPrices ? (options?.first(where: { $0.isDefault })?.price ?? 0) : nil,
                salePrice: showsPrices ? (input.salePrice ?? 0) : nil,
                // #887: only a typed or cleared cost; nil keeps the stored one
                costPrice: showsPrices ? ProductCostPrice.toSend(typed: MoneyInput.parse(costField.text), original: product.costPrice) : nil,
                deposit: showsPrices ? (input.deposit ?? 0) : nil,
                totalStock: nil,
                categoryId: categoryId,
                merchantId: nil,
                // #1607: the box sends only the branches whose quantity changed (nil: none); else the one quantity as before
                // #1305: a plain product that gets loại keeps its own stock (it is the first loại)
                outletStock: hasVariants ? nil : (tickRows.isEmpty ? [OutletStockItem(outletId: outletId, stock: input.quantity)]
                    : { let writes = BranchListing.stockWrites(from: tickOriginal, to: tickRows); return writes.isEmpty ? nil : writes }()),
                images: keptUrls,
                isActive: nil,
                pricingType: nil,
                durationConfig: nil,
                pricingOptions: options,
                // #1189: this form sends every option, BLOCK included, so the API replaces the stored table with ours
                pricingSchemaVersion: showsPrices ? ProductPricingSchema.version : nil
            )
            let productId = product.id ?? product.product_id
            if hasVariants {
                // #1305 (rule 10): the plain product is saved as before, then it becomes the first loại and the new ones follow
                ProductService.shared.updateProduct(productId: productId, request: request, images: newImages) { [weak self] saved, error in
                    guard let self, error == nil, saved != nil else { completion(saved, error); return }
                    let body = VariantFormLogic.addBody(drafts: self.variantDrafts, stockFor: { self.stock(for: $0, outletId: outletId) },
                                                        showsPrices: self.showsPrices)
                    ProductService.shared.addVariants(productId: productId, body: body) { addError in
                        if let addError { completion(nil, addError); return }
                        ProductService.shared.loadMainProduct(productId: productId) { main, _ in completion(main ?? saved, nil) }
                    }
                }
            } else {
                ProductService.shared.updateProduct(productId: productId, request: request, images: newImages, completion: completion)
            }
        } else {
            let request = CreateProductRequest.create(
                name: name,
                barcode: barcode.isEmpty ? nil : barcode,
                rentPrice: showsPrices ? (options?.first(where: { $0.isDefault })?.price ?? 0) : 0,
                salePrice: showsPrices ? input.salePrice : nil,
                costPrice: showsPrices ? MoneyInput.parse(costField.text) : nil,
                deposit: showsPrices ? input.deposit : nil,
                totalStock: input.quantity,
                categoryId: categoryId,
                merchantId: merchantId,
                outletId: outletId,
                images: keptUrls.isEmpty ? nil : keptUrls,
                pricingOptions: (options?.isEmpty ?? true) ? nil : options,
                pricingSchemaVersion: showsPrices ? ProductPricingSchema.version : nil,
                // #1607: the owner's box sends every branch with its own quantity and tick; a branch role sends one row
                outletStock: (isOwner && !tickRows.isEmpty) ? BranchListing.createStock(rows: tickRows) : nil
            )
            if hasVariants {
                // #1305: a main product with its loại in one create; the first loại's row comes back with `group`
                var data = request.toFormData()
                data["variants"] = variantDrafts.map { VariantFormLogic.body($0, stock: stock(for: $0, outletId: outletId), showsPrices: showsPrices) }
                ProductService.shared.createProduct(withValues: data, images: newImages) { saved, error in
                    guard error == nil, let saved else { completion(saved, error); return }
                    ProductService.shared.loadMainProduct(productId: saved.id ?? saved.product_id) { main, _ in completion(main ?? saved, nil) }
                }
            } else {
                ProductService.shared.createProduct(request: request, images: newImages, completion: completion)
            }
        }
    }
}

// MARK: - Save tail and "Sản phẩm con" (#1305)

extension ProductFormViewController {
    /// What happens after a save went through: the quantities are saved, then the owner's moved ticks, then the form closes
    fileprivate func finishSave(_ saved: Product) {
        // #1607: the quantities are saved; a retry after a tick failure does not send them again
        for index in tickOriginal.indices where index < tickRows.count {
            tickOriginal[index].stock = tickRows[index].stock
        }
        // #1346: the owner's moved ticks go to PUT /api/products/listing after the product is saved
        let moved = (isEdit && isOwner) ? BranchListing.changes(from: tickOriginal, to: tickRows) : []
        if moved.isEmpty {
            hideProgress()
            onSaved?(saved)
            dismiss(animated: true)
        } else {
            applyTicks(moved, productId: saved.id ?? saved.product_id, saved: saved)
        }
    }

    /// Stock rows of a new loại: its quantity at the branch in use (an owner of several branches also sends every branch's tick)
    fileprivate func stock(for draft: VariantDraft, outletId: Int) -> [OutletStockItem] {
        if let rows = draft.branchStock { return rows }
        if isOwner, !tickRows.isEmpty {
            return tickRows.map { OutletStockItem(outletId: $0.outletId, stock: $0.outletId == outletId ? draft.quantity : 0, isListed: $0.listed) }
        }
        return [OutletStockItem(outletId: outletId, stock: draft.quantity)]
    }

    /// A main product: the photos (the loại's route takes the uploads), the shared part and the group price in one group call,
    /// each changed loại, then the new loại; the first failure stops with its message (what went through stays saved)
    fileprivate func saveMain(_ product: Product, input: ProductFormInput, outletId: Int, name: String, keptUrls: [String], newImages: [UIImage]) {
        guard let group = product.group else { return }
        let firstId = ProductVariants.id(product)
        typealias Step = (@escaping (NSError?) -> Void) -> Void
        var steps: [Step] = []

        if !newImages.isEmpty || keptUrls != originalPhotoUrls {
            let request = UpdateProductRequest(name: nil, description: nil, barcode: nil, rentPrice: nil, salePrice: nil, costPrice: nil,
                                               deposit: nil, totalStock: nil, categoryId: nil, merchantId: nil, outletStock: nil,
                                               images: keptUrls, isActive: nil)
            steps.append { done in
                ProductService.shared.updateProduct(productId: firstId, request: request, images: newImages) { _, error in done(error) }
            }
        }
        let price: [String: Any]? = showsPrices
            ? VariantFormLogic.groupPrice(perRental: priceDraft.perRental, perDay: priceDraft.perDay, sale: input.salePrice,
                                          cost: MoneyInput.parse(costField.text),
                                          original: (originalPriceDraft.perRental, originalPriceDraft.perDay, originalSale, originalCost))
            : nil
        let body = VariantFormLogic.groupBody(name: name, originalName: group.name, deposit: showsPrices ? input.deposit : nil,
                                              originalDeposit: originalDeposit, categoryId: categoryId,
                                              originalCategoryId: product.categoryId ?? product.category?.id, price: price)
        if !body.isEmpty {
            steps.append { done in ProductService.shared.updateGroup(groupId: group.id, body: body, completion: done) }
        }
        let touched = Set(VariantFormLogic.stockChanged(variantDrafts, outletId: outletId).compactMap { $0.id })
            .union(VariantFormLogic.detailsChanged(variantDrafts).compactMap { $0.id })
        for draft in variantDrafts where draft.id.map(touched.contains) == true {
            guard let id = draft.id, let update = VariantFormLogic.updateBody(draft, outletId: outletId, showsPrices: showsPrices) else { continue }
            steps.append { done in ProductService.shared.updateVariant(productId: id, body: update, completion: done) }
        }
        if !VariantFormLogic.newRows(variantDrafts).isEmpty {
            let add = VariantFormLogic.addBody(drafts: variantDrafts, stockFor: { self.stock(for: $0, outletId: outletId) }, showsPrices: showsPrices)
            steps.append { done in ProductService.shared.addVariants(productId: firstId, body: add, completion: done) }
        }

        func run(_ index: Int) {
            guard index < steps.count else {
                ProductService.shared.loadMainProduct(productId: firstId) { [weak self] main, _ in
                    DispatchQueue.main.async { self?.finishSave(main ?? product) }
                }
                return
            }
            let step = steps[index]
            step { [weak self] error in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if let error {
                        self.hideProgress()
                        UIAlertController.errorAlert(parent: self, error: error)
                        return
                    }
                    run(index + 1)
                }
            }
        }
        run(0)
    }

    // MARK: Block

    /// "SẢN PHẨM CON": a row per loại, the note on the first one, "+ Thêm loại"
    fileprivate func renderVariantsBlock() {
        guard variantsOn else { return }
        variantsBlock.arrangedSubviews.forEach { $0.removeFromSuperview() }
        variantsBlock.addArrangedSubview(V2.sectionHeader("products.variants.title".localized()))
        for (index, draft) in variantDrafts.enumerated() {
            variantsBlock.addArrangedSubview(variantRow(draft, index: index))
        }
        if VariantFormLogic.showsFirstNote(variantDrafts) {
            let note = V2.label("products.variants.firstNote".localized(), size: DS.TextSize.secondary, color: DS.Color.primary, lines: 0)
            note.accessibilityIdentifier = "product.form.variants.firstNote"
            let band = UIView()
            band.backgroundColor = UIColor(hexString: "EFF4FF")
            band.layer.cornerRadius = 8
            band.addSubview(note)
            note.snp.makeConstraints { make in make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: 10, bottom: 8, right: 10)) }
            variantsBlock.addArrangedSubview(padded(band, top: 4, bottom: 4))
        }
        if variantDrafts.count < ProductVariants.maxVariants {
            let add = UIButton(type: .system)
            add.setTitle("products.variants.add".localized(), for: .normal)
            add.titleLabel?.font = Utils.boldFont(size: DS.TextSize.input)
            add.setTitleColor(DS.Color.primary, for: .normal)
            add.contentHorizontalAlignment = .leading
            add.accessibilityIdentifier = "product.form.variants.add"
            add.addTarget(self, action: #selector(addVariantTapped), for: .touchUpInside)
            add.snp.makeConstraints { make in make.height.equalTo(DS.touchTarget) }
            variantsBlock.addArrangedSubview(padded(add, top: 4, bottom: 8))
        }
    }

    /// name, − n +, ✕ (not saved yet) or › (saved: its screen). The product being edited is the first loại: its name is
    /// typed, its quantity stays what it is.
    private func variantRow(_ draft: VariantDraft, index: Int) -> UIView {
        let nameView: UIView
        if draft.isSaved {
            let label = V2.label(draft.name, size: DS.TextSize.body, weight: .bold, lines: 2)
            label.accessibilityIdentifier = "product.form.variant.name.\(index)"
            nameView = label
        } else {
            let field = UITextField()
            field.placeholder = "products.variants.namePlaceholder".localized()
            field.font = Utils.regularFont(size: DS.TextSize.input)
            field.textColor = DS.Color.text
            field.autocorrectionType = .no
            field.tag = index
            field.text = draft.name
            field.delegate = self
            field.accessibilityLabel = "products.variants.name".localized()
            field.accessibilityIdentifier = "product.form.variant.name.\(index)"
            field.addTarget(self, action: #selector(variantNameEdited(_:)), for: .editingChanged)
            let box = UIView()
            box.layer.cornerRadius = 12
            box.layer.borderWidth = 1
            box.layer.borderColor = V2.border.cgColor
            box.addSubview(field)
            field.snp.makeConstraints { make in
                make.leading.trailing.equalToSuperview().inset(12)
                make.top.bottom.equalToSuperview()
            }
            box.snp.makeConstraints { make in make.height.equalTo(48) }
            nameView = box
        }
        let caption = VariantFormLogic.rowCaption(draft).map { V2.label($0, size: DS.TextSize.secondary, color: DS.Color.textMuted) }
        let left = UIStackView(arrangedSubviews: [nameView] + (caption.map { [$0] } ?? []))
        left.axis = .vertical
        left.spacing = 4
        left.setContentHuggingPriority(UILayoutPriority(1), for: .horizontal)

        let quantity: UIView
        // A saved loại of a shop with several branches, and the product being edited, show their units; the loại screen edits them
        if draft.isExisting || (draft.isSaved && !tickRows.isEmpty) {
            let count = V2.label("\(draft.quantity)", size: DS.TextSize.name, weight: .bold)
            count.textAlignment = .right
            count.accessibilityIdentifier = "product.form.variant.quantity.\(index)"
            quantity = count
            count.snp.makeConstraints { make in make.width.equalTo(48) }
        } else {
            let stepper = V2Stepper(compact: true)
            stepper.minimum = VariantFormLogic.quantityFloor(draft)
            stepper.value = draft.quantity
            stepper.accessibilityIdentifier = "product.form.variant.stepper.\(index)"
            stepper.setContentHuggingPriority(.required, for: .horizontal)
            stepper.setContentCompressionResistancePriority(.required, for: .horizontal)
            stepper.snp.makeConstraints { make in make.width.equalTo(132) }
            stepper.onChange = { [weak self] value in
                guard let self, index < self.variantDrafts.count else { return }
                self.variantDrafts[index].quantity = value
                self.renderStockSection()
            }
            quantity = stepper
        }

        let accessory = UIButton(type: .system)
        accessory.tag = index
        accessory.tintColor = DS.Color.textMuted
        accessory.snp.makeConstraints { make in make.width.height.equalTo(DS.touchTarget) }
        if VariantFormLogic.canRemove(draft) {
            accessory.setImage(DS.symbol("xmark", DS.Icon.md, weight: .semibold), for: .normal)
            accessory.accessibilityLabel = "products.variants.remove".localized()
            accessory.accessibilityIdentifier = "product.form.variant.remove.\(index)"
            accessory.addTarget(self, action: #selector(removeVariantTapped(_:)), for: .touchUpInside)
        } else if draft.isSaved {
            accessory.setImage(DS.symbol("chevron.right", 16, weight: .semibold), for: .normal)
            accessory.accessibilityLabel = draft.name
            accessory.accessibilityIdentifier = "product.form.variant.open.\(index)"
            accessory.addTarget(self, action: #selector(openVariantTapped(_:)), for: .touchUpInside)
        } else {
            accessory.isEnabled = false
        }
        let row = UIStackView(arrangedSubviews: [left, quantity, accessory])
        row.alignment = .center
        row.spacing = 6
        return padded(row, top: 6, bottom: 6)
    }

    fileprivate func variantsDidChange(focus index: Int? = nil) {
        renderStockSection()
        renderVariantsBlock()
        guard let index else { return }
        view.layoutIfNeeded()
        let field = variantsBlock.allSubviews.compactMap { $0 as? UITextField }.first { $0.tag == index }
        field?.becomeFirstResponder()
    }

    @objc fileprivate func addVariantTapped() {
        view.endEditing(true)
        if variantDrafts.isEmpty {
            // The first tap: the product being edited becomes the first loại, one new loại follows (rule 10)
            let counts = stockCounts
            let quantity = tickRows.isEmpty ? (isEdit ? (counts?.total ?? 0) : quantityStepper.value) : BranchListing.total(tickRows)
            variantDrafts = VariantFormLogic.startDrafts(existing: product, quantity: quantity, renting: tickRows.isEmpty ? (counts?.rented ?? 0) : tickRows.reduce(0) { $0 + $1.renting })
            variantsDidChange(focus: 0)
        } else {
            variantDrafts.append(VariantDraft())
            variantsDidChange(focus: variantDrafts.count - 1)
        }
    }

    @objc fileprivate func variantNameEdited(_ field: UITextField) {
        guard field.tag < variantDrafts.count else { return }
        variantDrafts[field.tag].name = field.text ?? ""
    }

    @objc fileprivate func removeVariantTapped(_ sender: UIButton) {
        guard sender.tag < variantDrafts.count, VariantFormLogic.canRemove(variantDrafts[sender.tag]) else { return }
        view.endEditing(true)
        variantDrafts.remove(at: sender.tag)
        variantDrafts = VariantFormLogic.normalized(variantDrafts)
        variantsDidChange()
        if variantDrafts.isEmpty { renderStock() }
    }

    /// › on a saved loại: its screen. "Xong" brings the draft back; "Xoá loại" deletes it and closes the form (the list reloads)
    @objc fileprivate func openVariantTapped(_ sender: UIButton) {
        guard sender.tag < variantDrafts.count, let nav = navigationController else { return }
        view.endEditing(true)
        let index = sender.tag
        let outlet = ProductOutletChoice.outletId(userOutletId: userOutletId, product: product, merchantOutlets: merchantOutlets)
        let screen = ProductVariantViewController(draft: variantDrafts[index], mainName: nameField.text ?? "", perBranch: !tickRows.isEmpty,
                                                  showsPrices: showsPrices, outletId: outlet)
        screen.onDone = { [weak self] draft in
            guard let self, index < self.variantDrafts.count else { return }
            self.variantDrafts[index] = draft
            self.variantsDidChange()
        }
        screen.onDeleted = { [weak self] _ in
            NotificationCenter.default.post(name: .productVariantsDidChange, object: nil)
            self?.dismiss(animated: true)
        }
        nav.pushViewController(screen, animated: true)
    }
}

// MARK: - First-run guide (#1411)

extension ProductFormViewController: FirstRunCoachForm {
    func coachIsValid(_ bubble: CoachBubble) -> Bool {
        switch bubble {
        case .productPhoto:
            return FirstRunCoachRules.photoIsValid(count: photos.count)
        case .productName:
            return ProductFormValidator.isNameValid(nameField.text ?? "")
        case .productPrice:
            return FirstRunCoachRules.priceIsValid(perRental: MoneyInput.parse(perRentalField.text), perDay: MoneyInput.parse(perDayField.text))
        default:
            return false
        }
    }

    /// The barcode fills itself and the quantity starts at 1: neither is something the owner typed
    var coachHasInput: Bool {
        let typed = [nameField, perRentalField, perDayField, saleField, depositField, costField].contains { !($0.text ?? "").isEmpty }
        return typed || !photos.isEmpty || categoryId != nil || quantityStepper.value != 1
    }

    func coachWillShow(_ bubble: CoachBubble) {
        switch bubble {
        case .productName: nameField.becomeFirstResponder()
        case .productPrice: perRentalField.becomeFirstResponder()
        case .productSave: view.endEditing(true)
        default: break
        }
    }

    func coachOpenPhotoLibrary() {
        picker.sourceType = .photoLibrary
        present(picker, animated: true)
    }
}

extension ProductFormViewController: UIGestureRecognizerDelegate {
    /// #1411: a touch on the guide's bubble is not a tap outside a field: it would close the keyboard Tiếp has just moved to the next field
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        var view = touch.view
        while let current = view {
            if current is FirstRunCoachOverlayView { return false }
            view = current.superview
        }
        return true
    }
}

extension ProductFormViewController: UITextFieldDelegate {
    func textFieldDidBeginEditing(_ textField: UITextField) {
        DispatchQueue.main.async { [weak self] in self?.revealFocusedField() }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return true
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        if textField === barcodeField, let code = barcodeField.text?.trimmingCharacters(in: .whitespacesAndNewlines), !code.isEmpty,
           code != product?.barcode {
            checkBarcode(code)
        }
    }
}

extension ProductFormViewController: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [String: Any]) {
        picker.dismiss(animated: true)
        guard let image = info[UIImagePickerControllerOriginalImage] as? UIImage,
              photos.count < ProductFormValidator.maxPhotos else { return }
        photos.append(.local(image))
        renderPhotos()
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
    }
}

extension ProductFormViewController: QRCodeReaderViewControllerDelegate {
    func readerDidCancel(_ reader: QRCodeReaderViewController) {
        dismiss(animated: true)
    }

    func reader(_ reader: QRCodeReaderViewController, didScanResult result: QRCodeReaderResult) {
        reader.stopScanning()
        AudioServicesPlaySystemSound(1016)
        let code = result.value.trimmingCharacters(in: .whitespacesAndNewlines)
        dismiss(animated: true) { [weak self] in
            guard let self, !code.isEmpty else { return }
            self.barcodeField.text = code
            self.barcodeWarning.isHidden = true
            if code != self.product?.barcode { self.checkBarcode(code) }
        }
    }
}

private extension UIView {
    var allSubviews: [UIView] { subviews + subviews.flatMap { $0.allSubviews } }
}
