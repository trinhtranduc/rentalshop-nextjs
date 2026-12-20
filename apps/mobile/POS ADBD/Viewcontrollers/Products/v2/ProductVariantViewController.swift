//
//  ProductVariantViewController.swift
//  POS ADBD
//
//  #1305 the screen of one loại (spec rule 22), opened with › on a saved loại of the product form: its name, quantity
//  (a field per branch in a shop with several), barcode (type or scan), the switch "Giá riêng cho loại này" with its prices
//  (not for roles without prices), and "Xoá loại". "Xong" hands the edited draft back to the form, which saves it with the
//  main product; "Xoá loại" deletes at once, after asking.
//

import UIKit
import SnapKit
import QRCodeReader
import AVFoundation
import AudioToolbox

final class ProductVariantViewController: BaseViewControler {
    private var draft: VariantDraft
    private let mainName: String
    /// A branch row per active branch (an owner with several branches) instead of one quantity
    private let perBranch: Bool
    private let showsPrices: Bool
    private let outletId: Int?
    /// Quantity per branch as it is on screen
    private var branchStocks: [(outletId: Int, name: String, stock: Int, renting: Int, saved: Int)] = []

    /// "Xong": the form takes the draft
    var onDone: ((VariantDraft) -> Void)?
    /// "Xoá loại" went through: the loại is gone
    var onDeleted: ((Int) -> Void)?

    private let scroll = UIScrollView()
    private let form = UIStackView()
    private let quantityStepper = V2Stepper()
    private let barcodeField = UITextField()
    private let perRentalField = UITextField()
    private let perDayField = UITextField()
    private let priceBox = UIStackView()
    private let ownSwitch = UISwitch()
    private lazy var reader: QRCodeReaderViewController = {
        let builder = QRCodeReaderViewControllerBuilder {
            $0.reader = QRCodeReader(metadataObjectTypes: [.code39, .code128], captureDevicePosition: .back)
        }
        return QRCodeReaderViewController(builder: builder)
    }()

    init(draft: VariantDraft, mainName: String, perBranch: Bool, showsPrices: Bool, outletId: Int?) {
        self.draft = draft
        self.mainName = mainName
        self.perBranch = perBranch
        self.showsPrices = showsPrices
        self.outletId = outletId
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        view.accessibilityIdentifier = "variant.screen"
        loadBranchRows()
        buildLayout()
        fill()
        let tap = UITapGestureRecognizer(target: self, action: #selector(endEditing))
        tap.cancelsTouchesInView = false
        view.addGestureRecognizer(tap)
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setNavigationBarHidden(true, animated: false)
    }

    // MARK: - Layout

    private func buildLayout() {
        let header = UIView()
        let back = UIButton(type: .system)
        back.setImage(DS.symbol("chevron.left", DS.Icon.lg, weight: .semibold), for: .normal)
        back.tintColor = DS.Color.text
        back.accessibilityLabel = "Back".localized()
        back.addTarget(self, action: #selector(backTapped), for: .touchUpInside)
        let title = V2.label(draft.name, size: 20, weight: .bold)
        title.lineBreakMode = .byTruncatingTail
        title.accessibilityTraits = UIAccessibilityTraitHeader
        let subtitle = V2.label(mainName, size: DS.TextSize.secondary, color: DS.Color.textMuted)
        subtitle.lineBreakMode = .byTruncatingTail
        let titles = UIStackView(arrangedSubviews: [title, subtitle])
        titles.axis = .vertical
        header.addSubview(back)
        header.addSubview(titles)
        let headerLine = V2.divider()
        headerLine.backgroundColor = DS.Color.border
        header.addSubview(headerLine)
        view.addSubview(header)
        header.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide)
            make.leading.trailing.equalToSuperview()
            make.height.equalTo(60)
        }
        back.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(8)
            make.centerY.equalToSuperview()
            make.width.height.equalTo(DS.touchTarget)
        }
        titles.snp.makeConstraints { make in
            make.leading.equalTo(back.snp.trailing).offset(4)
            make.trailing.equalToSuperview().offset(-DS.Spacing.lg)
            make.centerY.equalToSuperview()
        }
        headerLine.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }

        let bottom = UIView()
        bottom.backgroundColor = .white
        let bottomLine = V2.divider()
        bottomLine.backgroundColor = DS.Color.border
        bottom.addSubview(bottomLine)
        let done = V2.primaryButton("Done".localized())
        done.accessibilityIdentifier = "variant.screen.done"
        done.addTarget(self, action: #selector(doneTapped), for: .touchUpInside)
        bottom.addSubview(done)
        view.addSubview(bottom)
        bottom.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        bottomLine.snp.makeConstraints { make in make.top.leading.trailing.equalToSuperview() }
        done.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(12)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalTo(view.safeAreaLayoutGuide).offset(-8)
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

        // Name (fixed after the loại is saved: the API keeps the name)
        let name = V2.label(draft.name, size: DS.TextSize.input, weight: .bold, lines: 0)
        name.accessibilityIdentifier = "variant.screen.name"
        form.addArrangedSubview(titledRow("products.variants.name".localized(), name))

        // Quantity
        form.addArrangedSubview(V2.sectionHeader("products.form.stock".localized()))
        if perBranch {
            for (index, row) in branchStocks.enumerated() { form.addArrangedSubview(branchRow(row, index: index)) }
        } else {
            let caption = V2.label(VariantFormLogic.rowCaption(draft), size: DS.TextSize.secondary, color: DS.Color.textMuted)
            let title = V2.label("products.form.quantity".localized(), size: DS.TextSize.body)
            let texts = UIStackView(arrangedSubviews: [title, caption])
            texts.axis = .vertical
            quantityStepper.minimum = VariantFormLogic.quantityFloor(draft)
            quantityStepper.value = draft.quantity
            quantityStepper.accessibilityIdentifier = "variant.screen.quantity"
            quantityStepper.onChange = { [weak self] value in self?.draft.quantity = value }
            let line = UIStackView(arrangedSubviews: [texts, UIView(), quantityStepper])
            line.alignment = .center
            form.addArrangedSubview(padded(line, top: 8, bottom: 8))
        }

        // Barcode
        form.addArrangedSubview(V2.divider())
        configure(barcodeField, placeholder: "products.form.barcodePlaceholder".localized(), numeric: false)
        barcodeField.autocapitalizationType = .allCharacters
        barcodeField.accessibilityIdentifier = "variant.screen.barcode"
        let scan = UIButton(type: .system)
        scan.setImage(DS.symbol("barcode.viewfinder", DS.Icon.md), for: .normal)
        scan.tintColor = DS.Color.text
        scan.accessibilityLabel = "common.action.scanBarcode".localized()
        scan.addTarget(self, action: #selector(scanBarcode), for: .touchUpInside)
        scan.snp.makeConstraints { make in make.width.height.equalTo(DS.touchTarget) }
        form.addArrangedSubview(field(title: "products.form.barcode".localized(), input: barcodeField, accessory: scan))

        // "Giá riêng" (rule 25: never for a role without prices)
        if VariantFormLogic.showsOwnPrice(showsPrices: showsPrices) {
            form.addArrangedSubview(V2.divider())
            let label = V2.label("products.variants.ownPrice".localized(), size: DS.TextSize.body, weight: .bold, lines: 0)
            ownSwitch.onTintColor = DS.Color.primary
            ownSwitch.accessibilityLabel = "products.variants.ownPrice".localized()
            ownSwitch.accessibilityIdentifier = "variant.screen.ownPrice"
            ownSwitch.addTarget(self, action: #selector(ownPriceToggled), for: .valueChanged)
            let line = UIStackView(arrangedSubviews: [label, UIView(), ownSwitch])
            line.alignment = .center
            line.spacing = 12
            form.addArrangedSubview(padded(line, top: 10, bottom: 6))
            configure(perRentalField, placeholder: "0", numeric: true)
            perRentalField.accessibilityIdentifier = "variant.screen.perRental"
            configure(perDayField, placeholder: "0", numeric: true)
            perDayField.accessibilityIdentifier = "variant.screen.perDay"
            priceBox.axis = .vertical
            priceBox.addArrangedSubview(field(title: "products.form.perRental".localized(), input: perRentalField,
                                              unit: MoneyFormatter.unitLabel(daily: false) + " " + "products.form.unit.once".localized()))
            priceBox.addArrangedSubview(field(title: "products.form.perDay".localized(), input: perDayField,
                                              unit: MoneyFormatter.unitLabel(daily: false) + " " + "products.form.unit.day".localized()))
            form.addArrangedSubview(priceBox)
        }

        // "Xoá loại"
        if draft.isSaved, ProductAccess.canDelete(role: ProductAccess.currentRole, permissions: ProductAccess.currentPermissions) {
            let delete = UIButton(type: .system)
            delete.setTitle("products.variants.delete".localized(), for: .normal)
            delete.setTitleColor(V2.danger, for: .normal)
            delete.titleLabel?.font = Utils.boldFont(size: DS.TextSize.input)
            delete.layer.cornerRadius = 14
            delete.layer.borderWidth = 1.5
            delete.layer.borderColor = V2.danger.cgColor
            delete.accessibilityIdentifier = "variant.screen.delete"
            delete.addTarget(self, action: #selector(deleteTapped), for: .touchUpInside)
            delete.snp.makeConstraints { make in make.height.equalTo(50) }
            form.addArrangedSubview(padded(delete, top: 24, bottom: 24))
        }
        form.addArrangedSubview(UIView())
    }

    private func fill() {
        barcodeField.text = draft.barcode
        guard VariantFormLogic.showsOwnPrice(showsPrices: showsPrices) else { return }
        ownSwitch.isOn = draft.ownPrice
        perRentalField.text = MoneyInput.display(draft.ownPerRental)
        perDayField.text = MoneyInput.display(draft.ownPerDay)
        priceBox.isHidden = !draft.ownPrice
    }

    // MARK: - Pieces

    private func loadBranchRows() {
        guard perBranch else { return }
        let rows = draft.saved?.outletStock ?? []
        branchStocks = CurrentOutlet.shared.outlets.map { outlet in
            let row = rows.first { $0.outletId == outlet.id }
            let stock = row?.stock ?? 0
            let renting = row?.renting ?? max(0, stock - (row?.available ?? stock))
            return (outletId: outlet.id, name: outlet.name, stock: stock, renting: renting, saved: stock)
        }
    }

    private func branchRow(_ row: (outletId: Int, name: String, stock: Int, renting: Int, saved: Int), index: Int) -> UIView {
        let name = V2.label(row.name, size: DS.TextSize.body, weight: .bold, lines: 0)
        let caption = V2.label(String(format: "products.form.stockNote".localized(), row.renting, max(0, row.stock - row.renting)),
                               size: DS.TextSize.secondary, color: DS.Color.textMuted)
        let texts = UIStackView(arrangedSubviews: [name, caption])
        texts.axis = .vertical
        let stepper = V2Stepper(compact: true)
        stepper.minimum = row.renting
        stepper.value = row.stock
        stepper.accessibilityIdentifier = "variant.screen.stock.\(row.outletId)"
        stepper.snp.makeConstraints { make in make.width.equalTo(132) }
        stepper.onChange = { [weak self] value in
            guard let self, index < self.branchStocks.count else { return }
            self.branchStocks[index].stock = value
            caption.text = String(format: "products.form.stockNote".localized(), row.renting, max(0, value - row.renting))
        }
        let line = UIStackView(arrangedSubviews: [texts, UIView(), stepper])
        line.alignment = .center
        line.spacing = 10
        return padded(line, top: 6, bottom: 6)
    }

    private func titledRow(_ title: String, _ value: UIView) -> UIView {
        let label = V2.label(title, size: DS.TextSize.body, color: DS.Color.textMuted)
        let stack = UIStackView(arrangedSubviews: [label, value])
        stack.axis = .vertical
        stack.spacing = 4
        return padded(stack, top: 12, bottom: 12)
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
        }
    }

    private func field(title: String, input: UITextField, unit: String? = nil, accessory: UIView? = nil) -> UIView {
        let titleLabel = V2.label(title, size: DS.TextSize.body, weight: .bold)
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

    private func padded(_ view: UIView, top: CGFloat, bottom: CGFloat) -> UIStackView {
        let wrap = UIStackView(arrangedSubviews: [view])
        wrap.isLayoutMarginsRelativeArrangement = true
        wrap.layoutMargins = UIEdgeInsets(top: top, left: DS.Spacing.lg, bottom: bottom, right: DS.Spacing.lg)
        return wrap
    }

    // MARK: - Actions

    @objc private func endEditing() { view.endEditing(true) }

    @objc private func formatMoney(_ field: UITextField) {
        field.text = MoneyInput.display(MoneyInput.parse(field.text))
    }

    @objc private func ownPriceToggled() {
        priceBox.isHidden = !ownSwitch.isOn
        draft.ownPrice = ownSwitch.isOn
    }

    @objc private func backTapped() {
        navigationController?.popViewController(animated: true)
    }

    @objc private func doneTapped() {
        view.endEditing(true)
        draft.barcode = (barcodeField.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if VariantFormLogic.showsOwnPrice(showsPrices: showsPrices) {
            draft.ownPrice = ownSwitch.isOn
            draft.ownPerRental = MoneyInput.parse(perRentalField.text)
            draft.ownPerDay = MoneyInput.parse(perDayField.text)
        }
        if perBranch {
            let changed = branchStocks.filter { $0.stock != $0.saved }
            draft.branchStock = changed.isEmpty ? nil : branchStocks.map { OutletStockItem(outletId: $0.outletId, stock: $0.stock) }
            draft.quantity = branchStocks.reduce(0) { $0 + $1.stock }
        }
        onDone?(draft)
        navigationController?.popViewController(animated: true)
    }

    /// Asks first; the loại goes at once (`DELETE /api/products/{id}`). A loại on an open order is refused by the API with
    /// PRODUCT_HAS_OPEN_ORDERS, shown as an alert.
    @objc private func deleteTapped() {
        guard let id = draft.id else { return }
        let alert = UIAlertController(title: "products.variants.delete.title".localized(),
                                      message: String(format: "products.variants.delete.message".localized(), draft.name),
                                      preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel".localized(), style: .cancel))
        alert.addAction(UIAlertAction(title: "products.variants.delete".localized(), style: .destructive) { [weak self] _ in
            guard let self else { return }
            self.showProgressText(text: "")
            ProductService.shared.deleteProduct(productId: id) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.hideProgress()
                    if let error {
                        UIAlertController.errorAlert(parent: self, error: error)
                        return
                    }
                    self.onDeleted?(id)
                    self.navigationController?.popViewController(animated: true)
                }
            }
        })
        present(alert, animated: true)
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
}

extension ProductVariantViewController: UITextFieldDelegate {
    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return true
    }
}

extension ProductVariantViewController: QRCodeReaderViewControllerDelegate {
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
        }
    }
}
