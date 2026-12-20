//
//  VariantPickerSheet.swift
//  POS ADBD
//
//  #1305 "Chọn loại" (spec rule 18): the + of a main product opens this sheet. Each loại shows its free units for the cart's
//  dates and a − n +; a loại with nothing free is dimmed unless the shop allows overlapping orders; "Thêm vào giỏ · N món"
//  puts the chosen loại in the cart. Scanning a loại's barcode skips the sheet (the Home screen adds it straight away).
//

import UIKit
import SnapKit

final class VariantPickerSheet: UIViewController {
    private let main: Product
    private let variants: [Product]
    /// Called after the loại are in the cart
    var onAdded: (() -> Void)?

    private var free: [Int: Int] = [:]
    private var quantities: [Int: Int] = [:]
    private var overlapAllowed = OverlapSetting.isAllowed
    private var generation = 0

    private let scroll = UIScrollView()
    private let list = UIStackView()
    private let addButton = V2.primaryButton("")
    private var rows: [Int: PickerRow] = [:]

    init(main: Product) {
        self.main = main
        self.variants = ProductVariants.variants(of: main)
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .pageSheet
        if let sheet = sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = DS.Radius.sheet
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface
        view.accessibilityIdentifier = "variant.picker"
        let title = V2.label("products.variants.pick".localized(), size: 18, weight: .bold)
        title.accessibilityTraits = UIAccessibilityTraitHeader
        let name = V2.label(ProductVariants.displayName(main), size: DS.TextSize.body, color: DS.Color.textMuted)
        name.lineBreakMode = .byTruncatingTail
        let header = UIStackView(arrangedSubviews: [title, name])
        header.axis = .vertical
        header.spacing = 4
        if let dates = CartSwitchText.dates(of: CartStore.shared.cart), CartStore.shared.cart.orderType == .rent {
            header.addArrangedSubview(V2.label(dates, size: DS.TextSize.secondary, color: DS.Color.textMuted))
        }

        list.axis = .vertical
        scroll.addSubview(list)
        list.snp.makeConstraints { make in
            make.edges.equalToSuperview()
            make.width.equalToSuperview()
        }
        for variant in variants {
            let row = PickerRow(variant: variant)
            row.onChange = { [weak self] id, value in
                self?.quantities[id] = value
                self?.refreshButton()
            }
            rows[ProductVariants.id(variant)] = row
            list.addArrangedSubview(row)
        }

        addButton.addTarget(self, action: #selector(addTapped), for: .touchUpInside)
        addButton.accessibilityIdentifier = "variant.picker.add"
        [header, scroll, addButton].forEach(view.addSubview)
        header.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(DS.Spacing.xl)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
        }
        addButton.snp.makeConstraints { make in
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalTo(view.safeAreaLayoutGuide).offset(-DS.Spacing.lg)
        }
        scroll.snp.makeConstraints { make in
            make.top.equalTo(header.snp.bottom).offset(8)
            make.leading.trailing.equalToSuperview()
            make.bottom.equalTo(addButton.snp.top).offset(-12)
        }
        refreshButton()
        loadAvailability()
        OverlapSetting.refresh { [weak self] allowed in
            self?.overlapAllowed = allowed
            self?.applyLimits()
        }
    }

    private var isRent: Bool { CartStore.shared.cart.orderType == .rent }

    /// The cart's dates (rent) or today (sale, or a cart without dates): the same batch call the cart makes
    private func loadAvailability() {
        let cart = CartStore.shared.cart
        let start: Date
        let end: Date
        if isRent, let pickup = cart.pickupPlanAt, let ret = cart.returnPlanAt {
            start = pickup
            end = ret
        } else {
            start = Date()
            end = start
        }
        generation += 1
        let token = generation
        let requests = variants.map { BatchProductRequest(productId: ProductVariants.id($0), quantity: 1) }
        OrderService.shared.loadBatchProductAvailability(products: requests, startDate: start, endDate: end,
                                                         outletId: CurrentOutlet.shared.id) { [weak self] response, _ in
            DispatchQueue.main.async {
                guard let self, token == self.generation, let results = response?.data?.results else { return }
                self.free = VariantPickLogic.free(from: results)
                self.applyLimits()
            }
        }
    }

    private func applyLimits() {
        for variant in variants {
            let id = ProductVariants.id(variant)
            rows[id]?.apply(free: free[id], overlapAllowed: overlapAllowed, isRent: isRent)
            quantities[id] = rows[id]?.quantity ?? 0
        }
        refreshButton()
    }

    private func refreshButton() {
        let total = VariantPickLogic.total(quantities)
        addButton.setTitle(VariantPickLogic.buttonTitle(total: total), for: .normal)
        addButton.isEnabled = total > 0
        addButton.alpha = total > 0 ? 1 : 0.4
    }

    @objc private func addTapped() {
        for variant in variants {
            let quantity = quantities[ProductVariants.id(variant)] ?? 0
            if quantity > 0 { ProductsCartBridge.add(variant, quantity: quantity) }
        }
        HapticFeedback.light()
        dismiss(animated: true) { [onAdded] in onAdded?() }
    }
}

/// One loại: its name, "Còn N" for the cart's days, and − n +
private final class PickerRow: UIView {
    private let variant: Product
    private let nameLabel = V2.label(size: DS.TextSize.input, weight: .bold)
    private let noteLabel = V2.label(size: DS.TextSize.secondary)
    private let stepper = V2Stepper(compact: true)
    var onChange: ((Int, Int) -> Void)?
    var quantity: Int { stepper.value }

    init(variant: Product) {
        self.variant = variant
        super.init(frame: .zero)
        let id = ProductVariants.id(variant)
        nameLabel.text = ProductVariants.variantLabel(variant)
        nameLabel.lineBreakMode = .byTruncatingTail
        noteLabel.isHidden = true
        let texts = UIStackView(arrangedSubviews: [nameLabel, noteLabel])
        texts.axis = .vertical
        texts.spacing = DS.Spacing.sm / 2
        stepper.minimum = 0
        stepper.value = 0
        stepper.setContentHuggingPriority(.required, for: .horizontal)
        stepper.setContentCompressionResistancePriority(.required, for: .horizontal)
        stepper.snp.makeConstraints { make in make.width.equalTo(132) }
        stepper.accessibilityIdentifier = "variant.picker.stepper.\(id)"
        stepper.onChange = { [weak self] value in self?.onChange?(id, value) }
        let row = UIStackView(arrangedSubviews: [texts, stepper])
        row.alignment = .center
        row.spacing = 12
        addSubview(row)
        row.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 10, left: DS.Spacing.lg, bottom: 10, right: DS.Spacing.lg))
            make.height.greaterThanOrEqualTo(DS.touchTarget)
        }
        let line = V2.divider()
        addSubview(line)
        line.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        accessibilityIdentifier = "variant.picker.row.\(id)"
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// The free units arrived (or the overlap setting did): the limit, the dim and the "Còn N" line
    func apply(free: Int?, overlapAllowed: Bool, isRent: Bool) {
        stepper.maximum = VariantPickLogic.maximum(free: free, overlapAllowed: overlapAllowed)
        let dimmed = VariantPickLogic.isDimmed(free: free, overlapAllowed: overlapAllowed)
        alpha = dimmed ? 0.45 : 1
        stepper.isUserInteractionEnabled = !dimmed
        if let note = CartV2Logic.availabilityNote(available: free, asked: max(1, stepper.value), isRent: isRent) {
            noteLabel.text = note.text
            noteLabel.textColor = note.tone == .ok ? V2.ok : (note.tone == .low ? V2.warn : V2.danger)
            noteLabel.isHidden = false
        } else {
            noteLabel.isHidden = true
        }
    }
}
