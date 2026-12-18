//
//  OrderHandOverSheetViewController.swift
//  POS ADBD
//
//  Hand-over (Giao đồ) and return (Nhận trả) sheets of the redesigned order detail (#372, boards Giao-do,
//  Nhan-tra). Money follows the API rule (OrderDetailLogic). The detail screen does the API calls.
//

import UIKit
import SnapKit
import Kingfisher
import IQKeyboardManagerSwift

final class OrderHandOverSheetViewController: UIViewController, UITextFieldDelegate {
    enum Mode {
        case handOver
        case takeReturn

        /// #1395 the sheet's title; the bottom bar buttons keep "Giao đồ" / "Nhận trả"
        var titleKey: String {
            switch self {
            case .handOver: return "order.sheetTitle.handOver"
            case .takeReturn: return "order.sheetTitle.return"
            }
        }
    }

    /// lateFee, damageFee (return sheet): the one "Phụ thu" is sent as damageFee with lateFee 0 (#1494);
    /// the return note typed in the sheet (#1744, "" when none)
    var onConfirm: ((Double, Double, String) -> Void)?
    /// #1744 "Nhận đồ, trả sau": everything came back (tick), the note, the surcharge typed
    var onReceive: ((Bool, String, Double) -> Void)?
    /// papers, security deposit (hand-over sheet), both may be empty (#427); condition photos, optional (#1418)
    var onHandOver: ((String, Double, [Data]) -> Void)?
    /// #1740: the sheet closed without a confirm (Huỷ or a swipe down)
    var onCancel: (() -> Void)?
    /// #1762 return sheet: "Cần giảm giá, đổi ngày hay bớt món? Sửa đơn ›" under the money, only for whoever may edit the order;
    /// the sheet closes, then Sửa đơn of this order opens
    var onEdit: (() -> Void)?
    private var confirmed = false

    private let mode: Mode
    private let detail: OrderDetail
    private let payments: [OrderPaymentLine]
    private let lateDays: Int
    private let surchargeField = UITextField()
    private let papersField = UITextField()
    private let securityDepositField = UITextField()
    private let moneyStack = UIStackView()
    private let confirmButton = UIButton(type: .system)
    private let initialPhotos: [Data]
    /// #1419 the hand-over photos on the return sheet, read only
    private let comparePhotoURLs: [String]
    private let comparePhotosWaiting: [Data]
    private var photoBlock: OrderPhotoBlockView?
    private var keyboardManagerWasEnabled = true
    /// #1744 "Đã nhận đủ đồ", the note and "Nhận đồ, trả sau" (return sheet of a rental whose items are still out)
    private var itemsComplete = true
    private let completeButton = UIButton(type: .system)
    private let noteField = UITextField()
    private let noteHint = UILabel()
    private let laterButton = UIButton(type: .system)
    /// The items are back already ("Trả tiền"): the sheet only settles the money
    private var settlesOnly: Bool { mode == .takeReturn && detail.itemsReceived }
    private var offersLater: Bool { mode == .takeReturn && !detail.itemsReceived }

    /// `photos`: chosen before a confirm that failed, so nothing has to be taken again (#1418)
    init(mode: Mode, detail: OrderDetail, lateDays: Int, photos: [Data] = [], comparePhotoURLs: [String] = [], comparePhotosWaiting: [Data] = []) {
        self.mode = mode
        self.detail = detail
        self.lateDays = lateDays
        initialPhotos = photos
        self.comparePhotoURLs = comparePhotoURLs
        self.comparePhotosWaiting = comparePhotosWaiting
        payments = detail.payments.map { OrderPaymentLine(amount: $0.amount, status: $0.status, notes: $0.notes) }
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface

        let titleLabel = V2.sheetTitle(mode.titleKey.localized())

        let subtitle = UILabel()
        subtitle.font = Utils.regularFont(size: DS.TextSize.body)
        subtitle.textColor = DS.Color.textMuted
        subtitle.numberOfLines = 2
        subtitle.text = subtitleText()

        let content = UIStackView(arrangedSubviews: [titleLabel, subtitle])
        content.axis = .vertical
        content.spacing = DS.Spacing.xs
        content.setCustomSpacing(DS.Spacing.md, after: subtitle)

        // Pickup sheet has no item list (#1287); the return sheet still shows the items
        if mode == .takeReturn {
            for item in detail.orderItems {
                content.addArrangedSubview(itemRow(item))
            }
            if OrderPhotoLogic.returnSheetShowsPhotos(serverCount: comparePhotoURLs.count, waiting: comparePhotosWaiting.count) {
                content.addArrangedSubview(OrderPhotoSection.content(
                    title: "order.photos.atHandOver".localized(), urls: comparePhotoURLs, waiting: comparePhotosWaiting,
                    id: "order.return.pickupPhotos",
                    onOpen: { [weak self] image in
                        let viewer = NoteImagePreviewViewController(image: image)
                        viewer.modalPresentationStyle = .fullScreen
                        self?.present(viewer, animated: true)
                    },
                    onAdd: nil))
            }
        }

        if mode == .handOver {
            // #1418 layout A: the photo block is always there, above the fields
            let block = OrderPhotoBlockView(photos: initialPhotos, presenter: self)
            block.onChange = { [weak self] in self?.photosChanged() }
            photoBlock = block
            content.addArrangedSubview(block)
            content.setCustomSpacing(DS.Spacing.md, after: subtitle)
            content.setCustomSpacing(DS.Spacing.md, after: block)
            photosChanged()
            // Optional papers and security deposit, prefilled from the order (#427)
            let papers = feeField(papersField, title: "order.handOver.papers".localized(), value: 0)
            papersField.keyboardType = .default
            papersField.autocapitalizationType = .allCharacters
            papersField.returnKeyType = .done
            papersField.text = detail.collateralDetails
            papersField.placeholder = "order.handOver.papersHint".localized()
            papersField.removeTarget(self, action: #selector(feeChanged(_:)), for: .editingChanged)
            papersField.accessibilityIdentifier = "handOver.papers"
            securityDepositField.accessibilityIdentifier = "handOver.securityDeposit"
            let deposit = feeField(securityDepositField, title: "order.handOver.deposit".localized(), value: detail.securityDeposit)
            content.addArrangedSubview(papers)
            content.setCustomSpacing(DS.Spacing.md, after: content.arrangedSubviews[content.arrangedSubviews.count - 2])
            content.addArrangedSubview(deposit)
            content.setCustomSpacing(DS.Spacing.md, after: papers)
        }

        if settlesOnly {
            content.addArrangedSubview(receivedSummary())
            content.setCustomSpacing(DS.Spacing.md, after: content.arrangedSubviews[content.arrangedSubviews.count - 2])
        } else if offersLater {
            content.addArrangedSubview(receiveBox())
            content.setCustomSpacing(DS.Spacing.md, after: content.arrangedSubviews[content.arrangedSubviews.count - 2])
        }

        if mode == .takeReturn {
            // #1494 one field: the late fee and the extra fee are both a "Phụ thu" (the days late are in the subtitle)
            surchargeField.accessibilityIdentifier = "order.return.surcharge"
            let surcharge = feeField(surchargeField, title: "Surcharge".localized(),
                                     value: OrderDetailLogic.surchargeShown(lateFee: detail.lateFee, damageFee: detail.damageFee))
            content.addArrangedSubview(surcharge)
            content.setCustomSpacing(DS.Spacing.md, after: content.arrangedSubviews[content.arrangedSubviews.count - 2])
        }

        moneyStack.axis = .vertical
        moneyStack.spacing = 6
        moneyStack.isLayoutMarginsRelativeArrangement = true
        moneyStack.layoutMargins = UIEdgeInsets(top: 12, left: 14, bottom: 12, right: 14)
        let moneyBox = UIView()
        moneyBox.backgroundColor = UIColor(hexString: "F8FAFC")
        moneyBox.layer.cornerRadius = 14
        moneyBox.addSubview(moneyStack)
        moneyStack.snp.makeConstraints { make in make.edges.equalToSuperview() }
        content.addArrangedSubview(moneyBox)
        content.setCustomSpacing(DS.Spacing.md, after: content.arrangedSubviews[content.arrangedSubviews.count - 2])
        if mode == .takeReturn, onEdit != nil {
            let link = UIButton(type: .system)
            link.setTitle("order.return.editLink".localized(), for: .normal)
            link.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
            link.titleLabel?.numberOfLines = 0
            link.titleLabel?.textAlignment = .left
            link.tintColor = DS.Color.primary
            link.contentHorizontalAlignment = .leading
            link.accessibilityIdentifier = "order.return.editLink"
            link.addTarget(self, action: #selector(editLinkTapped), for: .touchUpInside)
            content.addArrangedSubview(link)
        }

        let cancelButton = UIButton(type: .system)
        cancelButton.setTitle("Cancel".localized(), for: .normal)
        cancelButton.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
        cancelButton.tintColor = DS.Color.text
        cancelButton.layer.cornerRadius = 14
        cancelButton.layer.borderWidth = 1
        cancelButton.layer.borderColor = UIColor(hexString: "CBD5E1").cgColor
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)

        confirmButton.titleLabel?.font = Utils.boldFont(size: DS.TextSize.input)
        confirmButton.titleLabel?.adjustsFontSizeToFitWidth = true
        confirmButton.titleLabel?.minimumScaleFactor = 0.8
        confirmButton.tintColor = .white
        confirmButton.backgroundColor = DS.Color.primary
        confirmButton.layer.cornerRadius = 14
        confirmButton.addTarget(self, action: #selector(confirmTapped), for: .touchUpInside)

        let row = UIStackView(arrangedSubviews: [cancelButton, confirmButton])
        row.axis = .horizontal
        row.spacing = 10
        cancelButton.snp.makeConstraints { make in make.height.equalTo(52) }
        confirmButton.snp.makeConstraints { make in
            make.height.equalTo(52)
            make.width.equalTo(cancelButton).multipliedBy(2)
        }
        // #1744: "Nhận đồ, trả sau" above Huỷ | Trả khách
        let buttons = UIStackView(arrangedSubviews: offersLater ? [laterButton, row] : [row])
        buttons.axis = .vertical
        buttons.spacing = 10
        if offersLater {
            laterButton.setTitle("order.receive.later".localized(), for: .normal)
            laterButton.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
            laterButton.tintColor = DS.Color.primary
            laterButton.backgroundColor = DS.Color.surface
            laterButton.layer.cornerRadius = 14
            laterButton.layer.borderWidth = 1
            laterButton.layer.borderColor = DS.Color.primary.cgColor
            laterButton.accessibilityIdentifier = "order.return.later"
            laterButton.addTarget(self, action: #selector(laterTapped), for: .touchUpInside)
            laterButton.snp.makeConstraints { make in make.height.equalTo(48) }
        }

        let scroll = UIScrollView()
        scroll.alwaysBounceVertical = true
        scroll.keyboardDismissMode = .interactive
        scroll.addSubview(content)
        view.addSubview(scroll)
        view.addSubview(buttons)
        content.snp.makeConstraints { make in
            make.top.equalTo(scroll.contentLayoutGuide).offset(V2.sheetTop)
            make.bottom.equalTo(scroll.contentLayoutGuide).offset(-DS.Spacing.lg)
            make.leading.trailing.equalTo(scroll.frameLayoutGuide).inset(V2.sheetSide)
        }
        scroll.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide)
            make.leading.trailing.equalToSuperview()
            make.bottom.equalTo(buttons.snp.top).offset(-DS.Spacing.sm)
        }
        buttons.snp.makeConstraints { make in
            make.leading.trailing.equalToSuperview().inset(V2.sheetSide)
            make.bottom.equalTo(view.keyboardLayoutGuide.snp.top).offset(-DS.Spacing.md)
        }
        KeyboardDoneBar.attach([surchargeField, securityDepositField])
        renderMoney()
        renderReceive()
    }

    // #1418: this sheet now opens tall. Buttons and scroll follow the keyboard (#1395); IQKeyboardManager would push the
    // whole sheet up, over the title, as it did on the collateral sheet
    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        keyboardManagerWasEnabled = IQKeyboardManager.shared.enable
        IQKeyboardManager.shared.enable = false
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        IQKeyboardManager.shared.enable = keyboardManagerWasEnabled
    }

    /// With photos chosen, a swipe down does not drop them by accident; "Hủy" still does
    private func photosChanged() {
        isModalInPresentation = !(photoBlock?.photos.isEmpty ?? true)
    }

    // MARK: - Money

    private var enteredSurcharge: Double { Self.amount(from: surchargeField.text) }
    private var enteredSecurityDeposit: Double { Self.amount(from: securityDepositField.text) }

    static func amount(from text: String?) -> Double {
        Double((text ?? "").filter { $0.isNumber }) ?? 0
    }

    private func renderMoney() {
        moneyStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        switch mode {
        case .handOver:
            let money = OrderDetailLogic.handOver(total: detail.totalAmount, deposit: detail.depositAmount,
                                                  securityDeposit: enteredSecurityDeposit, payments: payments)
            moneyStack.addArrangedSubview(row("Order total".localized(), MoneyFormatter.format(money.total)))
            if money.deposit > 0 {
                moneyStack.addArrangedSubview(row("Deposit paid at booking".localized(), MoneyFormatter.format(-money.deposit)))
            }
            if money.collateralMoney > 0 {
                moneyStack.addArrangedSubview(row("Collateral money".localized(), "+" + MoneyFormatter.format(money.collateralMoney)))
            }
            if money.paidBefore > 0 {
                moneyStack.addArrangedSubview(row("Already collected".localized(), MoneyFormatter.format(-money.paidBefore)))
            }
            moneyStack.addArrangedSubview(totalRow("Collect now".localized(), MoneyFormatter.format(money.due), color: DS.Color.text))
            let title = money.due > 0
                ? String(format: "Handed over · collect %@".localized(), MoneyFormatter.format(money.due))
                : "Handed over".localized()
            confirmButton.setTitle(title, for: .normal)
        case .takeReturn:
            let money = OrderDetailLogic.returnMoney(lateFee: 0, damageFee: enteredSurcharge,
                                                     securityDeposit: detail.securityDeposit, payments: payments,
                                                     deposit: detail.depositAmount, total: detail.totalAmount,
                                                     pickupTotal: detail.pickupTotalAmount)
            moneyStack.addArrangedSubview(row("Surcharge".localized(), MoneyFormatter.format(money.fees)))
            if money.rentChange != 0 {
                // #1750: a Gia hạn's extra rent (+) or a total lowered after hand-over (−)
                let change = money.rentChange > 0 ? "+" + MoneyFormatter.format(money.rentChange) : MoneyFormatter.format(money.rentChange)
                moneyStack.addArrangedSubview(row("order.rentChange".localized(), change))
            }
            if money.collateralMoney > 0 {
                moneyStack.addArrangedSubview(row("Collateral money held".localized(), MoneyFormatter.format(-money.collateralMoney)))
            }
            if money.settledBefore > 0 {
                moneyStack.addArrangedSubview(row("Already settled".localized(), MoneyFormatter.format(-money.settledBefore)))
            }
            if money.excessDeposit > 0 {
                moneyStack.addArrangedSubview(row("Deposit above the rent".localized(), MoneyFormatter.format(-money.excessDeposit)))
            }
            let title: String
            if money.refund > 0 {
                moneyStack.addArrangedSubview(totalRow("Give back to customer".localized(), MoneyFormatter.format(money.refund), color: DS.Status.done.text))
                title = String(format: "Give back %@".localized(), MoneyFormatter.format(money.refund))
            } else if money.collect > 0 {
                moneyStack.addArrangedSubview(totalRow("Collect more".localized(), MoneyFormatter.format(money.collect), color: DS.Color.text))
                title = String(format: "Collect more %@".localized(), MoneyFormatter.format(money.collect))
            } else {
                moneyStack.addArrangedSubview(totalRow("Nothing to settle".localized(), MoneyFormatter.format(0), color: DS.Color.text))
                title = "Taken back".localized()
            }
            confirmButton.setTitle(title, for: .normal)
        }
    }

    // MARK: - #1744 Nhận đồ, trả sau

    /// "☑ Đã nhận đủ đồ" and the note under it; unticked, the note says what is missing and is required
    private func receiveBox() -> UIView {
        completeButton.contentHorizontalAlignment = .leading
        completeButton.tintColor = DS.Color.primary
        completeButton.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
        completeButton.setTitleColor(DS.Color.text, for: .normal)
        completeButton.setTitle("  " + "order.receive.complete".localized(), for: .normal)
        completeButton.accessibilityIdentifier = "order.return.complete"
        completeButton.addTarget(self, action: #selector(completeTapped), for: .touchUpInside)
        completeButton.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(DS.touchTarget) }

        noteField.font = Utils.regularFont(size: DS.TextSize.input)
        noteField.text = detail.returnNotes
        noteField.borderStyle = .none
        noteField.layer.cornerRadius = 12
        noteField.layer.borderWidth = 1
        noteField.layer.borderColor = UIColor(hexString: "CBD5E1").cgColor
        noteField.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        noteField.leftViewMode = .always
        noteField.returnKeyType = .done
        noteField.delegate = self
        noteField.accessibilityIdentifier = "order.return.note"
        noteField.addTarget(self, action: #selector(noteChanged), for: .editingChanged)
        noteField.snp.makeConstraints { make in make.height.equalTo(DS.touchTarget) }

        noteHint.font = Utils.regularFont(size: DS.TextSize.secondary)
        noteHint.textColor = UIColor(hexString: "B91C1C")
        noteHint.text = "order.receive.noteRequired".localized()
        noteHint.numberOfLines = 0
        noteHint.accessibilityIdentifier = "order.return.noteHint"

        let box = UIStackView(arrangedSubviews: [completeButton, noteField, noteHint])
        box.axis = .vertical
        box.spacing = DS.Spacing.sm
        box.isLayoutMarginsRelativeArrangement = true
        box.layoutMargins = UIEdgeInsets(top: 4, left: 12, bottom: 12, right: 12)
        box.layer.cornerRadius = 14
        box.layer.borderWidth = 1
        box.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
        return box
    }

    /// "✓ Đã nhận đồ · Lan · 03/12/26 14:00" and "Đủ đồ · Bẩn vạt váy" in place of the tick and the note
    private func receivedSummary() -> UIView {
        let title = UILabel()
        title.font = Utils.boldFont(size: DS.TextSize.body)
        title.textColor = UIColor(hexString: "047857")
        title.numberOfLines = 0
        let by = ItemsReceivedLogic.byLine(name: detail.itemsReceivedByName, at: detail.itemsReceivedAt)
        title.text = "✓ " + ["order.receive.done".localized(), by].compactMap { $0 }.joined(separator: " · ")
        let state = UILabel()
        state.font = Utils.regularFont(size: DS.TextSize.body)
        state.textColor = detail.itemsComplete == false ? UIColor(hexString: "C2410C") : DS.Color.text
        state.numberOfLines = 0
        state.text = ItemsReceivedLogic.state(complete: detail.itemsComplete, note: detail.returnNotes)
        let box = UIStackView(arrangedSubviews: [title, state])
        box.axis = .vertical
        box.spacing = 4
        box.isLayoutMarginsRelativeArrangement = true
        box.layoutMargins = UIEdgeInsets(top: 12, left: 14, bottom: 12, right: 14)
        box.backgroundColor = UIColor(hexString: "ECFDF5")
        box.layer.cornerRadius = 14
        box.layer.borderWidth = 1
        box.layer.borderColor = UIColor(hexString: "A7F3D0").cgColor
        box.accessibilityIdentifier = "order.return.received"
        return box
    }

    private var typedNote: String { (noteField.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

    private func renderReceive() {
        guard offersLater else { return }
        let symbol = itemsComplete ? "checkmark.square.fill" : "square"
        completeButton.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 22)), for: .normal)
        completeButton.accessibilityValue = itemsComplete ? "1" : "0"
        noteField.placeholder = (itemsComplete ? "order.receive.noteOptional" : "order.receive.noteMissing").localized()
        let canReceive = ItemsReceivedLogic.canReceive(complete: itemsComplete, note: typedNote)
        noteHint.isHidden = canReceive
        laterButton.isEnabled = canReceive
        laterButton.alpha = canReceive ? 1 : 0.4
    }

    @objc private func completeTapped() {
        itemsComplete.toggle()
        renderReceive()
    }

    @objc private func noteChanged() {
        renderReceive()
    }

    @objc private func laterTapped() {
        view.endEditing(true)
        guard ItemsReceivedLogic.canReceive(complete: itemsComplete, note: typedNote) else { return }
        confirmed = true
        let complete = itemsComplete
        let note = typedNote
        let surcharge = enteredSurcharge
        dismiss(animated: true) { [onReceive] in
            onReceive?(complete, note, surcharge)
        }
    }

    // MARK: - Views

    private func subtitleText() -> String {
        let name = [detail.customer.firstName, detail.customer.lastName ?? ""]
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
        var parts = [name, "#\(detail.orderNumber)"]
        if mode == .takeReturn && lateDays > 0 && !detail.itemsReceived {
            parts.append(LateText.returned(lateDays))
        } else if let from = detail.pickupPlanAt, let to = detail.returnPlanAt {
            parts.append("\(OrderDetailLogic.dayMonth(from)) → \(OrderDetailLogic.dayMonth(to))")
        }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func itemRow(_ item: OrderItem) -> UIView {
        let image = UIImageView()
        image.contentMode = .scaleAspectFill
        image.clipsToBounds = true
        image.layer.cornerRadius = 10
        image.backgroundColor = DS.Color.background
        image.tintColor = DS.Color.textMuted
        image.kf.setImage(with: item.productImages?.first.flatMap { URL(string: $0) }, placeholder: UIImage(systemName: "tshirt"))
        image.snp.makeConstraints { make in make.size.equalTo(40) }
        let name = UILabel()
        name.font = Utils.regularFont(size: DS.TextSize.body)
        name.textColor = DS.Color.text
        name.numberOfLines = 2
        name.text = item.productName
        let qty = UILabel()
        qty.font = Utils.regularFont(size: DS.TextSize.body)
        qty.textColor = DS.Color.textMuted
        qty.text = "× \(item.quantity)"
        qty.setContentCompressionResistancePriority(.required, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [image, name, qty])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = DS.Spacing.md
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(52) }
        return row
    }

    private func feeField(_ field: UITextField, title: String, value: Double) -> UIView {
        let label = UILabel()
        label.font = Utils.boldFont(size: DS.TextSize.secondary)
        label.textColor = DS.Color.textMuted
        label.text = title
        field.keyboardType = .numberPad
        field.font = Utils.regularFont(size: DS.TextSize.input)
        field.text = value > 0 ? MoneyFormatter.plain(value) : ""
        field.placeholder = "0"
        field.borderStyle = .none
        field.layer.cornerRadius = 12
        field.layer.borderWidth = 1
        field.layer.borderColor = UIColor(hexString: "CBD5E1").cgColor
        field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        field.leftViewMode = .always
        field.delegate = self
        field.addTarget(self, action: #selector(feeChanged(_:)), for: .editingChanged)
        field.snp.makeConstraints { make in make.height.equalTo(DS.touchTarget) }
        let stack = UIStackView(arrangedSubviews: [label, field])
        stack.axis = .vertical
        stack.spacing = DS.Spacing.xs
        return stack
    }

    private func row(_ title: String, _ value: String) -> UIView {
        let left = UILabel()
        left.font = Utils.regularFont(size: DS.TextSize.body)
        left.textColor = DS.Color.textMuted
        left.text = title
        left.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let right = UILabel()
        right.font = Utils.regularFont(size: DS.TextSize.body)
        right.textColor = DS.Color.text
        right.text = value
        right.textAlignment = .right
        right.setContentCompressionResistancePriority(.required, for: .horizontal)
        right.setContentHuggingPriority(.required, for: .horizontal)
        let stack = UIStackView(arrangedSubviews: [left, right])
        stack.axis = .horizontal
        stack.spacing = DS.Spacing.sm
        return stack
    }

    private func totalRow(_ title: String, _ value: String, color: UIColor) -> UIView {
        let left = UILabel()
        left.font = Utils.boldFont(size: DS.TextSize.name)
        left.textColor = DS.Color.text
        left.text = title
        left.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let right = UILabel()
        right.font = Utils.boldFont(size: 22)
        right.textColor = color
        right.text = value
        right.textAlignment = .right
        right.setContentCompressionResistancePriority(.required, for: .horizontal)
        right.setContentHuggingPriority(.required, for: .horizontal)
        let stack = UIStackView(arrangedSubviews: [left, right])
        stack.axis = .horizontal
        stack.alignment = .firstBaseline
        stack.spacing = DS.Spacing.sm
        let separator = UIView()
        separator.backgroundColor = UIColor(hexString: "E2E8F0")
        separator.snp.makeConstraints { make in make.height.equalTo(1) }
        let wrapper = UIStackView(arrangedSubviews: [separator, stack])
        wrapper.axis = .vertical
        wrapper.spacing = 4
        return wrapper
    }

    // MARK: - Actions

    @objc private func feeChanged(_ field: UITextField) {
        let amount = Self.amount(from: field.text)
        field.text = amount > 0 ? MoneyFormatter.plain(amount) : ""
        renderMoney()
    }

    @objc private func cancelTapped() {
        dismiss(animated: true)
    }

    /// #1762: not a cancel (the detail stays), so `onCancel` is not called
    @objc private func editLinkTapped() {
        view.endEditing(true)
        confirmed = true
        dismiss(animated: true) { [onEdit] in
            onEdit?()
        }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return true
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed, !confirmed { onCancel?() }
    }

    @objc private func confirmTapped() {
        view.endEditing(true)
        confirmed = true
        if mode == .handOver {
            let papers = papersField.text ?? ""
            let deposit = enteredSecurityDeposit
            let photos = photoBlock?.photos ?? []
            dismiss(animated: true) { [onHandOver] in
                onHandOver?(papers, deposit, photos)
            }
            return
        }
        let surcharge = enteredSurcharge
        let note = offersLater ? typedNote : ""
        dismiss(animated: true) { [onConfirm] in
            onConfirm?(0, surcharge, note)
        }
    }
}

/// #1279 "Sửa giấy tờ & thế chân" of a picked-up order (mockup G36-G39): the two fields of the hand-over sheet and a
/// note that the amount at return changes. Saving sends `PUT /api/orders/{id}` without a status.
final class CollateralEditSheetViewController: UIViewController, UITextFieldDelegate {
    /// papers, security deposit
    var onSave: ((String, Double) -> Void)?

    private let detail: OrderDetail
    private let papersField = UITextField()
    private let depositField = UITextField()
    private var keyboardManagerWasEnabled = true

    init(detail: OrderDetail) {
        self.detail = detail
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface

        let title = V2.sheetTitle("order.sheetTitle.collateral".localized())
        let subtitle = UILabel()
        subtitle.font = Utils.regularFont(size: DS.TextSize.body)
        subtitle.textColor = DS.Color.textMuted
        subtitle.text = "#\(detail.orderNumber)"

        configure(papersField, number: false, text: detail.collateralDetails ?? "")
        papersField.autocapitalizationType = .allCharacters
        papersField.accessibilityIdentifier = "collateralEdit.papers"
        configure(depositField, number: true, text: detail.securityDeposit > 0 ? MoneyFormatter.plain(detail.securityDeposit) : "")
        depositField.placeholder = "0"
        depositField.accessibilityIdentifier = "collateralEdit.securityDeposit"

        let warning = UILabel()
        warning.text = "order.collateral.editWarning".localized()
        warning.font = Utils.regularFont(size: DS.TextSize.secondary)
        warning.textColor = UIColor(hexString: "B45309")
        warning.numberOfLines = 0

        let content = UIStackView(arrangedSubviews: [title, subtitle,
                                                     labeled("order.handOver.papers".localized(), papersField),
                                                     labeled("order.handOver.deposit".localized(), depositField), warning])
        content.axis = .vertical
        content.spacing = DS.Spacing.md
        content.setCustomSpacing(DS.Spacing.xs, after: title)

        let save = UIButton(type: .system)
        save.setTitle("Save".localized(), for: .normal)
        save.titleLabel?.font = Utils.boldFont(size: DS.TextSize.input)
        save.tintColor = .white
        save.backgroundColor = DS.Color.primary
        save.layer.cornerRadius = 14
        save.accessibilityIdentifier = "collateralEdit.save"
        save.addTarget(self, action: #selector(saveTapped), for: .touchUpInside)

        // #1395: scrolls, so the fields and Save never overlap on a small iPhone with the keyboard open
        let scroll = UIScrollView()
        scroll.alwaysBounceVertical = true
        scroll.keyboardDismissMode = .interactive
        scroll.addSubview(content)
        view.addSubview(scroll)
        view.addSubview(save)
        content.snp.makeConstraints { make in
            make.top.equalTo(scroll.contentLayoutGuide).offset(V2.sheetTop)
            make.bottom.equalTo(scroll.contentLayoutGuide).offset(-DS.Spacing.lg)
            make.leading.trailing.equalTo(scroll.frameLayoutGuide).inset(V2.sheetSide)
        }
        scroll.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide)
            make.leading.trailing.equalToSuperview()
            make.bottom.equalTo(save.snp.top).offset(-DS.Spacing.sm)
        }
        save.snp.makeConstraints { make in
            make.height.equalTo(52)
            make.leading.trailing.equalToSuperview().inset(V2.sheetSide)
            make.bottom.equalTo(view.keyboardLayoutGuide.snp.top).offset(-DS.Spacing.md)
        }
        KeyboardDoneBar.attach([depositField])
    }

    // #1395: Save and the scroll already follow the keyboard. IQKeyboardManager pushed the sheet up, over the title
    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        keyboardManagerWasEnabled = IQKeyboardManager.shared.enable
        IQKeyboardManager.shared.enable = false
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        IQKeyboardManager.shared.enable = keyboardManagerWasEnabled
    }

    private func configure(_ field: UITextField, number: Bool, text: String) {
        field.text = text
        field.keyboardType = number ? .numberPad : .default
        field.font = Utils.regularFont(size: DS.TextSize.input)
        field.borderStyle = .none
        field.layer.cornerRadius = 12
        field.layer.borderWidth = 1
        field.layer.borderColor = UIColor(hexString: "CBD5E1").cgColor
        field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        field.leftViewMode = .always
        field.returnKeyType = .done
        field.delegate = self
        field.snp.makeConstraints { make in make.height.equalTo(DS.touchTarget) }
        if number { field.addTarget(self, action: #selector(depositChanged), for: .editingChanged) }
    }

    private func labeled(_ title: String, _ field: UITextField) -> UIView {
        let label = UILabel()
        label.font = Utils.boldFont(size: DS.TextSize.secondary)
        label.textColor = DS.Color.text
        label.text = title
        let stack = UIStackView(arrangedSubviews: [label, field])
        stack.axis = .vertical
        stack.spacing = DS.Spacing.xs
        return stack
    }

    @objc private func depositChanged() {
        let amount = OrderHandOverSheetViewController.amount(from: depositField.text)
        depositField.text = amount > 0 ? MoneyFormatter.plain(amount) : ""
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return true
    }

    @objc private func saveTapped() {
        view.endEditing(true)
        let papers = papersField.text ?? ""
        let deposit = OrderHandOverSheetViewController.amount(from: depositField.text)
        dismiss(animated: true) { [onSave] in onSave?(papers, deposit) }
    }
}
