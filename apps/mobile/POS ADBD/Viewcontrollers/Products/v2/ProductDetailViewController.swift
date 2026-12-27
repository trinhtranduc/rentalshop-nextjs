//
//  ProductDetailViewController.swift
//  POS ADBD
//
//  Redesigned product detail (#373, flag `newProducts`, board SP-chi-tiet): photos, prices per rental / per day /
//  sale, rented and free units, and the product's orders.
//  #388: 7-day free strip (#642: 6 days + the "Lịch trống" calendar tile), order chips Sắp tới / Đang thuê / Đã xong, "Tất cả N", rows without a left bar.
//

import UIKit
import SnapKit

final class ProductDetailViewController: BaseViewControler {
    private var product: Product
    /// Rows and total per chip (Đã xong = RETURNED + COMPLETED)
    private var chipOrders: [ProductOrdersChip: [Order]] = [:]
    private var chipTotals: [ProductOrdersChip: Int] = [:]
    private var chip: ProductOrdersChip = .upcoming
    private var orders: [Order] { chipOrders[chip] ?? [] }
    private var ordersTotal = 0
    private var strip: [FreeStripDay] = []
    private var stripStock: Int?
    /// Bumped on each load; an older answer is dropped
    private var generation = 0
    var onSaved: ((Product) -> Void)?
    /// The product was deleted (#390): the list drops it
    var onDeleted: ((Int) -> Void)?
    private var deleteButton: UIButton?
    /// #1305: the 7-day strip's chooser ("Tất cả" or one loại) of a main product
    private var choice = VariantStripChoice.all
    private let variantsSection = UIStackView()
    private let chooserScroll = UIScrollView()
    private let chooserRow = UIStackView()
    /// The orders block, hidden for a main product (its orders belong to each loại: tap a loại)
    private var ordersViews: [UIView] = []

    private let scroll = UIScrollView()
    private let content = UIStackView()
    private let photos = UIScrollView()
    private let photoStack = UIStackView()
    private let pageLabel = V2.label(size: DS.TextSize.pill, weight: .bold, color: .white)
    private let nameLabel = V2.label(size: 22, weight: .bold, lines: 0)
    private let metaLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
    private let tiles = UIStackView()
    /// #1710: every tier of the day-block table (was one "Khối ngày" tile with the 1-day price)
    private let blockBox = UIStackView()
    /// #1710: "Trang shop đang hiện: …" (users who see prices, once the shop's settings were read)
    private let publicPriceBox = UIView()
    private let publicPriceTitle = V2.label(size: DS.TextSize.secondary, weight: .bold, lines: 0)
    private let publicPriceHint = V2.label(size: DS.TextSize.secondary, lines: 0)
    private let publicPriceDot = V2.label("●", size: DS.TextSize.pill)
    private let stockLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
    /// #1346: OUTLET_STAFF has no edit form, so the greyed "Hiện ở chi nhánh" line lives here (board B5b)
    private let listingLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
    private let stripRow = UIStackView()
    private let stripCaption = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
    private let ordersHeader = V2.label("products.detail.orders".localized(), size: DS.TextSize.name, weight: .bold)
    private let ordersCount = UIButton(type: .system)
    private let chipsRow = UIStackView()
    private let ordersStack = UIStackView()
    private let ordersEmpty = V2.label("products.detail.noOrders".localized(), size: DS.TextSize.body, color: DS.Color.textMuted)

    private var productId: Int { product.id ?? product.product_id }
    /// #1305: a main product (grouped list row) with the flag on
    private var isMain: Bool { ProductVariants.isOn && ProductVariants.isMain(product) }
    /// #1305: one loại opened from "Sản phẩm con": read only here, its main product edits it
    private var isVariantPage: Bool { ProductVariants.isOn && ProductVariants.isVariant(product) && !ProductVariants.isMain(product) }

    init(product: Product) {
        self.product = product
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        buildLayout()
        render()
        load()
        NotificationCenter.default.addObserver(self, selector: #selector(variantsChanged), name: .productVariantsDidChange, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    /// #1305: a loại was deleted; this page may show a product that no longer exists as it was: back to the list
    @objc private func variantsChanged() {
        guard ProductVariants.isOn else { return }
        navigationController?.popToRootViewController(animated: false)
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setNavigationBarHidden(true, animated: false)
        // #1710: what the public shop page shows for this product (the owner may have changed it on the web)
        PublicPriceSetting.refresh { [weak self] _ in self?.renderPublicPrice() }
    }

    // MARK: - Layout

    private func buildLayout() {
        let bottom = UIView()
        bottom.backgroundColor = .white
        let line = V2.divider()
        line.backgroundColor = DS.Color.border
        bottom.addSubview(line)
        // #642: only "Thêm vào giỏ"; "Lịch trống" is the calendar tile at the end of the day strip
        let addButton = V2.primaryButton("products.detail.addToCart".localized())
        addButton.addTarget(self, action: #selector(addToCart), for: .touchUpInside)
        let buttons = UIStackView(arrangedSubviews: [addButton])
        bottom.addSubview(buttons)
        view.addSubview(bottom)
        bottom.snp.makeConstraints { make in
            make.leading.trailing.equalTo(view.readableColumn()) // #973 centered column on iPad
            make.bottom.equalToSuperview()
        }
        line.snp.makeConstraints { make in make.top.leading.trailing.equalToSuperview() }
        buttons.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(12)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalTo(view.safeAreaLayoutGuide).offset(-8)
        }

        view.addSubview(scroll)
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.snp.makeConstraints { make in
            make.top.equalToSuperview()
            make.leading.trailing.equalTo(view.readableColumn())
            make.bottom.equalTo(bottom.snp.top)
        }
        content.axis = .vertical
        scroll.addSubview(content)
        content.snp.makeConstraints { make in
            make.edges.equalToSuperview()
            make.width.equalToSuperview()
        }

        // Photos with back / edit on top (in the hierarchy first: the buttons pin to the safe area)
        let photoBox = UIView()
        photoBox.backgroundColor = V2.chipFill
        content.addArrangedSubview(photoBox)
        photos.isPagingEnabled = true
        photos.showsHorizontalScrollIndicator = false
        photos.delegate = self
        photoStack.axis = .horizontal
        photos.addSubview(photoStack)
        photoBox.addSubview(photos)
        photoStack.snp.makeConstraints { make in
            make.edges.equalToSuperview()
            make.height.equalToSuperview()
        }
        photos.snp.makeConstraints { make in make.edges.equalToSuperview() }
        // #472: a tap on the photo opens it full screen
        photos.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(openPhotoViewer)))
        let back = roundButton(symbol: "chevron.left", title: nil, label: "Back".localized(), action: #selector(goBack))
        photoBox.addSubview(back)
        back.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(12)
            make.top.equalTo(view.safeAreaLayoutGuide).offset(8)
            make.width.height.equalTo(DS.touchTarget)
        }
        var trailingAnchorView: UIView?
        if ProductAccess.canEdit(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions), !isVariantPage {
            let edit = roundButton(symbol: "pencil", title: "products.detail.edit".localized(), label: "products.form.editTitle".localized(), action: #selector(editProduct))
            photoBox.addSubview(edit)
            edit.snp.makeConstraints { make in
                make.trailing.equalToSuperview().offset(-12)
                make.centerY.equalTo(back)
                make.height.equalTo(DS.touchTarget)
            }
            trailingAnchorView = edit
        }
        // #390: delete needs products.manage (never OUTLET_STAFF); the API refuses it too
        if ProductAccess.canDelete(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions), !isVariantPage {
            let delete = roundButton(symbol: "trash", title: "Delete".localized(), label: "Delete product".localized(), action: #selector(deleteTapped))
            delete.setTitleColor(DS.Status.late.text, for: .normal)
            delete.tintColor = DS.Status.late.text // #1792: the trash icon is red like the text
            photoBox.addSubview(delete)
            delete.snp.makeConstraints { make in
                if let trailingAnchorView {
                    make.trailing.equalTo(trailingAnchorView.snp.leading).offset(-8)
                } else {
                    make.trailing.equalToSuperview().offset(-12)
                }
                make.centerY.equalTo(back)
                make.height.equalTo(DS.touchTarget)
            }
            deleteButton = delete
        }
        pageLabel.backgroundColor = DS.Color.text.withAlphaComponent(0.6)
        pageLabel.layer.cornerRadius = 9
        pageLabel.clipsToBounds = true
        pageLabel.textAlignment = .center
        photoBox.addSubview(pageLabel)
        pageLabel.snp.makeConstraints { make in
            make.trailing.bottom.equalToSuperview().inset(10)
            make.height.equalTo(18)
            make.width.greaterThanOrEqualTo(36)
        }
        photoBox.snp.makeConstraints { make in
            // #973: capped on iPad, where 62% of the landscape width pushed the details off screen
            make.height.equalTo(scroll.snp.width).multipliedBy(0.62).priority(.high)
            make.height.lessThanOrEqualTo(PadLayout.heroMaxHeight)
        }

        // Name, meta, prices, stock
        stripRow.axis = .horizontal
        stripRow.distribution = .fillEqually
        stripRow.spacing = 4
        stripCaption.isHidden = true
        buildPriceExtras()
        buildChooser()
        let info = UIStackView(arrangedSubviews: [nameLabel, metaLabel, tiles, blockBox, publicPriceBox, stockLabel, listingLabel, chooserScroll, stripRow, stripCaption])
        info.axis = .vertical
        info.spacing = 6
        info.setCustomSpacing(10, after: metaLabel)
        info.setCustomSpacing(10, after: tiles)
        info.setCustomSpacing(10, after: blockBox)
        info.setCustomSpacing(10, after: publicPriceBox)
        info.setCustomSpacing(8, after: stockLabel)
        info.setCustomSpacing(10, after: chooserScroll)
        tiles.axis = .horizontal
        tiles.distribution = .fillEqually
        tiles.spacing = 8
        info.isLayoutMarginsRelativeArrangement = true
        info.layoutMargins = UIEdgeInsets(top: 14, left: DS.Spacing.lg, bottom: 14, right: DS.Spacing.lg)
        content.addArrangedSubview(info)
        let band = UIView()
        band.backgroundColor = DS.Color.background
        band.snp.makeConstraints { make in make.height.equalTo(8) }
        content.addArrangedSubview(band)

        // #1305: "Sản phẩm con (N)" of a main product
        variantsSection.axis = .vertical
        variantsSection.isHidden = true
        content.addArrangedSubview(variantsSection)

        // #519: "Lịch sử thay đổi" of the product (board LS-san-pham); #670: not for OUTLET_STAFF
        if ChangeHistoryLogic.currentUserCanView {
            let history = V2ValueRow(title: "history.title".localized())
            history.titleLabel.font = Utils.mediumFont(size: DS.TextSize.body)
            history.accessibilityIdentifier = "product.detail.history"
            history.addTarget(self, action: #selector(openHistory), for: .touchUpInside)
            content.addArrangedSubview(history)
            let historyBand = UIView()
            historyBand.backgroundColor = DS.Color.background
            historyBand.snp.makeConstraints { make in make.height.equalTo(8) }
            content.addArrangedSubview(historyBand)
        }

        // Orders
        ordersCount.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
        ordersCount.setTitleColor(DS.Color.primary, for: .normal)
        ordersCount.addTarget(self, action: #selector(openAllOrders), for: .touchUpInside)
        ordersCount.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(40) }
        let ordersTitle = UIStackView(arrangedSubviews: [ordersHeader, UIView(), ordersCount])
        ordersTitle.alignment = .center
        ordersTitle.isLayoutMarginsRelativeArrangement = true
        ordersTitle.layoutMargins = UIEdgeInsets(top: 8, left: DS.Spacing.lg, bottom: 0, right: DS.Spacing.lg)
        content.addArrangedSubview(ordersTitle)
        ordersViews.append(ordersTitle)
        chipsRow.axis = .horizontal
        chipsRow.spacing = 8
        chipsRow.alignment = .center
        for chip in ProductOrdersChip.allCases {
            let button = UIButton(type: .custom)
            button.tag = chip.rawValue
            button.titleLabel?.font = Utils.mediumFont(size: DS.TextSize.secondary)
            button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 12, bottom: 0, right: 12)
            button.layer.cornerRadius = 18
            button.addTarget(self, action: #selector(chipTapped(_:)), for: .touchUpInside)
            button.snp.makeConstraints { make in make.height.equalTo(36) }
            chipsRow.addArrangedSubview(button)
        }
        let chipsWrap = UIStackView(arrangedSubviews: [chipsRow, UIView()])
        chipsWrap.isLayoutMarginsRelativeArrangement = true
        chipsWrap.layoutMargins = UIEdgeInsets(top: 4, left: DS.Spacing.lg, bottom: 6, right: DS.Spacing.lg)
        content.addArrangedSubview(chipsWrap)
        ordersViews.append(chipsWrap)
        renderChips()
        ordersStack.axis = .vertical
        content.addArrangedSubview(ordersStack)
        ordersViews.append(ordersStack)
        ordersEmpty.isHidden = true
        let emptyWrap = UIStackView(arrangedSubviews: [ordersEmpty])
        emptyWrap.isLayoutMarginsRelativeArrangement = true
        emptyWrap.layoutMargins = UIEdgeInsets(top: 8, left: DS.Spacing.lg, bottom: 24, right: DS.Spacing.lg)
        content.addArrangedSubview(emptyWrap)
        ordersViews.append(emptyWrap)
    }

    // MARK: - Child products (#1305)

    /// "Tất cả" and one chip per loại, above the day strip (spec rule 23)
    private func buildChooser() {
        chooserRow.axis = .horizontal
        chooserRow.spacing = 8
        chooserRow.alignment = .center
        chooserScroll.showsHorizontalScrollIndicator = false
        chooserScroll.addSubview(chooserRow)
        chooserRow.snp.makeConstraints { make in
            make.edges.equalToSuperview()
            make.height.equalToSuperview()
        }
        chooserScroll.snp.makeConstraints { make in make.height.equalTo(36) }
        chooserScroll.isHidden = true
        chooserScroll.accessibilityIdentifier = "product.detail.chooser"
    }

    private func renderChooser() {
        chooserRow.arrangedSubviews.forEach { $0.removeFromSuperview() }
        guard isMain else {
            chooserScroll.isHidden = true
            return
        }
        chooserScroll.isHidden = false
        let items: [(VariantStripChoice, String)] = [(.all, "products.variants.all".localized())]
            + ProductVariants.variants(of: product).map { (VariantStripChoice.variant(ProductVariants.id($0)), ProductVariants.variantLabel($0)) }
        for (index, item) in items.enumerated() {
            let selected = item.0 == choice
            let button = UIButton(type: .custom)
            button.tag = index
            button.setTitle(item.1, for: .normal)
            button.titleLabel?.font = selected ? Utils.boldFont(size: DS.TextSize.secondary) : Utils.regularFont(size: DS.TextSize.secondary)
            button.setTitleColor(selected ? .white : DS.Color.text, for: .normal)
            button.backgroundColor = selected ? DS.Color.text : .white
            button.layer.borderWidth = selected ? 0 : 1
            button.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
            button.layer.cornerRadius = 18
            button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 14, bottom: 0, right: 14)
            button.accessibilityTraits = selected ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton
            button.accessibilityIdentifier = "product.detail.chooser.\(index)"
            button.addTarget(self, action: #selector(chooserTapped(_:)), for: .touchUpInside)
            button.snp.makeConstraints { make in make.height.equalTo(36) }
            chooserRow.addArrangedSubview(button)
        }
    }

    @objc private func chooserTapped(_ sender: UIButton) {
        let options: [VariantStripChoice] = [.all] + ProductVariants.variants(of: product).map { .variant(ProductVariants.id($0)) }
        guard sender.tag < options.count, options[sender.tag] != choice else { return }
        choice = options[sender.tag]
        renderChooser()
        loadStrip(productId: productId, token: generation)
    }

    /// "Sản phẩm con (N)": each loại with its numbers (rule 23); a tap opens that loại's own page (orders, calendar)
    private func renderVariants() {
        variantsSection.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let list = isMain ? ProductVariants.variants(of: product) : []
        variantsSection.isHidden = list.isEmpty
        guard !list.isEmpty else { return }
        let title = V2.label(ProductVariants.sectionTitle(list.count), size: DS.TextSize.name, weight: .bold)
        title.accessibilityTraits = UIAccessibilityTraitHeader
        title.accessibilityIdentifier = "product.detail.variants.title"
        let head = UIStackView(arrangedSubviews: [title])
        head.isLayoutMarginsRelativeArrangement = true
        head.layoutMargins = UIEdgeInsets(top: 14, left: DS.Spacing.lg, bottom: 6, right: DS.Spacing.lg)
        variantsSection.addArrangedSubview(head)
        let outletId = CurrentOutlet.shared.id
        for (index, variant) in list.enumerated() {
            let counts = ProductVariants.counts(variant, outletId: outletId)
            let name = V2.label(ProductVariants.variantLabel(variant), size: DS.TextSize.input, weight: .bold)
            name.lineBreakMode = .byTruncatingTail
            let free = V2.label(String(format: "products.cart.left".localized(), counts.free), size: DS.TextSize.secondary, weight: .bold,
                                color: counts.free <= 0 ? V2.danger : (counts.free == 1 ? V2.warn : V2.ok))
            free.setContentHuggingPriority(.required, for: .horizontal)
            let top = UIStackView(arrangedSubviews: [name, free])
            top.spacing = 8
            let numbers = V2.label(String(format: "products.stock.summary".localized(), counts.rented, counts.free, counts.total),
                                   size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
            var lines: [UIView] = [top, numbers]
            if let code = variant.barcode, !code.isEmpty {
                lines.append(V2.label(code, size: DS.TextSize.secondary, color: DS.Color.textMuted))
            }
            let texts = UIStackView(arrangedSubviews: lines)
            texts.axis = .vertical
            texts.spacing = DS.Spacing.sm / 2
            let chevron = UIImageView(image: DS.symbol("chevron.right", 14, weight: .semibold))
            chevron.tintColor = DS.Color.textMuted
            chevron.setContentHuggingPriority(.required, for: .horizontal)
            let row = UIControl()
            row.tag = index
            row.accessibilityIdentifier = "product.detail.variant.\(index)"
            let inner = UIStackView(arrangedSubviews: [texts, chevron])
            inner.alignment = .center
            inner.spacing = 8
            inner.isUserInteractionEnabled = false
            row.addSubview(inner)
            inner.snp.makeConstraints { make in
                make.edges.equalToSuperview().inset(UIEdgeInsets(top: 10, left: DS.Spacing.lg, bottom: 10, right: DS.Spacing.lg))
            }
            let line = V2.divider()
            row.addSubview(line)
            line.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
            row.isAccessibilityElement = true
            row.accessibilityTraits = UIAccessibilityTraitButton
            row.accessibilityLabel = [ProductVariants.variantLabel(variant), String(format: "products.cart.left".localized(), counts.free)].joined(separator: ", ")
            row.addTarget(self, action: #selector(variantRowTapped(_:)), for: .touchUpInside)
            variantsSection.addArrangedSubview(row)
        }
        let band = UIView()
        band.backgroundColor = DS.Color.background
        band.snp.makeConstraints { make in make.height.equalTo(8) }
        variantsSection.addArrangedSubview(band)
    }

    @objc private func variantRowTapped(_ sender: UIControl) {
        let list = ProductVariants.variants(of: product)
        guard sender.tag < list.count else { return }
        let detail = ProductDetailViewController(product: list[sender.tag])
        detail.hidesBottomBarWhenPushed = true
        navigationController?.pushViewController(detail, animated: true)
    }

    private func roundButton(symbol: String?, title: String?, label: String, action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        if let symbol {
            button.setImage(DS.symbol(symbol, DS.Icon.md, weight: .semibold), for: .normal)
        }
        if let title {
            button.setTitle(title, for: .normal)
            button.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
            if symbol != nil {
                // #1792: icon + text. 6pt between them; the insets keep the button's 16pt sides
                let gap: CGFloat = 6
                button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 14 + gap, bottom: 0, right: 16)
                button.imageEdgeInsets = UIEdgeInsets(top: 0, left: -gap, bottom: 0, right: gap)
                button.titleEdgeInsets = UIEdgeInsets(top: 0, left: gap, bottom: 0, right: -gap)
            } else {
                button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
            }
        }
        button.tintColor = DS.Color.text
        button.setTitleColor(DS.Color.text, for: .normal)
        button.backgroundColor = UIColor.white.withAlphaComponent(0.92)
        button.layer.cornerRadius = DS.touchTarget / 2
        button.accessibilityLabel = label
        button.addTarget(self, action: action, for: .touchUpInside)
        return button
    }

    // MARK: - Render

    private func render() {
        nameLabel.text = isMain ? ProductVariants.displayName(product) : product.name
        // #1305: a main product has no barcode of its own (each loại has one)
        var meta = [product.category?.name, isMain ? nil : product.barcode].compactMap { $0 }.filter { !$0.isEmpty }
        if let deposit = product.deposit, deposit > 0 {
            meta.append(String(format: "products.detail.deposit".localized(), MoneyFormatter.format(deposit)))
        }
        // #887: Giá vốn for roles that may see prices (never OUTLET_STAFF)
        let showsPrices = ProductAccess.showsPriceFields(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions)
        if let cost = ProductCostPrice.shown(product, showsPrices: showsPrices) {
            // Non-breaking spaces: "Giá vốn 700.000" wraps as one piece
            meta.append(("product.form.costPrice".localized() + " " + MoneyFormatter.format(cost)).replacingOccurrences(of: " ", with: "\u{00A0}"))
        }
        metaLabel.text = meta.joined(separator: " · ")
        metaLabel.isHidden = meta.isEmpty

        tiles.arrangedSubviews.forEach { $0.removeFromSuperview() }
        // #1710: the day-block table is its own box under the tiles (every tier), no longer a "Khối ngày" tile
        let prices: [(String, Double?)] = [
            ("products.price.perRental".localized(), ProductPricing.perRental(product)),
            ("products.price.perDay".localized(), ProductPricing.perDay(product)),
            ("products.price.sale".localized(), ProductPricing.sale(product)),
        ]
        for (title, value) in prices {
            guard let value else { continue }
            tiles.addArrangedSubview(priceTile(title: title, value: value))
        }
        tiles.isHidden = tiles.arrangedSubviews.isEmpty
        renderBlockTable()
        renderPublicPrice()

        // Outlet users see their outlet; a merchant without an outlet sees the totals
        var counts = ProductStock.counts(product, outletId: CurrentOutlet.shared.id)
        if isMain {
            // #1305: the sum of the loại
            let all = ProductVariants.variants(of: product).map { ProductVariants.counts($0, outletId: CurrentOutlet.shared.id) }
            counts = ProductStockCounts(total: all.reduce(0) { $0 + $1.total }, rented: all.reduce(0) { $0 + $1.rented },
                                        free: all.reduce(0) { $0 + $1.free })
        }
        stockLabel.text = String(format: "products.stock.summary".localized(), counts.rented, counts.free, counts.total)
        renderListing()
        renderChooser()
        renderVariants()
        ordersViews.forEach { $0.isHidden = isMain }
        renderStrip()

        photoStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let urls = ProductImages.viewerUrls(product)
        if urls.isEmpty {
            let empty = UIImageView(image: UIImage(systemName: "tshirt", withConfiguration: UIImage.SymbolConfiguration(pointSize: 56, weight: .light)))
            empty.tintColor = DS.Color.textMuted
            empty.contentMode = .center
            photoStack.addArrangedSubview(empty)
            empty.snp.makeConstraints { make in make.width.equalTo(photos) }
        }
        for url in urls {
            let image = UIImageView()
            // #973: the iPad photo box is wider than tall: show the whole photo instead of cropping it
            image.contentMode = PadLayout.isPad ? .scaleAspectFit : .scaleAspectFill
            image.clipsToBounds = true
            image.isAccessibilityElement = true
            image.accessibilityLabel = product.name
            image.accessibilityHint = "products.image.view.hint".localized()
            image.accessibilityTraits = UIAccessibilityTraitImage | UIAccessibilityTraitButton
            V2.setImage(image, url: url)
            photoStack.addArrangedSubview(image)
            image.snp.makeConstraints { make in make.width.equalTo(photos) }
        }
        pageLabel.isHidden = urls.count < 2
        pageLabel.text = " 1/\(urls.count) "
    }

    /// #1346: only for OUTLET_STAFF, and only when the product has rows at two or more branches (as the web)
    private func renderListing() {
        let role = ProductAccess.currentRole
        guard role == .outletStaff, let own = CurrentOutlet.shared.id,
              BranchListing.showsTick(role: role, activeOutletCount: 0, productOutletRows: product.outletStock?.count ?? 0) else {
            listingLabel.isHidden = true
            return
        }
        let mark = BranchListing.isListed(product, outletId: own) ? "☑" : "☐"
        listingLabel.text = "\("products.listing.title".localized()): \(mark) \(CurrentOutlet.shared.name ?? "") · \("products.listing.ownerOnly".localized())"
        listingLabel.accessibilityIdentifier = "product.detail.listing"
        listingLabel.alpha = 0.6
        listingLabel.isHidden = false
    }

    private func buildPriceExtras() {
        blockBox.axis = .vertical
        blockBox.spacing = 0
        blockBox.isLayoutMarginsRelativeArrangement = true
        blockBox.layoutMargins = UIEdgeInsets(top: 10, left: 12, bottom: 4, right: 12)
        blockBox.layer.cornerRadius = 12
        blockBox.layer.borderWidth = 1
        blockBox.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
        blockBox.accessibilityIdentifier = "product.detail.blockTable"
        blockBox.isHidden = true

        publicPriceBox.layer.cornerRadius = 10
        publicPriceBox.isHidden = true
        publicPriceBox.isAccessibilityElement = true
        publicPriceBox.accessibilityIdentifier = "product.detail.publicPrice"
        publicPriceDot.setContentHuggingPriority(.required, for: .horizontal)
        let texts = UIStackView(arrangedSubviews: [publicPriceTitle, publicPriceHint])
        texts.axis = .vertical
        texts.spacing = 2
        let row = UIStackView(arrangedSubviews: [publicPriceDot, texts])
        row.spacing = 8
        row.alignment = .firstBaseline
        publicPriceBox.addSubview(row)
        row.snp.makeConstraints { make in make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: 10, bottom: 8, right: 10)) }
    }

    /// #1710: "BẢNG GIÁ BLOCK NGÀY", one row per tier, then what happens past the last tier
    private func renderBlockTable() {
        blockBox.arrangedSubviews.forEach { $0.removeFromSuperview() }
        guard let table = ProductPricing.block(product) else {
            blockBox.isHidden = true
            return
        }
        let header = V2.label("products.detail.blockTable".localized().uppercased(), size: DS.TextSize.pill, weight: .bold, color: DS.Color.textMuted)
        blockBox.addArrangedSubview(header)
        blockBox.setCustomSpacing(4, after: header)
        func row(_ left: String, _ right: String, muted: Bool, divider: Bool) {
            let l = V2.label(left, size: DS.TextSize.body, color: muted ? DS.Color.textMuted : DS.Color.text)
            let r = V2.label(right, size: DS.TextSize.body, weight: muted ? .regular : .medium, color: muted ? DS.Color.textMuted : DS.Color.text)
            r.textAlignment = .right
            r.setContentCompressionResistancePriority(.required, for: .horizontal)
            let line = UIStackView(arrangedSubviews: [l, r])
            line.spacing = 8
            line.isLayoutMarginsRelativeArrangement = true
            line.layoutMargins = UIEdgeInsets(top: 7, left: 0, bottom: 7, right: 0)
            line.isAccessibilityElement = true
            line.accessibilityLabel = left + ", " + right
            if divider {
                let rule = V2.divider()
                line.addSubview(rule)
                rule.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
            }
            blockBox.addArrangedSubview(line)
        }
        for tier in ProductPublicPrice.tierRows(table) {
            row(String(format: "products.detail.blockTable.day".localized(), tier.days), MoneyFormatter.format(tier.price), muted: false, divider: true)
        }
        let beyond = ProductPublicPrice.beyond(table)
        row(String(format: "products.detail.blockTable.beyond".localized(), beyond.lastDay),
            beyond.extraPerDay.map { String(format: "products.detail.blockTable.extra".localized(), MoneyFormatter.format($0)) }
                ?? "products.detail.blockTable.hold".localized(),
            muted: true, divider: false)
        blockBox.isHidden = false
    }

    /// #1710: what the public shop page shows for this product; only for users who see prices, once the settings are known
    private func renderPublicPrice() {
        let showsPrices = ProductAccess.showsPriceFields(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions)
        guard showsPrices, let status = ProductPublicPrice.status(product, settings: PublicPriceSetting.cached) else {
            publicPriceBox.isHidden = true
            return
        }
        let pill = status.tone == .ok ? DS.Status.done : DS.Status.waiting
        publicPriceBox.backgroundColor = pill.fill
        publicPriceDot.textColor = pill.text
        publicPriceTitle.textColor = pill.text
        publicPriceHint.textColor = pill.text
        publicPriceTitle.text = String(format: "products.detail.publicPrice".localized(), status.value)
        publicPriceHint.text = status.hint
        publicPriceHint.isHidden = status.hint == nil
        publicPriceBox.accessibilityLabel = [publicPriceTitle.text, status.hint].compactMap { $0 }.joined(separator: ". ")
        publicPriceBox.isHidden = false
    }

    private func priceTile(title: String, value: Double) -> UIView {
        let box = UIView()
        box.layer.cornerRadius = 12
        box.layer.borderWidth = 1
        box.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
        let t = V2.label(title, size: DS.TextSize.secondary, color: DS.Color.textMuted)
        let v = V2.label(MoneyFormatter.format(value), size: DS.TextSize.name, weight: .bold)
        v.adjustsFontSizeToFitWidth = true
        v.minimumScaleFactor = 0.7
        let stack = UIStackView(arrangedSubviews: [t, v])
        stack.axis = .vertical
        box.addSubview(stack)
        stack.snp.makeConstraints { make in make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: 10, bottom: 8, right: 10)) }
        box.isAccessibilityElement = true
        box.accessibilityLabel = "\(title), \(v.text ?? "")"
        return box
    }

    /// #642: 6 day tiles (today first) once the calendar answered, then the calendar tile that opens "Lịch trống".
    /// Before the answer (or without one) the old stock line shows and the tile keeps its place at the end.
    private func renderStrip() {
        stripRow.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let days = Array(strip.prefix(Self.stripDays))
        let shown = !days.isEmpty
        stripCaption.isHidden = !shown
        stockLabel.isHidden = shown
        if shown {
            for day in days {
                let (fill, text): (UIColor, UIColor)
                switch day.tone {
                case .none: (fill, text) = (UIColor(hexString: "FEE2E2"), UIColor(hexString: "991B1B"))
                case .low: (fill, text) = (UIColor(hexString: "FFEDD5"), UIColor(hexString: "9A3412"))
                case .ok: (fill, text) = (UIColor(hexString: "D1FAE5"), UIColor(hexString: "065F46"))
                }
                let dayLabel = V2.label(day.day, size: DS.TextSize.pill, color: text)
                let freeLabel = V2.label("\(day.free)", size: DS.TextSize.body, weight: .bold, color: text)
                [dayLabel, freeLabel].forEach { $0.textAlignment = .center }
                let cell = UIStackView(arrangedSubviews: [dayLabel, freeLabel])
                cell.axis = .vertical
                cell.isLayoutMarginsRelativeArrangement = true
                cell.layoutMargins = UIEdgeInsets(top: 5, left: 0, bottom: 5, right: 0)
                cell.backgroundColor = fill
                cell.layer.cornerRadius = 10
                if day.isToday {
                    cell.layer.borderWidth = 2
                    cell.layer.borderColor = DS.Color.text.cgColor
                }
                cell.isAccessibilityElement = true
                cell.accessibilityLabel = "\(day.day): \(day.free)"
                stripRow.addArrangedSubview(cell)
            }
            stripCaption.text = String(format: "products.detail.strip.caption".localized(), stripStock ?? 0)
        } else {
            (0..<Self.stripDays).forEach { _ in stripRow.addArrangedSubview(UIView()) }
        }
        stripRow.addArrangedSubview(calendarTile())
    }

    private static let stripDays = 6

    /// White tile, 1.5 pt accent border, calendar icon; same size as a day tile
    private func calendarTile() -> UIView {
        let tile = UIButton(type: .system)
        tile.setImage(DS.symbol("calendar", DS.Icon.lg, weight: .medium), for: .normal)
        tile.tintColor = DS.Color.primary
        tile.backgroundColor = .white
        tile.layer.cornerRadius = 10
        tile.layer.borderWidth = 1.5
        tile.layer.borderColor = DS.Color.primary.cgColor
        tile.accessibilityLabel = "products.detail.freeCalendar".localized()
        tile.accessibilityIdentifier = "product.detail.calendar"
        tile.addTarget(self, action: #selector(openCalendar), for: .touchUpInside)
        tile.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(DS.touchTarget) }
        return tile
    }

    private func renderChips() {
        for case let button as UIButton in chipsRow.arrangedSubviews {
            guard let chip = ProductOrdersChip(rawValue: button.tag) else { continue }
            let selected = chip == self.chip
            let count = chipTotals[chip].map { " \($0)" } ?? ""
            button.setTitle(chip.titleKey.localized() + count, for: .normal)
            button.titleLabel?.font = selected ? Utils.boldFont(size: DS.TextSize.secondary) : Utils.regularFont(size: DS.TextSize.secondary)
            button.setTitleColor(selected ? .white : DS.Color.text, for: .normal)
            button.backgroundColor = selected ? DS.Color.text : .white
            button.layer.borderWidth = selected ? 0 : 1
            button.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
            button.accessibilityTraits = selected ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton
        }
    }

    private func renderOrders() {
        ordersStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        for (index, order) in orders.enumerated() {
            ordersStack.addArrangedSubview(orderRow(order, index: index))
        }
        ordersEmpty.isHidden = !orders.isEmpty
        ordersCount.setTitle(ordersTotal > 0 ? String(format: "products.detail.ordersCount".localized(), ordersTotal) : nil, for: .normal)
        ordersCount.isHidden = ordersTotal == 0
        renderChips()
    }

    /// #891 (owner): the order list row, plus "× qty" of this product before the total
    private func orderRow(_ order: Order, index: Int) -> UIView {
        let row = UIControl()
        row.tag = index
        row.addTarget(self, action: #selector(orderTapped(_:)), for: .touchUpInside)
        let cell = OrderRowCell.standalone()
        cell.showsItems = false // #1740: the whole row is one button here; its "Xem tất cả" list has the chip
        cell.configure(.order(order, lateDays: 0),
                       context: .productOrders(quantity: ProductDetailV2Logic.quantity(of: productId, in: order)),
                       hidesMoney: OrdersHomeLogic.hidesMoney(role: User.current()?.role,
                                                               hideForStaff: Utils.shouldHideFinancialDataForStaff()))
        cell.isUserInteractionEnabled = false
        row.addSubview(cell)
        cell.snp.makeConstraints { make in make.edges.equalToSuperview() }
        row.isAccessibilityElement = true
        row.accessibilityTraits = UIAccessibilityTraitButton
        row.accessibilityLabel = [order.customerName, "#\(order.orderNumber)"].compactMap { $0 }.joined(separator: ", ")
        return row
    }

    // MARK: - Data

    private func load() {
        generation += 1
        let token = generation
        let id = productId
        guard id > 0 else { return }
        let wasMain = isMain
        let reload: (Int, @escaping (Product?, NSError?) -> Void) -> Void = wasMain
            ? { ProductService.shared.loadMainProduct(productId: $0, completion: $1) }
            : { ProductService.shared.loadProduct(productId: $0, completion: $1) }
        reload(id) { [weak self] latest, _ in
            DispatchQueue.main.async {
                guard let self, token == self.generation, let latest else { return }
                self.product = latest
                self.render()
            }
        }
        loadStrip(productId: id, token: token)
        // #1305: the orders of a main product are those of its loại (tap one); nothing to load here
        if wasMain { return }
        // "Tất cả N": every order of the product
        OrderService.shared.loadOrders(productIds: nil, productId: id, keyword: nil, page: 1, limit: 1,
                                       sortBy: "createdAt", sortOrder: "desc") { [weak self] response, _ in
            DispatchQueue.main.async {
                guard let self, token == self.generation, let total = response?.data?.total else { return }
                self.ordersTotal = total
                self.renderOrders()
            }
        }
        // One call per status of each chip
        let group = DispatchGroup()
        var lists: [OrderStatus: [Order]] = [:]
        var totals: [OrderStatus: Int] = [:]
        var failure: NSError?
        for status in ProductOrdersChip.allCases.flatMap({ chip in chip.statuses.map { (chip, $0) } }) {
            group.enter()
            OrderService.shared.loadOrders(productIds: nil, productId: id, keyword: nil, page: 1, limit: 20,
                                           sortBy: status.0.sortBy, sortOrder: status.0.sortOrder, status: status.1) { response, error in
                DispatchQueue.main.async {
                    if let error { failure = error }
                    lists[status.1] = response?.data?.orders ?? []
                    totals[status.1] = response?.data?.total ?? response?.data?.orders.count ?? 0
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self, token == self.generation else { return }
            for chip in ProductOrdersChip.allCases {
                let rows = chip.statuses.map { lists[$0] ?? [] }
                self.chipOrders[chip] = chip == .done ? ProductDetailV2Logic.mergeDone(rows) : rows.flatMap { $0 }
                self.chipTotals[chip] = chip.statuses.reduce(0) { $0 + (totals[$1] ?? 0) }
            }
            self.ordersEmpty.text = failure?.localizedDescription ?? "products.detail.noOrders".localized()
            self.renderOrders()
        }
    }

    /// Free units for today and the next 6 days, in shop-zone day keys (#596).
    /// #1305: a main product asks every loại of the chooser and adds the days up ("Tất cả" = sum)
    private func loadStrip(productId: Int, token: Int) {
        let todayKey = DayFormatter.key(Date())
        let keys = ProductDetailV2Logic.weekKeys(from: todayKey)
        guard let from = keys.first, let to = keys.last else { return }
        var params: [String: Any] = ["from": from, "to": to]
        if let outletId = CurrentOutlet.shared.id { params["outletId"] = outletId }
        let ids = isMain ? VariantStripChoice.ids(choice, in: product) : [productId]
        let group = DispatchGroup()
        var perVariant: [[String: Int]] = []
        var stock = 0
        var answered = false
        for id in ids {
            group.enter()
            OrderService.shared.performGET(path: "/api/products/\(id)/availability-calendar", parameters: params,
                                           responseType: AvailabilityCalendarResponse.self,
                                           context: "ProductDetail.strip") { response, _ in
                DispatchQueue.main.async {
                    if let data = response?.data, let days = data.days {
                        var available: [String: Int] = [:]
                        days.forEach { available[$0.date] = $0.available }
                        perVariant.append(available)
                        stock += data.stock ?? 0
                        answered = true
                    }
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self, token == self.generation, answered else { return }
            self.strip = ProductDetailV2Logic.strip(todayKey: todayKey, available: VariantStripChoice.sum(perVariant))
            self.stripStock = stock
            self.renderStrip()
        }
    }

    // MARK: - Actions

    @objc private func goBack() {
        navigationController?.popViewController(animated: true)
    }

    @objc private func editProduct() {
        let form = ProductFormViewController(product: product)
        form.onSaved = { [weak self] saved in
            guard let self else { return }
            self.product = saved
            self.render()
            self.load()
            self.onSaved?(saved)
        }
        V2.presentForm(form, from: self)
    }

    /// Confirm sheet, then DELETE /api/products/{id}. A 409 PRODUCT_HAS_OPEN_ORDERS arrives as a localized NSError.
    @objc private func deleteTapped() {
        let sheet = UIAlertController(title: "products.detail.deleteTitle".localized(),
                                      message: String(format: "products.detail.deleteMessage".localized(), ProductVariants.displayName(product)),
                                      preferredStyle: .actionSheet)
        sheet.addAction(UIAlertAction(title: "Delete product".localized(), style: .destructive) { [weak self] _ in
            self?.performDelete()
        })
        sheet.addAction(UIAlertAction(title: "Cancel".localized(), style: .cancel))
        // #973: a nil deleteButton used to leave the iPad popover without an anchor (crash)
        sheet.popoverPresentationController?.anchor(to: deleteButton, fallback: view)
        present(sheet, animated: true)
    }

    private func performDelete() {
        let id = productId
        showProgressText(text: "")
        // #1305: deleting a main product deletes every loại (`DELETE /api/product-groups/{id}`)
        let delete: (@escaping (NSError?) -> Void) -> Void = { [product, isMain] done in
            if isMain, let groupId = product.group?.id {
                ProductService.shared.deleteGroup(groupId: groupId, completion: done)
            } else {
                ProductService.shared.deleteProduct(productId: id, completion: done)
            }
        }
        delete { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                if let error {
                    UIAlertController.errorAlert(parent: self, error: error)
                    return
                }
                self.onDeleted?(id)
                let list = self.navigationController?.viewControllers.dropLast().last as? BaseViewControler
                self.navigationController?.popViewController(animated: true)
                list?.showToast(message: "products.detail.deleted".localized())
            }
        }
    }

    @objc private func addToCart() {
        // #1305: a main product asks which loại ("Chọn loại")
        if isMain {
            let sheet = VariantPickerSheet(main: product)
            sheet.onAdded = { [weak self] in
                self?.showToast(message: "Added to cart".localized(), icon: UIImage(systemName: "checkmark.circle.fill"))
            }
            present(sheet, animated: true)
            return
        }
        ProductsCartBridge.add(product)
        HapticFeedback.light()
        showToast(message: "Added to cart".localized(), icon: UIImage(systemName: "checkmark.circle.fill"))
    }

    /// #642: the new "Lịch trống" month screen, with the open orders this screen already loaded
    @objc private func openCalendar() {
        let loaded = chipTotals.isEmpty ? nil : (chipOrders[.upcoming] ?? []) + (chipOrders[.renting] ?? [])
        // #1305: a main product opens the calendar of the loại chosen above (the first loại under "Tất cả")
        var calendarProduct = product
        if isMain, case .variant(let id) = choice, let chosen = ProductVariants.variants(of: product).first(where: { ProductVariants.id($0) == id }) {
            calendarProduct = chosen
        }
        let calendar = ProductCalendarViewController(product: calendarProduct, orders: isMain ? nil : loaded)
        calendar.hidesBottomBarWhenPushed = true
        calendar.onAdded = { [weak self] in
            self?.showToast(message: "Added to cart".localized(), icon: UIImage(systemName: "checkmark.circle.fill"))
        }
        navigationController?.pushViewController(calendar, animated: true)
    }

    /// #519: read-only change history of this product
    @objc private func openHistory() {
        guard ChangeHistoryLogic.currentUserCanView else { return }
        let barcode = product.barcode?.trimmingCharacters(in: .whitespaces)
        let history = ChangeHistoryViewController(subject: .product(id: productId, name: product.name ?? "",
                                                                    barcode: (barcode ?? "").isEmpty ? nil : barcode))
        history.hidesBottomBarWhenPushed = true
        navigationController?.pushViewController(history, animated: true)
    }

    @objc private func chipTapped(_ sender: UIButton) {
        guard let chip = ProductOrdersChip(rawValue: sender.tag), chip != self.chip else { return }
        self.chip = chip
        renderOrders()
    }

    @objc private func openAllOrders() {
        let list = OverviewRankingOrdersViewController(filter: .product(id: productId, name: product.name ?? ""),
                                                       startDate: nil, endDate: nil, periodSubtitle: "All time".localized())
        list.hidesBottomBarWhenPushed = true
        navigationController?.pushViewController(list, animated: true)
    }

    @objc private func orderTapped(_ sender: UIControl) {
        guard sender.tag < orders.count else { return }
        openOrder(orders[sender.tag].id)
    }

    private func openOrder(_ orderId: Int) {
        showProgressText(text: "Loading...".localized())
        OrderService.shared.loadOrderDetail(orderId: orderId) { [weak self] detail, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                if let error {
                    UIAlertController.errorAlert(parent: self, error: error)
                    return
                }
                guard let detail else { return }
                let preview = OrderDetailRouter.detailController(for: Order.from(detail: detail), delegate: self)
                self.navigationController?.pushViewController(preview, animated: true)
            }
        }
    }
}

extension ProductDetailViewController {
    /// #472: the full-screen viewer at the photo on screen
    @objc fileprivate func openPhotoViewer() {
        let page = photos.bounds.width > 0 ? Int(round(photos.contentOffset.x / photos.bounds.width)) : 0
        guard let request = ProductImages.detailTap(product, page: page) else { return }
        present(ImageViewerViewController(request: request), animated: true)
    }
}

extension ProductDetailViewController: UIScrollViewDelegate {
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
        guard scrollView === photos, scrollView.bounds.width > 0 else { return }
        let page = Int(round(scrollView.contentOffset.x / scrollView.bounds.width)) + 1
        pageLabel.text = " \(page)/\(photoStack.arrangedSubviews.count) "
    }
}

extension ProductDetailViewController: PreviewViewControllerDelegate {
    func didCompleteOrder(sender: PreviewViewController, updatedOrder: Order?) {
        load()
    }
}
