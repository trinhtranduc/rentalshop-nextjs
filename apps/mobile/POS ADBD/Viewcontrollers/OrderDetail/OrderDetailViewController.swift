//
//  OrderDetailViewController.swift
//  POS ADBD
//
//  Redesigned order detail behind `newOrderDetail` (#372, boards CT-gon, CT-qua-han, CT-ban).
//  Actions reuse OrderViewModel (status, cancel, delete, print, notes); edit reuses the cart flow.
//

import UIKit
import SnapKit
import Kingfisher

final class OrderDetailViewController: BaseViewControler {
    private let orderId: Int
    private var detail: OrderDetail?
    private var orderViewModel: OrderViewModel?
    private var loadGeneration = 0
    private var openingItem = OrderItemOpenLogic.LoadGuard()
    /// #1199: the hand-over was refused (INSTALLMENT_UNPAID_AT_PICKUP): after the reload, show the stages to collect
    private var checkUnpaidAfterLoad = false

    private let scrollView = UIScrollView()
    private let contentStack = UIStackView()
    private let bottomBar = UIView()
    private let bottomStack = UIStackView()
    private let stateView = OrdersStateView()
    private let moreButton = UIButton(type: .system)
    private let pullRefresh = UIRefreshControl()
    /// "Sẵn sàng giao" save in flight (#470)
    private var savingReady = false
    /// "6 lần thay đổi · gần nhất 15:10 hôm nay" under "Lịch sử thay đổi" in the ⋯ sheet (#519); nil until loaded
    private var historySummary: String?
    /// #1418 photos chosen on a hand-over whose status call failed: the sheet opens with them again
    private var handOverPhotoDraft: [Data] = []
    private let addPhotoPicker = OrderPhotoPicker()

    /// #1740: Giao đồ / Nhận trả tapped on a list row: the sheet opens once the order is loaded and on screen, and the
    /// screen goes back to the list after it (confirmed or not)
    private var startAction: OrderPrimaryAction?
    private var startedFromRow = false
    private var hasAppeared = false

    init(orderId: Int, startAction: OrderPrimaryAction? = nil) {
        self.orderId = orderId
        self.startAction = startAction
        self.startedFromRow = startAction != nil
        super.init(nibName: nil, bundle: nil)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        hasAppeared = true
        runStartActionIfReady()
    }

    /// #1740: runs the row's action once; nothing when the order moved on meanwhile (the detail stays open)
    private func runStartActionIfReady() {
        guard hasAppeared, let action = startAction, let detail, presentedViewController == nil else { return }
        startAction = nil
        guard actions(for: detail).primary == action else {
            startedFromRow = false
            return
        }
        switch action {
        case .handOver: handOverTapped()
        case .takeReturn: takeReturnTapped()
        case .none: break
        }
    }

    /// #1740: back to the list the row was tapped on
    private func returnToListIfStartedFromRow() {
        guard startedFromRow else { return }
        startedFromRow = false
        navigationController?.popViewController(animated: true)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let navBar = setupCustomNavigationBar(title: "", hideBackButton: false)
        // #519 (board CT-thao-tac): only ⋯ in the header; it opens the action sheet (print moved into it)
        moreButton.setImage(DS.symbol("ellipsis", DS.Icon.md), for: .normal)
        moreButton.tintColor = DS.Color.text
        moreButton.accessibilityLabel = "More actions".localized()
        moreButton.accessibilityIdentifier = "order.detail.more"
        moreButton.addTarget(self, action: #selector(moreTapped), for: .touchUpInside)
        navBar.addRightButton(moreButton)
        // #430: a long order number ("#ORD-003-0022") shrinks to fit between the buttons instead of being cut
        let titleLabel = UILabel()
        titleLabel.font = Utils.boldFont(size: 20)
        titleLabel.textColor = APP_TEXT_COLOR
        titleLabel.textAlignment = .center
        titleLabel.adjustsFontSizeToFitWidth = true
        titleLabel.minimumScaleFactor = 0.7
        navBar.setCustomTitleView(titleLabel, centered: true)
        buildLayout()
        // #1145: the owner changed the shop currency: money is redrawn
        NotificationCenter.default.addObserver(self, selector: #selector(currencyChanged), name: .shopCurrencyDidChange, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(photosChanged(_:)), name: .orderPhotosDidChange, object: nil)
        addPhotoPicker.presenter = self
        addPhotoPicker.onPicked = { [weak self] data in self?.addPickupPhoto(data) }
        load()
    }

    /// #1418 an upload moved on: redraw; once it is through, read the order for the new photos
    @objc private func photosChanged(_ note: Notification) {
        guard isViewLoaded, note.object as? Int == orderId else { return }
        if note.userInfo?["finished"] as? Bool == true {
            load()
        } else {
            render()
        }
    }

    @objc private func currencyChanged() {
        guard isViewLoaded else { return }
        render()
    }

    private func buildLayout() {
        view.backgroundColor = DS.Color.surface
        view.addSubview(scrollView)
        view.addSubview(bottomBar)
        view.addSubview(stateView)
        contentStack.axis = .vertical
        contentStack.spacing = 0
        scrollView.alwaysBounceVertical = true
        scrollView.refreshControl = pullRefresh
        pullRefresh.addTarget(self, action: #selector(pulled), for: .valueChanged)
        scrollView.addSubview(contentStack)
        contentStack.snp.makeConstraints { make in
            make.top.bottom.equalTo(scrollView.contentLayoutGuide)
            make.leading.trailing.equalTo(scrollView.frameLayoutGuide)
        }

        bottomBar.backgroundColor = DS.Color.surface
        let topLine = UIView()
        topLine.backgroundColor = DS.Color.border
        bottomBar.addSubview(topLine)
        topLine.snp.makeConstraints { make in
            make.top.leading.trailing.equalToSuperview()
            make.height.equalTo(1)
        }
        bottomStack.axis = .horizontal
        bottomStack.spacing = 10
        bottomBar.addSubview(bottomStack)
        bottomStack.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(12)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalTo(view.safeAreaLayoutGuide).offset(-DS.Spacing.sm)
        }

        scrollView.snp.makeConstraints { make in
            if let navBar = customNavBar {
                make.top.equalTo(navBar.snp.bottom)
            } else {
                make.top.equalTo(view.safeAreaLayoutGuide)
            }
            make.leading.trailing.equalTo(view.readableColumn()) // #973 centered column on iPad
            make.bottom.equalTo(bottomBar.snp.top)
        }
        bottomBar.snp.makeConstraints { make in
            make.leading.trailing.equalTo(view.readableColumn())
            make.bottom.equalToSuperview()
        }
        stateView.snp.makeConstraints { make in make.edges.equalTo(scrollView) }
        stateView.onRetry = { [weak self] in self?.load() }
    }

    // MARK: - Loading

    @objc private func pulled() {
        load()
    }

    private func load() {
        loadGeneration += 1
        let generation = loadGeneration
        if detail == nil {
            stateView.isHidden = false
            stateView.show(.loading)
        }
        OrderService.shared.loadOrderDetail(orderId: orderId) { [weak self] detail, error in
            DispatchQueue.main.async {
                guard let self, generation == self.loadGeneration else { return }
                self.pullRefresh.endRefreshing()
                if let detail {
                    self.detail = detail
                    self.orderViewModel = OrderViewModel(order: Order.from(detail: detail))
                    self.stateView.isHidden = true
                    self.render()
                    self.loadHistorySummary()
                    // #1418 photos left from a failed upload or a relaunch go out when the order opens
                    OrderPhotoUploader.shared.resume(orderId: self.orderId, field: .pickup)
                    if self.checkUnpaidAfterLoad {
                        self.checkUnpaidAfterLoad = false
                        _ = self.presentUnpaidIfNeeded(then: nil)
                    }
                    self.runStartActionIfReady()
                } else if self.detail == nil {
                    self.stateView.show(.error(error?.localizedDescription.localized() ?? ""))
                } else if let error {
                    UIAlertController.errorAlert(parent: self, error: error)
                }
            }
        }
    }

    /// One row of the changes endpoint gives the total and the newest instant; a failure leaves the row without a line
    private func loadHistorySummary() {
        guard ChangeHistoryLogic.currentUserCanView else { return }  // #670: the API answers 403 to OUTLET_STAFF
        TabsV2APIService.shared.orderChanges(orderId: orderId, limit: 1) { [weak self] page, _ in
            DispatchQueue.main.async {
                guard let self, let page else { return }
                // #1297: nothing changed yet -> the row keeps its description "Ai sửa gì, lúc nào"
                self.historySummary = page.total > 0 ? ChangeHistoryLogic.summary(total: page.total, latestAt: page.latestAt) : nil
            }
        }
    }

    private var payments: [OrderPaymentLine] {
        detail?.payments.map { OrderPaymentLine(amount: $0.amount, status: $0.status, notes: $0.notes) } ?? []
    }

    private func actions(for detail: OrderDetail) -> OrderDetailActions {
        let role = User.account()?.role
        return OrderDetailLogic.actions(
            orderType: detail.orderType,
            status: detail.status,
            canManageOrders: PermissionManager.shared.canManageOrders(),
            canDeleteCancelled: role == .outletAdmin || role == .merchant,
            itemsReceived: detail.itemsReceived
        )
    }

    private func lateDays(for detail: OrderDetail) -> Int {
        OrdersHomeLogic.lateDays(orderType: detail.orderType, status: detail.status,
                                 pickupPlanAt: detail.pickupPlanAt, returnPlanAt: detail.returnPlanAt,
                                 itemsReceivedAt: detail.itemsReceivedAt)
    }

    // MARK: - Render

    private func render() {
        guard let detail, let order = orderViewModel?.currentOrder else { return }
        customNavBar?.title = String(format: OrderDetailLogic.titleKey(orderType: detail.orderType).localized(),
                                     detail.orderNumber)
        contentStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        // #1285 (mockup 1b), #1435: status, customer, items, payment with the deposit stages, papers & collateral, notes; an 8pt
        // band between sections, each flat and edge to edge
        var sections: [UIView] = [statusSection(detail), customerSection(detail, order: order), itemsSection(detail)]
        sections.append(contentsOf: moneySections(detail))
        if let notes = notesSection(detail) { sections.append(notes) }
        for (index, section) in sections.enumerated() {
            if index > 0 { contentStack.addArrangedSubview(sectionBand()) }
            contentStack.addArrangedSubview(section)
        }
        let spacer = UIView()
        spacer.snp.makeConstraints { make in make.height.equalTo(DS.Spacing.xl) }
        contentStack.addArrangedSubview(spacer)
        renderActions(detail)
    }

    /// Same names and values as Android (OrderDetailV2Screen.kt). The app is locked to Light (Info.plist
    /// UIUserInterfaceStyle), so there is no dark variant. #1430: the owner took the warm note colours back; the band stays.
    static let sectionDividerColor = UIColor(hexString: "EEF0F4")
    static let itemNoteFillColor = UIColor(hexString: "FFF7E6")
    static let itemNoteInkColor = UIColor(hexString: "7A4A00")
    static let notesFillColor = UIColor(hexString: "FFFBEB")
    static let notesInkColor = UIColor(hexString: "78350F")

    /// The 8pt band between two sections (mockup: #EEF0F4, owner level 2)
    private func sectionBand() -> UIView {
        let band = UIView()
        band.backgroundColor = Self.sectionDividerColor
        band.snp.makeConstraints { make in make.height.equalTo(8) }
        return band
    }

    /// Small caps title of a section, with an optional control at the right
    private func sectionHeader(_ text: String, trailing: UIView? = nil) -> UIView {
        let label = UILabel()
        label.font = Utils.boldFont(size: DS.TextSize.secondary)
        label.textColor = DS.Color.textMuted
        label.text = text
        let row = UIStackView(arrangedSubviews: trailing.map { [label, $0] } ?? [label])
        row.axis = .horizontal
        row.alignment = .center
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(38) }
        return row
    }

    /// A titled section: header and rows in the side gutters
    private func titledSection(_ title: String, _ rows: [UIView], id: String? = nil) -> UIView {
        let column = UIStackView(arrangedSubviews: [sectionHeader(title)] + rows)
        column.axis = .vertical
        let section = padded(column, top: 0, bottom: DS.Spacing.sm)
        section.accessibilityIdentifier = id
        return section
    }

    /// The "Đang thuê" block runs edge to edge (#1279); under it the late banner, the rental dates of a cancelled order
    /// and the "Sẵn sàng giao" switch
    private func statusSection(_ detail: OrderDetail) -> UIView {
        let column = UIStackView(arrangedSubviews: [statusBox(detail)])
        column.axis = .vertical
        let extras = UIStackView()
        extras.axis = .vertical
        extras.spacing = DS.Spacing.sm
        let late = lateDays(for: detail)
        if OrderDetailLogic.showsLateBanner && late > 0 {
            extras.addArrangedSubview(lateBanner(detail, days: late))
        }
        // #1418 the photos are often below the first screen; a failed upload is told here
        if let failed = OrderPhotoLogic.failedCount(state: OrderPhotoUploader.shared.state(orderId: orderId, field: .pickup),
                                                    waiting: OrderPhotoUploader.shared.pending(orderId: orderId, field: .pickup)?.files.count ?? 0) {
            extras.addArrangedSubview(OrderPhotoSection.warningLine(count: failed, id: "order.detail.pickupPhotos") { [weak self] in
                guard let self else { return }
                OrderPhotoUploader.shared.resume(orderId: self.orderId, field: .pickup)
            })
        }
        if detail.orderType == .rent {
            // #643: the steps carry the dates; the row stays only where there are no steps (cancelled)
            if let from = detail.pickupPlanAt, let to = detail.returnPlanAt,
               !OrderDetailLogic.showsSteps(orderType: detail.orderType, status: detail.status) {
                let days = detail.rentalDuration ?? OrderDetailLogic.rentalDays(pickup: from, return: to) ?? 1
                extras.addArrangedSubview(keyValue("Rental dates".localized(),
                    "\(OrderDetailLogic.dayMonth(from)) → \(OrderDetailLogic.dayMonth(to)) · " + PluralText.format("%d days", count: days, days),
                    bold: true))
            }
            // #1744: items back, money to settle
            if detail.itemsReceived {
                extras.addArrangedSubview(itemsReceivedRow(detail))
            }
            if OrderDetailLogic.showsReadyToDeliver(orderType: detail.orderType, status: detail.status,
                                                    canUpdateOrders: PermissionManager.shared.hasPermission("orders.update")) {
                extras.addArrangedSubview(readyToDeliverRow(detail))
            }
        }
        if !extras.arrangedSubviews.isEmpty {
            // The warning is a filled box: it does not touch the band under it (the switch row has its own air)
            let warned = extras.arrangedSubviews.last?.accessibilityIdentifier == "order.detail.pickupPhotos.retry"
            column.addArrangedSubview(padded(extras, top: DS.Spacing.sm, bottom: warned ? DS.Spacing.sm : 0))
        }
        // #1515 (layout D): Đặt lại, Chia sẻ, Ghi chú under the status block
        column.addArrangedSubview(padded(quickRow(detail), top: DS.Spacing.sm, bottom: DS.Spacing.sm))
        return column
    }

    /// #1515 (layout D): the row of buttons under the status block. Đặt lại (blue, only with orders.create), Chia sẻ, Ghi chú
    /// (with the number of notes and photos). The ⋯ sheet keeps only the work on the order itself.
    private func quickRow(_ detail: OrderDetail) -> UIView {
        let row = UIStackView()
        row.axis = .horizontal
        row.spacing = DS.Spacing.sm
        row.distribution = .fillEqually
        for action in OrderDetailLogic.quickButtons(canCreateOrders: PermissionManager.shared.canCreateOrders()) {
            let title: String
            let id: String
            switch action {
            case .reorder: (title, id) = ("order.quick.reorder".localized(), "order.detail.reorder")
            case .share: (title, id) = ("order.quick.share".localized(), "order.detail.share")
            default:
                let count = OrderDetailLogic.notesCount(text: detail.notes, photoCount: noteImageURLs(detail).count)
                title = count > 0 ? String(format: "order.quick.notesCount".localized(), count) : "order.quick.notes".localized()
                id = "order.detail.notes"
            }
            let button = makeButton(title: title, style: .outline, symbol: OrderActionSheet.symbol(of: action))
            // Mockup D: Đặt lại is blue and bold (text and icon); Chia sẻ and Ghi chú have dark medium text, a grey icon;
            // every border is the light line (#E2E8F0), not the heavier outline of the bottom bar
            let emphasized = action == .reorder
            var config = button.configuration ?? .plain()
            config.titleLineBreakMode = .byTruncatingTail
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 6, bottom: 0, trailing: 6)
            config.background.cornerRadius = 12
            // #1744 (owner, 09/12): no border on Đặt lại, Chia sẻ, Ghi chú
            config.background.strokeColor = .clear
            config.background.strokeWidth = 0
            config.baseForegroundColor = emphasized ? DS.Color.primary : DS.Color.text
            config.imageColorTransformer = UIConfigurationColorTransformer { _ in emphasized ? DS.Color.primary : DS.Color.textMuted }
            config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
                var updated = attributes
                updated.font = emphasized ? Utils.boldFont(size: DS.TextSize.secondary) : Utils.mediumFont(size: DS.TextSize.secondary)
                return updated
            }
            button.configuration = config
            button.accessibilityIdentifier = id
            button.addAction(UIAction { [weak self] _ in self?.perform(action) }, for: .touchUpInside)
            button.snp.makeConstraints { make in make.height.equalTo(44) }
            row.addArrangedSubview(button)
        }
        return row
    }

    /// Mockup 1b: section "KHÁCH HÀNG", the bold name, the phone under it (tap dials) and a call icon at the right
    private func customerSection(_ detail: OrderDetail, order: Order) -> UIView {
        let customer = OrderDetailLogic.headerCustomer(name: order.customerName, phone: detail.customer.phone)
        let name = UILabel()
        name.font = Utils.boldFont(size: DS.TextSize.name)
        name.textColor = DS.Color.text
        name.numberOfLines = 2
        name.text = customer.name ?? "order.header.walkIn".localized()
        name.accessibilityIdentifier = "order.detail.customer"

        let line = UILabel()
        line.font = Utils.regularFont(size: DS.TextSize.secondary)
        line.textColor = DS.Color.textMuted
        line.numberOfLines = 0
        line.text = customer.phone
        line.accessibilityIdentifier = "order.detail.customerLine"

        let texts = UIStackView(arrangedSubviews: [name, line])
        texts.axis = .vertical
        texts.spacing = 4
        let row = UIStackView(arrangedSubviews: [texts])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = DS.Spacing.md
        if let phone = customer.phone {
            dialNumber = phone
            line.isUserInteractionEnabled = true
            line.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(dialCustomer(_:))))
            line.accessibilityLabel = "order.header.call".localized() + " " + phone
            line.accessibilityTraits = UIAccessibilityTraitButton
            let call = UIButton(type: .system)
            call.setImage(DS.symbol("phone", DS.Icon.md), for: .normal)
            call.tintColor = DS.Color.primary
            call.accessibilityLabel = "order.header.call".localized() + " " + phone
            call.addTarget(self, action: #selector(callTapped), for: .touchUpInside)
            call.snp.makeConstraints { make in make.size.equalTo(DS.touchTarget) }
            row.addArrangedSubview(call)
        }
        let section = titledSection("Customer".localized().uppercased(), [row])
        section.accessibilityIdentifier = "order.detail.customerSection"
        return section
    }

    private var dialNumber: String?

    @objc private func dialCustomer(_ gesture: UITapGestureRecognizer) { callTapped() }

    @objc private func callTapped() {
        guard let phone = dialNumber, let url = URL(string: "tel://\(phone)") else { return }
        UIApplication.shared.open(url)
    }

    private func statusBox(_ detail: OrderDetail) -> UIView {
        // #891: the same badge as the order list rows (one style, solid old-app colours)
        let tag = RowTagLabel.statusBadge(OrdersHomeLogic.statusTag(detail.status))
        tag.setContentHuggingPriority(.required, for: .vertical)
        let summary = UILabel()
        summary.font = UIFont(name: "Inter-SemiBold", size: DS.TextSize.secondary) ?? Utils.boldFont(size: DS.TextSize.secondary)
        summary.textColor = DS.Color.text
        summary.textAlignment = .right
        summary.numberOfLines = 2
        summary.adjustsFontSizeToFitWidth = true
        summary.minimumScaleFactor = 0.8
        summary.accessibilityIdentifier = "order.detail.summary"
        if detail.orderType == .sale {
            summary.text = DayFormatter.dmyTime(detail.createdAt) // #888 created with its time
        } else {
            let days = detail.rentalDuration
                ?? OrderDetailLogic.rentalDays(pickup: detail.pickupPlanAt, return: detail.returnPlanAt)
            let remainder = OrderDetailLogic.headerRemainder(status: detail.status, pickupPlanAt: detail.pickupPlanAt,
                                                             returnPlanAt: detail.returnPlanAt, itemsReceived: detail.itemsReceived)
            summary.text = OrderDetailLogic.headerSummary(days: days, remainder: remainder)
        }
        let topRow = UIStackView(arrangedSubviews: [tag, summary])
        topRow.axis = .horizontal
        topRow.alignment = .center
        topRow.spacing = DS.Spacing.sm

        let box = UIStackView(arrangedSubviews: [topRow])
        box.axis = .vertical
        box.spacing = 14
        box.isLayoutMarginsRelativeArrangement = true
        box.layoutMargins = UIEdgeInsets(top: 12, left: DS.Spacing.lg, bottom: 14, right: DS.Spacing.lg)
        box.backgroundColor = UIColor(hexString: "F8FAFC")
        if OrderDetailLogic.showsSteps(orderType: detail.orderType, status: detail.status) {
            box.addArrangedSubview(progressView(detail))
        }
        // #1618: which branch the order belongs to (owner with 2+ branches), as the web's store line
        if let branch = OrderDetailLogic.branchName(detail.outlet.name, role: ProductAccess.currentRole,
                                                    activeOutletCount: CurrentOutlet.shared.outlets.count) {
            let row = branchRow(branch)
            box.addArrangedSubview(row)
            box.setCustomSpacing(8, after: row)
        }
        // #891 (owner): who created the order, next to the created step; no line without a name
        if let creator = OrderDetailLogic.creatorName(detail) {
            let label = V2.label(String(format: "order.detail.createdBy".localized(), creator), size: DS.TextSize.secondary,
                                 color: DS.Color.textMuted, lines: 1)
            label.accessibilityIdentifier = "order.detail.createdBy"
            box.addArrangedSubview(label)
        }
        return box
    }

    /// #1618: store icon + branch name, one line
    private func branchRow(_ name: String) -> UIView {
        let icon = UIImageView(image: DS.symbol("storefront", DS.Icon.sm))
        icon.tintColor = DS.Color.textMuted
        icon.contentMode = .scaleAspectFit
        icon.setContentHuggingPriority(.required, for: .horizontal)
        icon.setContentCompressionResistancePriority(.required, for: .horizontal)
        let label = V2.label(name, size: DS.TextSize.secondary, color: DS.Color.text, lines: 1)
        label.lineBreakMode = .byTruncatingTail
        let row = UIStackView(arrangedSubviews: [icon, label])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 6
        row.isAccessibilityElement = true
        row.accessibilityLabel = "Branch".localized() + ": " + name
        row.accessibilityIdentifier = "order.detail.branch"
        return row
    }

    private func lateBanner(_ detail: OrderDetail, days: Int) -> UIView {
        let icon = UIImageView(image: DS.symbol("exclamationmark.triangle", DS.Icon.md))
        icon.tintColor = DS.Status.late.text
        icon.setContentHuggingPriority(.required, for: .horizontal)
        let title = UILabel()
        title.font = Utils.boldFont(size: DS.TextSize.body)
        title.textColor = UIColor(hexString: "991B1B")
        let subtitle = UILabel()
        subtitle.font = Utils.regularFont(size: DS.TextSize.secondary)
        subtitle.textColor = UIColor(hexString: "991B1B")
        if detail.status == .pickuped {
            title.text = PluralText.format("Return late %d days", count: days, days)
            subtitle.text = detail.returnPlanAt.map { String(format: "Due back %@".localized(), OrderDetailLogic.dayMonth($0)) }
        } else {
            title.text = PluralText.format("Hand-over late %d days", count: days, days)
            subtitle.text = detail.pickupPlanAt.map { String(format: "Planned hand-over %@".localized(), OrderDetailLogic.dayMonth($0)) }
        }
        let texts = UIStackView(arrangedSubviews: [title, subtitle])
        texts.axis = .vertical
        let row = UIStackView(arrangedSubviews: [icon, texts])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 10
        row.isLayoutMarginsRelativeArrangement = true
        row.layoutMargins = UIEdgeInsets(top: 10, left: 12, bottom: 10, right: 12)
        row.backgroundColor = UIColor(hexString: "FEF2F2")
        row.layer.cornerRadius = DS.Radius.card
        row.layer.borderWidth = 1
        row.layer.borderColor = UIColor(hexString: "FECACA").cgColor
        row.accessibilityElements = [texts]
        return row
    }

    /// Three steps, each a bar and a two-line label: "Đặt / 14/09/26", "Đã lấy / 01/10/26", "Trả / 07/10/26" (no time, #888)
    private func progressView(_ detail: OrderDetail) -> UIView {
        let steps = OrderDetailLogic.headerSteps(status: detail.status, createdAt: detail.createdAt,
                                                 pickupPlanAt: detail.pickupPlanAt, pickedUpAt: detail.pickedUpAt,
                                                 returnPlanAt: detail.returnPlanAt, returnedAt: detail.returnedAt,
                                                 itemsReceivedAt: detail.itemsReceivedAt)
        let row = UIStackView()
        row.axis = .horizontal
        row.spacing = 8
        row.distribution = .fillEqually
        row.alignment = .top
        for step in steps {
            let bar = UIView()
            bar.layer.cornerRadius = 2
            // #1744: "Đã nhận đồ" (money not settled) in orange
            bar.backgroundColor = step.itemsReceived ? Self.receivedInk : step.done ? DS.Color.primary : UIColor(hexString: "CBD5E1")
            bar.snp.makeConstraints { make in make.height.equalTo(4) }
            let label = UILabel()
            label.font = Utils.regularFont(size: 13)
            label.textColor = DS.Color.textMuted
            label.text = step.labelKey.localized()
            let day = UILabel()
            day.font = Utils.boldFont(size: DS.TextSize.body)
            // The accent marks a hand-over or return that happened; the booked day stays plain
            day.textColor = step.itemsReceived ? Self.receivedInk : step.done && step.kind != .booked ? DS.Color.primary : DS.Color.text
            // #888: the booked (created) step carries its time; pickup and return stay date-only
            // owner: the hand-over that happened carries its time too (Vietnam time)
            day.text = step.date.map { step.showsTime ? DayFormatter.dmyTime($0) : DayFormatter.dmy($0) } ?? "—"
            day.adjustsFontSizeToFitWidth = true
            day.minimumScaleFactor = 0.8
            let column = UIStackView(arrangedSubviews: [bar, label, day])
            column.axis = .vertical
            column.spacing = 2
            column.setCustomSpacing(8, after: bar)
            column.isAccessibilityElement = true
            column.accessibilityLabel = "\(label.text ?? "") \(day.text ?? "")"
            row.addArrangedSubview(column)
        }
        return row
    }

    /// "GIẤY TỜ & THẾ CHÂN" (#1279) on a picked-up rental; without `orders.update` only the papers line, when there is one
    /// #1418: the hand-over photos sit under the papers and collateral. An order without that section gets the photos
    /// alone, under their own small heading; an order without photos looks as before.
    private func collateralBlock(_ detail: OrderDetail, returnRow: UIView?) -> UIView? {
        let papers = papersBlock(detail, returnRow: returnRow)
        guard let photos = pickupPhotosSection(detail) else { return papers }
        guard let papers else { return photos }
        let column = UIStackView(arrangedSubviews: [papers, photos])
        column.axis = .vertical
        return column
    }

    private func papersBlock(_ detail: OrderDetail, returnRow: UIView?) -> UIView? {
        guard detail.orderType == .rent else { return nil }
        if OrderDetailLogic.canEditCollateral(orderType: detail.orderType, status: detail.status,
                                              canUpdateOrders: PermissionManager.shared.hasPermission("orders.update")) {
            return padded(collateralSection(detail, returnRow: returnRow), top: 0, bottom: DS.Spacing.sm)
        }
        if let papers = detail.collateralDetails?.trimmingCharacters(in: .whitespacesAndNewlines), !papers.isEmpty {
            return padded(keyValue("Collateral".localized(), papers), top: 0, bottom: 0)
        }
        return nil
    }

    /// #1279 section "GIẤY TỜ & THẾ CHÂN" with "Sửa" on a picked-up rental (mockup G22-G24, owner chose A): flat like the
    /// items section, a small caps title, the blue "Sửa" at the right, then two rows like "Đã lấy". No card, no border.
    private func collateralSection(_ detail: OrderDetail, returnRow: UIView?) -> UIView {
        let title = UILabel()
        title.font = Utils.boldFont(size: DS.TextSize.secondary)
        title.textColor = DS.Color.textMuted
        title.text = "order.collateral.card".localized().uppercased()
        let edit = UIButton(type: .system)
        edit.setTitle("order.collateral.edit".localized(), for: .normal)
        edit.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
        edit.tintColor = DS.Color.primary
        edit.contentHorizontalAlignment = .right
        edit.accessibilityIdentifier = "order.detail.collateralEdit"
        edit.addTarget(self, action: #selector(editCollateralTapped), for: .touchUpInside)
        edit.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(DS.touchTarget) }
        let top = UIStackView(arrangedSubviews: [title, edit])
        top.axis = .horizontal
        top.alignment = .center
        let none = "order.collateral.none".localized()
        let papersText = detail.collateralDetails?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let papers = keyValue("order.collateral.papersRow".localized(), papersText.isEmpty ? none : papersText)
        let money = keyValue("Collateral".localized(),
                             detail.securityDeposit > 0 ? MoneyFormatter.format(detail.securityDeposit) : none)
        setValueIdentifier(in: papers, "order.detail.collateralPapers")
        setValueIdentifier(in: money, "order.detail.collateralValue")
        // #1285: "Khi nhận trả: trả khách 500.000" closes the section
        let box = UIStackView(arrangedSubviews: [top, papers, money] + (returnRow.map { [$0] } ?? []))
        box.axis = .vertical
        box.accessibilityIdentifier = "order.detail.collateralSection"
        return box
    }

    /// the right-hand label of a `keyValue` row gets the id so a UI test reads the value
    private func setValueIdentifier(in row: UIView, _ id: String) {
        func labels(_ v: UIView) -> [UILabel] { (v as? UILabel).map { [$0] } ?? v.subviews.flatMap(labels) }
        labels(row).last?.accessibilityIdentifier = id
    }

    @objc private func editCollateralTapped() {
        guard let detail, presentedViewController == nil else { return }
        let sheet = CollateralEditSheetViewController(detail: detail)
        sheet.onSave = { [weak self] papers, securityDeposit in
            self?.saveCollateral(papers: papers, securityDeposit: securityDeposit)
        }
        if let presentation = sheet.sheetPresentationController {
            presentation.detents = [.medium()]
            presentation.prefersGrabberVisible = true
            presentation.preferredCornerRadius = 24
        }
        present(sheet, animated: true)
    }

    /// #1279: `PUT /api/orders/{id}` with papers and deposit only; the status stays PICKUPED and the detail reloads
    private func saveCollateral(papers: String, securityDeposit: Double) {
        guard let detail else { return }
        let request = OrderDetailLogic.collateralEditRequest(papers: papers, securityDeposit: securityDeposit,
                                                             currentPapers: detail.collateralDetails,
                                                             currentDeposit: detail.securityDeposit)
        showProgressText(text: "Updating...".localized())
        OrderService.shared.updateOrder(orderId: detail.id, request: request) { [weak self] updated, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                if let error {
                    self.handleStatusError(error)
                    return
                }
                if let updated { self.didChangeOrder(updated) } else { self.load() }
            }
        }
    }

    /// #1744: orange of "Đã nhận đồ · chờ trả tiền"
    static let receivedInk = UIColor(hexString: "C2410C")

    /// #1744 "Đã nhận đồ · chờ trả tiền", who and when, "Đủ đồ · note" (orange "Thiếu đồ · …"), under the status box
    private func itemsReceivedRow(_ detail: OrderDetail) -> UIView {
        let title = V2.label("order.receive.waiting".localized(), size: DS.TextSize.body, weight: .bold,
                             color: UIColor(hexString: "9A3412"), lines: 2)
        let by = V2.label(ItemsReceivedLogic.byLine(name: detail.itemsReceivedByName, at: detail.itemsReceivedAt) ?? "",
                          size: DS.TextSize.secondary, color: UIColor(hexString: "9A3412"), lines: 1)
        let state = V2.label(ItemsReceivedLogic.state(complete: detail.itemsComplete, note: detail.returnNotes),
                             size: DS.TextSize.body, weight: detail.itemsComplete == false ? .semibold : .regular,
                             color: detail.itemsComplete == false ? Self.receivedInk : DS.Color.text, lines: 0)
        state.accessibilityIdentifier = "order.detail.itemsReceived.state"
        let box = UIStackView(arrangedSubviews: [title, by, state])
        box.axis = .vertical
        box.spacing = 3
        box.setCustomSpacing(6, after: by)
        box.isLayoutMarginsRelativeArrangement = true
        box.layoutMargins = UIEdgeInsets(top: 10, left: 12, bottom: 10, right: 12)
        box.backgroundColor = UIColor(hexString: "FFF7ED")
        box.layer.cornerRadius = DS.Radius.card
        box.layer.borderWidth = 1
        box.layer.borderColor = UIColor(hexString: "FED7AA").cgColor
        box.accessibilityIdentifier = "order.detail.itemsReceived"
        return box
    }

    /// "Sẵn sàng giao" (#470, board CT-gon): title, subtitle and a switch that saves at once
    private func readyToDeliverRow(_ detail: OrderDetail) -> UIView {
        let title = UILabel()
        // Board: 15pt semibold (Inter-SemiBold ships in Info.plist UIAppFonts)
        title.font = UIFont(name: "Inter-SemiBold", size: DS.TextSize.body) ?? Utils.boldFont(size: DS.TextSize.body)
        title.textColor = DS.Color.text
        title.text = "Ready deliver".localized()
        let subtitle = UILabel()
        subtitle.font = Utils.regularFont(size: DS.TextSize.secondary)
        subtitle.textColor = DS.Color.textMuted
        subtitle.numberOfLines = 2
        subtitle.text = "order.readyToDeliver.subtitle".localized()
        let texts = UIStackView(arrangedSubviews: [title, subtitle])
        texts.axis = .vertical
        texts.spacing = 2

        let spinner = UIActivityIndicatorView(activityIndicatorStyle: .medium)
        spinner.hidesWhenStopped = true
        let toggle = UISwitch()
        toggle.onTintColor = .systemGreen
        toggle.isOn = detail.isReadyToDeliver
        toggle.isEnabled = !savingReady
        toggle.accessibilityLabel = "Ready deliver".localized()
        toggle.setContentHuggingPriority(.required, for: .horizontal)
        toggle.addAction(UIAction { [weak self, weak toggle, weak spinner] _ in
            guard let self, let toggle, let spinner else { return }
            self.setReadyToDeliver(toggle.isOn, toggle: toggle, spinner: spinner)
        }, for: .valueChanged)

        let row = UIStackView(arrangedSubviews: [texts, spinner, toggle])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = DS.Spacing.md
        row.isLayoutMarginsRelativeArrangement = true
        row.layoutMargins = UIEdgeInsets(top: 8, left: 0, bottom: 8, right: 0)
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(56) }
        return withDivider(row)
    }

    /// Same request as the old detail (`OrderViewModel.updateReadyToDeliverStatus`); reverts on failure
    private func setReadyToDeliver(_ ready: Bool, toggle: UISwitch, spinner: UIActivityIndicatorView) {
        guard !savingReady, let viewModel = orderViewModel else {
            toggle.setOn(!ready, animated: true)
            return
        }
        savingReady = true
        toggle.isEnabled = false
        spinner.startAnimating()
        viewModel.updateReadyToDeliverStatus(ready) { [weak self, weak toggle, weak spinner] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.savingReady = false
                spinner?.stopAnimating()
                toggle?.isEnabled = true
                switch result {
                case .success:
                    self.didChangeOrder(viewModel.currentOrder)
                case .failure(let error):
                    toggle?.setOn(!ready, animated: true)
                    UIAlertController.errorAlert(parent: self, error: error)
                }
            }
        }
    }

    /// Mockup 1b: "MÓN · N" (N counts the lines), the rows of style B, and on a sale "Tạm tính" under them. #1435: a rental has
    /// "Tạm tính" at the top of THANH TOÁN, so its last row has no line under it
    private func itemsSection(_ detail: OrderDetail) -> UIView {
        let isSale = detail.orderType == .sale
        var rows = detail.orderItems.enumerated().map { index, item in
            itemRow(item, orderType: detail.orderType, divider: isSale || index < detail.orderItems.count - 1)
        }
        if isSale {
            let subtotal = OrderDetailLogic.saleSubtotal(itemTotals: detail.orderItems.map(\.totalPrice))
            rows.append(keyValue("Subtotal".localized(), MoneyFormatter.format(subtotal), divider: false))
        }
        let section = titledSection(String(format: "ITEMS · %d".localized(), detail.orderItems.count), rows)
        section.accessibilityIdentifier = "order.detail.itemsSection"
        return section
    }

    /// Mockup 1b, style B: a 36pt photo, the name with the line total at the right, "SL × giá" under the name (a day
    /// block adds its sum, "120.000 (3 ngày) + 2 × 20.000"), and the item note in the yellow box (#891) as the last line
    private func itemRow(_ item: OrderItem, orderType: OrderType, divider: Bool) -> UIView {
        let image = UIImageView()
        image.contentMode = .scaleAspectFill
        image.clipsToBounds = true
        image.layer.cornerRadius = 8
        image.layer.borderWidth = 1
        image.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
        image.backgroundColor = UIColor(hexString: "E2E8F0")
        image.tintColor = DS.Color.textMuted
        image.kf.setImage(with: item.productImages?.first.flatMap { URL(string: $0) }, placeholder: UIImage(systemName: "tshirt"))
        image.snp.makeConstraints { make in make.size.equalTo(36) }

        let name = UILabel()
        name.font = Utils.boldFont(size: DS.TextSize.body)
        name.textColor = DS.Color.text
        name.numberOfLines = 2
        name.text = item.productName
        let total = UILabel()
        total.font = Utils.boldFont(size: DS.TextSize.body)
        total.textColor = DS.Color.text
        total.text = MoneyFormatter.format(item.totalPrice)
        total.setContentCompressionResistancePriority(.required, for: .horizontal)
        total.setContentHuggingPriority(.required, for: .horizontal)
        let top = UIStackView(arrangedSubviews: [name, total])
        top.axis = .horizontal
        top.alignment = .firstBaseline
        top.spacing = DS.Spacing.sm

        let lines = item.detailLines(orderType: orderType)
        let qty = V2.label(lines.line, size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
        qty.accessibilityIdentifier = "orderDetail.item.pricing"
        let texts = UIStackView(arrangedSubviews: [top, qty])
        texts.axis = .vertical
        texts.spacing = 4
        if let formula = lines.formula {
            let sum = V2.label(formula, size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
            sum.accessibilityIdentifier = "orderDetail.item.blockFormula"
            texts.addArrangedSubview(sum)
        }
        // #891 (owner): the item note is the last line of the item
        if let note = CartV2Logic.noteText(item.notes) {
            texts.addArrangedSubview(noteBox(note))
            texts.setCustomSpacing(6, after: texts.arrangedSubviews[texts.arrangedSubviews.count - 2])
        }

        let row = UIStackView(arrangedSubviews: [image, texts])
        row.axis = .horizontal
        row.alignment = .top
        row.spacing = DS.Spacing.md
        row.isLayoutMarginsRelativeArrangement = true
        row.layoutMargins = UIEdgeInsets(top: 10, left: 0, bottom: 10, right: 0)
        let tappable = tappableItem(row, item: item)
        return divider ? withDivider(tappable) : tappable
    }

    /// #1814: the whole line is one button (name as label) that opens the product detail. A transparent button sits
    /// behind the unchanged row, so the texts keep their own accessibility elements and ids.
    private func tappableItem(_ row: UIView, item: OrderItem) -> UIView {
        row.isUserInteractionEnabled = false
        let button = UIButton(type: .custom)
        button.accessibilityLabel = item.productName
        button.accessibilityIdentifier = "order.detail.item.\(item.productId ?? 0)"
        button.addAction(UIAction { [weak self] _ in self?.itemTapped(item) }, for: .touchUpInside)
        button.addAction(UIAction { [weak row] _ in row?.alpha = 0.55 }, for: [.touchDown, .touchDragEnter])
        button.addAction(UIAction { [weak row] _ in row?.alpha = 1 }, for: [.touchUpInside, .touchUpOutside, .touchCancel, .touchDragExit])
        let holder = UIView()
        holder.addSubview(button)
        holder.addSubview(row)
        button.snp.makeConstraints { make in make.edges.equalToSuperview() }
        row.snp.makeConstraints { make in make.edges.equalToSuperview() }
        return holder
    }

    /// #1814: load the line's product, then push the same detail screen as from the product list
    private func itemTapped(_ item: OrderItem) {
        guard case .open(let productId) = OrderItemOpenLogic.decide(productId: item.productId) else {
            showToast(message: "PRODUCT_NOT_FOUND".localized())
            return
        }
        guard openingItem.begin() else { return }
        ProductService.shared.loadProduct(productId: productId) { [weak self] product, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.openingItem.finish()
                guard let product else {
                    if let error { UIAlertController.errorAlert(parent: self, error: error) }
                    else { self.showToast(message: "PRODUCT_NOT_FOUND".localized()) }
                    return
                }
                let screen = ProductDetailViewController(product: product)
                screen.hidesBottomBarWhenPushed = true
                self.navigationController?.pushViewController(screen, animated: true)
            }
        }
    }

    /// Board D2: the item note on a light yellow box with a note icon, so it does not read as part of the name
    private func noteBox(_ note: String) -> UIView {
        let ink = Self.itemNoteInkColor
        let icon = UIImageView(image: DS.symbol("note.text", 14, weight: .semibold))
        icon.tintColor = ink
        icon.setContentHuggingPriority(.required, for: .horizontal)
        let label = UILabel()
        label.font = Utils.regularFont(size: DS.TextSize.secondary)
        label.textColor = ink
        label.numberOfLines = 0
        label.text = note
        label.accessibilityLabel = "cart.itemNote.label".localized() + ": " + note
        label.accessibilityIdentifier = "orderDetail.item.note"
        let line = UIStackView(arrangedSubviews: [icon, label])
        line.axis = .horizontal
        line.alignment = .firstBaseline
        line.spacing = 8
        let box = UIView()
        box.backgroundColor = Self.itemNoteFillColor
        box.layer.cornerRadius = 10
        box.addSubview(line)
        line.snp.makeConstraints { make in make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: 10, bottom: 8, right: 10)) }
        return box
    }

    /// Mockup 1b, #1435 (approved mockup, tab "odmoney"): "THANH TOÁN" is one block with the subtotal, discount, total, the deposit
    /// stages and the amount due. Then the papers & collateral section when the order has it. A sale keeps its own rows.
    private func moneySections(_ detail: OrderDetail) -> [UIView] {
        let stack = UIStackView()
        stack.axis = .vertical
        let discount = detail.discountAmount
        let paymentTitle = "order.detail.section.payment".localized()
        if detail.orderType == .sale {
            if discount > 0 {
                stack.addArrangedSubview(keyValue("Discount".localized(), MoneyFormatter.format(-discount), divider: false))
            }
            switch detail.status {
            case .completed:
                stack.addArrangedSubview(totalRow("Collected".localized(), MoneyFormatter.format(detail.totalAmount)))
            case .cancelled:
                stack.addArrangedSubview(totalRow("Order total".localized(), MoneyFormatter.format(detail.totalAmount)))
            default:
                let balance = OrderDetailLogic.balance(orderType: .sale, status: detail.status, total: detail.totalAmount,
                    deposit: 0, securityDeposit: 0, lateFee: 0, damageFee: 0, payments: payments)
                stack.addArrangedSubview(totalRow("To collect".localized(), MoneyFormatter.format(balance.amountDue)))
            }
            return [titledSection(paymentTitle, [stack], id: "order.detail.paymentSection")]
        }

        let collateralShown = OrderDetailLogic.canEditCollateral(orderType: detail.orderType, status: detail.status,
                                                                 canUpdateOrders: PermissionManager.shared.hasPermission("orders.update"))
        let block = OrderDetailLogic.moneyBlock(
            status: detail.status,
            subtotal: OrderDetailLogic.saleSubtotal(itemTotals: detail.orderItems.map(\.totalPrice)),
            discount: discount, total: detail.totalAmount, deposit: detail.depositAmount, securityDeposit: detail.securityDeposit,
            lateFee: detail.lateFee, damageFee: detail.damageFee, payments: payments, hasPlan: DepositPlanLogic.hasPlan(detail),
            stages: detail.installments, summary: detail.installmentSummary, collateralShown: collateralShown,
            cancelKept: detail.cancelKeptAmount, currency: ShopCurrencyStore.current, pickupTotal: detail.pickupTotalAmount)
        block.lines.forEach { stack.addArrangedSubview(moneyLine($0, detail: detail, plan: block.plan)) }
        var sections = [titledSection(paymentTitle, [stack], id: "order.detail.paymentSection")]
        // #1285: "Khi nhận trả" closes the papers & collateral section
        let returnRow = block.returnLine.map { moneyLine($0, detail: detail, plan: block.plan, afterDivider: true) }
        if let collateral = collateralBlock(detail, returnRow: returnRow) { sections.append(collateral) }
        return sections
    }

    /// #1435 one line of the money block of a rental
    private func moneyLine(_ line: OrderMoneyLine, detail: OrderDetail, plan: OrderMoneyPlan?, afterDivider: Bool = false) -> UIView {
        func money(_ amount: Double) -> String { MoneyFormatter.format(amount) }
        // on a rented order the fees still add to what is settled at return
        func fee(_ amount: Double) -> String { detail.status == .pickuped ? "+" + money(amount) : money(amount) }
        switch line {
        case .subtotal(let amount): return OrderMoneyViews.row("Subtotal".localized(), money(amount))
        case .discount(let amount): return OrderMoneyViews.row("Discount".localized(), money(-amount))
        case .rentalTotal(let amount): return OrderMoneyViews.row("order.detail.rentTotal".localized(), money(amount), bold: true)
        case .depositPaid(let amount): return OrderMoneyViews.row("share.deposit.paid".localized(), money(amount))
        case .stages: return stagesBlock(detail, plan: plan)
        case .cancelKept(let amount): return OrderMoneyViews.row("deposit.cancel.kept".localized(), money(amount))
        case .cancelRefund(let amount): return OrderMoneyViews.row("deposit.cancel.refund".localized(), money(amount))
        case .collateralMoney(let amount): return OrderMoneyViews.row("Collateral money".localized(), "+" + money(amount))
        case .alreadyCollected(let amount): return OrderMoneyViews.row("Already collected".localized(), money(-amount))
        case .lateFee(let amount): return OrderMoneyViews.row("Late fee".localized(), fee(amount))
        case .damageFee(let amount): return OrderMoneyViews.row("Surcharge".localized(), fee(amount)) // #1494: the extra fee is the "Phụ thu"
        // #1750: a Gia hạn's extra rent (+) or a total lowered after hand-over (−), settled at return
        case .rentChange(let amount): return OrderMoneyViews.row("order.rentChange".localized(), amount > 0 ? "+" + money(amount) : money(amount))
        case .collectAtHandOver(let amount): return OrderMoneyViews.due("Collect at hand-over".localized(), money(amount))
        case .cashAtHandOver(let lines):
            return OrderMoneyViews.due("share.cashAtHandover".localized(), money(lines.cash),
                                       sub: String(format: "order.detail.cashBreakdown".localized(), money(lines.rentalLeft), money(lines.collateral)))
        case .giveBackAtReturn(let amount):
            // #1744: once the items are back the money is settled at "Trả tiền"
            let key = detail.itemsReceived ? "order.settle.giveBack" : "At return: give back"
            return OrderMoneyViews.due(key.localized(), money(amount), afterDivider: afterDivider)
        case .collectAtReturn(let amount):
            let key = detail.itemsReceived ? "order.settle.collect" : "At return: collect"
            return OrderMoneyViews.due(key.localized(), money(amount), afterDivider: afterDivider)
        }
    }

    private func stagesBlock(_ detail: OrderDetail, plan: OrderMoneyPlan?) -> UIView {
        guard let plan else { return UIView() }
        let block = InstallmentCardView.make(
            detail: detail, role: User.account()?.role, plan: plan, width: view.bounds.width - 2 * DS.Spacing.lg,
            onEdit: { [weak self] in self?.openPlanEditor() },
            onStage: { [weak self] stage in self?.confirmVoid(stage) })
        let section = UIStackView(arrangedSubviews: [block])
        section.axis = .vertical
        section.accessibilityIdentifier = "deposit.section"
        return section
    }

    /// #1418 "Ảnh khi giao · N": nothing at all while the order has no photos
    private func pickupPhotosSection(_ detail: OrderDetail) -> UIView? {
        let uploader = OrderPhotoUploader.shared
        let urls = absoluteURLs(detail.pickupNotesImages)
        let entry = uploader.pending(orderId: orderId, field: .pickup)
        let waiting = entry?.files.compactMap { try? Data(contentsOf: $0) } ?? []
        guard !urls.isEmpty || !waiting.isEmpty else { return nil }
        let canAdd = OrderPhotoLogic.canAddLater(status: detail.status, serverCount: urls.count, pendingCount: waiting.count,
                                                 canUpdateOrders: PermissionManager.shared.hasPermission("orders.update"))
        let content = OrderPhotoSection.content(
            title: "order.photos.atHandOver".localized(), urls: urls, waiting: waiting, id: "order.detail.pickupPhotos",
            onOpen: { [weak self] image in self?.showFullScreen(image) },
            onAdd: canAdd ? { [weak self] source in self?.addPhotoPicker.chooseSource(from: source) } : nil)
        return padded(content, top: 0, bottom: DS.Spacing.md)
    }

    /// "Thêm" on the detail: the photo is queued at once, like those of the sheet
    private func addPickupPhoto(_ data: Data?) {
        guard let data, let detail else { return }
        let baseline = OrderPhotoField.pickup.serverCount(in: detail)
        guard OrderPhotoLogic.canAdd(count: baseline) else { return }
        OrderPhotoUploader.shared.add(orderId: orderId, field: .pickup, baseline: baseline, photos: [data])
        render()
    }

    private func notesSection(_ detail: OrderDetail) -> UIView? {
        let text = detail.notes?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let urls = noteImageURLs(detail)
        // #519 (board CT-thao-tac): notes are added and edited from "Ghi chú" in the ⋯ sheet, so the section has no
        // button of its own and is left out while there is no note
        guard !text.isEmpty || !urls.isEmpty else { return nil }

        let title = UILabel()
        title.font = Utils.boldFont(size: DS.TextSize.secondary)
        title.textColor = DS.Color.textMuted
        title.text = "NOTES".localized()
        title.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(38) }

        let stack = UIStackView(arrangedSubviews: [title])
        stack.axis = .vertical
        stack.spacing = DS.Spacing.xs

        if !text.isEmpty || !urls.isEmpty {
            let box = UIStackView()
            box.axis = .vertical
            box.spacing = DS.Spacing.sm
            box.isLayoutMarginsRelativeArrangement = true
            box.layoutMargins = UIEdgeInsets(top: 10, left: 12, bottom: 10, right: 12)
            box.backgroundColor = Self.notesFillColor
            box.layer.cornerRadius = 10
            if !text.isEmpty {
                let label = UILabel()
                label.numberOfLines = 0
                label.font = Utils.regularFont(size: DS.TextSize.body)
                label.textColor = Self.notesInkColor
                label.text = text
                box.addArrangedSubview(label)
            }
            if !urls.isEmpty {
                let thumbs = UIStackView()
                thumbs.axis = .horizontal
                thumbs.spacing = DS.Spacing.sm
                for url in urls {
                    let thumb = UIButton(type: .custom)
                    thumb.imageView?.contentMode = .scaleAspectFill
                    thumb.clipsToBounds = true
                    thumb.layer.cornerRadius = 10
                    thumb.backgroundColor = UIColor(hexString: "E2E8F0")
                    thumb.kf.setImage(with: URL(string: url), for: .normal, placeholder: UIImage(systemName: "photo"))
                    thumb.accessibilityLabel = "Note photo".localized()
                    thumb.addAction(UIAction { [weak self, weak thumb] _ in
                        guard let image = thumb?.image(for: .normal) else { return }
                        self?.showFullScreen(image)
                    }, for: .touchUpInside)
                    thumb.snp.makeConstraints { make in make.size.equalTo(48) }
                    thumbs.addArrangedSubview(thumb)
                }
                thumbs.addArrangedSubview(UIView())
                box.addArrangedSubview(thumbs)
            }
            stack.addArrangedSubview(box)
        }
        return padded(stack, top: 0, bottom: DS.Spacing.md)
    }

    // MARK: - Bottom bar and menu

    private func renderActions(_ detail: OrderDetail) {
        let actions = actions(for: detail)
        bottomStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        // #1515: no row in the sheet (a staff member on a returned order) = no ⋯
        moreButton.isHidden = !OrderDetailLogic.showsMore(OrderDetailLogic.sheetActions(
            actions, orderType: detail.orderType, canViewHistory: ChangeHistoryLogic.currentUserCanView))

        var buttons: [UIView] = []
        switch actions.primary {
        case .handOver:
            buttons.append(shortPrintButton())
            if DepositPlanLogic.blocksHandOver(hasPlan: detail.hasDepositPlan, status: detail.status, stages: detail.installments) {
                // #1380: the API refuses the hand-over until the stage is collected. #1400: collect it from here
                let stages = detail.installments ?? []
                if let stage = DepositPlanLogic.stageToCollectBeforeHandOver(hasPlan: detail.hasDepositPlan, status: detail.status, stages: stages),
                   let number = DepositPlanLogic.stageNumber(stages, key: stage.key) {
                    let collect = makeButton(title: String(format: "deposit.card.collectStage".localized(), number), style: .primary, symbol: "banknote")
                    collect.accessibilityIdentifier = "order.detail.collectStage"
                    collect.addAction(UIAction { [weak self] _ in self?.presentCollect(stage) }, for: .touchUpInside)
                    buttons.append(collect)
                    break
                }
                let line = V2.label("order.detail.stageUnpaid".localized(), size: DS.TextSize.body, weight: .semibold, color: DS.Color.textMuted, lines: 2)
                line.textAlignment = .center
                line.accessibilityIdentifier = "order.detail.stageUnpaid"
                buttons.append(line)
                break
            }
            let due = OrderDetailLogic.handOver(total: detail.totalAmount, deposit: detail.depositAmount,
                                                securityDeposit: detail.securityDeposit, payments: payments).due
            let title = due > 0
                ? String(format: "Hand over · collect %@".localized(), MoneyFormatter.format(due))
                : "Hand over items".localized()
            let primary = makeButton(title: title, style: .primary, symbol: "tray.and.arrow.up")
            primary.addTarget(self, action: #selector(handOverTapped), for: .touchUpInside)
            buttons.append(primary)
        case .takeReturn:
            buttons.append(shortPrintButton())
            // #1744: the items are back: "Hoàn tiền 850.000" / "Thu tiền 150.000" settles the money (same sheet, without the tick)
            let settle = OrderDetailLogic.returnMoney(lateFee: detail.lateFee, damageFee: detail.damageFee,
                                                      securityDeposit: detail.securityDeposit, payments: payments,
                                                      deposit: detail.depositAmount, total: detail.totalAmount,
                                                      pickupTotal: detail.pickupTotalAmount)
            let primary = detail.itemsReceived
                ? makeButton(title: OrderDetailLogic.settleButtonTitle(settle), style: .primary, symbol: "banknote")
                : makeButton(title: "Take back items".localized(), style: .primary, symbol: "tray.and.arrow.down")
            primary.accessibilityIdentifier = detail.itemsReceived ? "order.detail.settle" : "order.detail.takeReturn"
            primary.addTarget(self, action: #selector(takeReturnTapped), for: .touchUpInside)
            buttons.append(primary)
        case .none:
            if detail.orderType == .sale && actions.canCancel {
                let cancel = makeButton(title: "Cancel order".localized(), style: .destructive, symbol: "xmark.circle")
                cancel.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
                buttons.append(cancel)
            }
            let print = makeButton(title: "Print receipt".localized(), style: buttons.isEmpty ? .outline : .primary, symbol: "printer")
            print.addTarget(self, action: #selector(printTapped), for: .touchUpInside)
            buttons.append(print)
        }
        for button in buttons {
            bottomStack.addArrangedSubview(button)
            button.snp.makeConstraints { make in make.height.equalTo(52) }
        }
        if buttons.count == 2 {
            buttons[1].snp.makeConstraints { make in make.width.equalTo(buttons[0]).multipliedBy(2) }
        }
    }

    /// #930: "In" (with the printer icon, #1515) next to Giao đồ / Nhận trả; Edit is in the ⋯ sheet
    private func shortPrintButton() -> UIButton {
        let print = makeButton(title: "Print".localized(), style: .outline, symbol: "printer")
        print.accessibilityIdentifier = "orderDetail.print"
        print.addTarget(self, action: #selector(printTapped), for: .touchUpInside)
        return print
    }

    // MARK: - ⋯ sheet (#519, board CT-thao-tac)

    @objc private func moreTapped() {
        guard let detail, presentedViewController == nil else { return }
        let sheetActions = OrderDetailLogic.sheetActions(actions(for: detail), orderType: detail.orderType,
                                                         canViewHistory: ChangeHistoryLogic.currentUserCanView)
        let rows: (OrderSheetAction) -> OrderActionSheet.Row = { [weak self] action in
            OrderActionSheet.Row(action: action, title: OrderActionSheet.title(of: action),
                                 subtitle: self?.sheetSubtitle(action, detail: detail))
        }
        let sheet = OrderActionSheet(main: sheetActions.main.map(rows), destructive: sheetActions.destructive.map(rows))
        sheet.onSelect = { [weak self] action in self?.perform(action) }
        present(sheet, animated: true)
    }

    private func sheetSubtitle(_ action: OrderSheetAction, detail: OrderDetail) -> String? {
        switch action {
        case .print:
            let ip = Utils.loadBillPrinter().trimmingCharacters(in: .whitespaces)
            return ip.isEmpty ? nil : String(format: "order.sheet.print.printer".localized(), ip)
        case .notes:
            return OrderDetailLogic.notesSubtitle(text: detail.notes, photoCount: noteImageURLs(detail).count)
        case .history:
            return historySummary ?? "order.sheet.history.subtitle".localized()
        case .cancel:
            return "order.sheet.cancel.subtitle".localized()
        case .delete:
            return "order.sheet.delete.subtitle".localized()
        case .share:
            return "order.sheet.share.subtitle".localized()
        case .edit:
            return "order.sheet.edit.subtitle".localized()
        case .reorder:
            return nil
        }
    }

    /// The same handlers as the bottom bar and the old menu
    private func perform(_ action: OrderSheetAction) {
        switch action {
        case .print: printTapped()
        case .share: shareTapped()
        case .notes: editNotesTapped()
        case .edit: editOrderTapped()
        case .history: openHistory()
        case .cancel: cancelTapped()
        case .delete: deleteTapped()
        case .reorder: reorderTapped()
        }
    }

    private func openHistory() {
        guard ChangeHistoryLogic.currentUserCanView else { return }
        guard let detail, let order = orderViewModel?.currentOrder else { return }
        let customer = order.customerName.trimmingCharacters(in: .whitespaces)
        let history = ChangeHistoryViewController(subject: .order(id: orderId, number: detail.orderNumber,
                                                                  customer: customer.isEmpty ? nil : customer))
        history.hidesBottomBarWhenPushed = true
        navigationController?.pushViewController(history, animated: true)
    }

    // MARK: - Actions

    @objc private func printTapped() {
        orderViewModel?.printOrder { [weak self] result in
            DispatchQueue.main.async {
                if case .failure(let error) = result {
                    PrintFeedback.showFailure(error, from: self)
                }
            }
        }
    }

    /// #1515 "Đặt lại": the products of the lines (today's prices) → a new cart beside any draft → the cart screen
    private func reorderTapped() {
        guard let detail, presentedViewController == nil else { return }
        showProgressText(text: nil)
        var products: [Int: Product] = [:]
        let group = DispatchGroup()
        for id in Set(detail.orderItems.compactMap(\.productId).filter { $0 > 0 }) {
            group.enter()
            ProductService.shared.loadProduct(productId: id) { product, _ in
                DispatchQueue.main.async {
                    if let product { products[id] = product }
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            self.hideProgress()
            let built = ReorderCartBuilder.cart(from: detail, products: products)
            guard let cart = built.cart else {
                self.showToast(message: "order.reorder.empty".localized())
                return
            }
            guard CartStore.shared.startReorderCart(cart) else {
                let alert = UIAlertController(title: nil, message: "order.reorder.limit".localized(), preferredStyle: .alert)
                alert.addAction(UIAlertAction(title: "OK", style: .default))
                self.present(alert, animated: true)
                return
            }
            let cartScreen = CartV2ViewController()
            cartScreen.hidesBottomBarWhenPushed = true
            self.navigationController?.pushViewController(cartScreen, animated: true)
            if built.skipped > 0 {
                cartScreen.view.layoutIfNeeded()
                cartScreen.showToast(message: String(format: "order.reorder.skipped".localized(), built.skipped))
            }
        }
    }

    /// #640: the share image (order detail with its payments, the bill's VietQR), then the share sheet
    private func shareTapped() {
        guard let detail else { return }
        OrderSharePresenter.share(OrderShareSource(detail: detail), from: self, sourceView: view)
    }

    @objc private func editOrderTapped() {
        guard let order = orderViewModel?.currentOrder else { return }
        let payments = detail == nil ? nil : self.payments
        navigationController?.popViewController(animated: false)
        OrderEditLauncher.startEditing(order, payments: payments)
    }

    @objc private func handOverTapped() {
        // #1199: stages nobody collected block the hand-over: collect them first, then hand over
        if presentUnpaidIfNeeded(then: { [weak self] in self?.presentSheet(.handOver) }) { return }
        presentSheet(.handOver)
    }

    @objc private func takeReturnTapped() {
        presentSheet(.takeReturn)
    }

    private func presentSheet(_ mode: OrderHandOverSheetViewController.Mode) {
        guard let detail else { return }
        // #1419 at return the hand-over photos are shown to compare, the same as the row on this screen
        let compareURLs = mode == .takeReturn ? absoluteURLs(detail.pickupNotesImages) : []
        let compareWaiting = mode == .takeReturn
            ? OrderPhotoUploader.shared.pending(orderId: orderId, field: .pickup)?.files.compactMap { try? Data(contentsOf: $0) } ?? []
            : []
        let sheet = OrderHandOverSheetViewController(mode: mode, detail: detail, lateDays: lateDays(for: detail),
                                                     photos: mode == .handOver ? handOverPhotoDraft : [],
                                                     comparePhotoURLs: compareURLs, comparePhotosWaiting: compareWaiting)
        sheet.onConfirm = { [weak self] lateFee, damageFee, note in
            self?.confirm(mode, lateFee: lateFee, damageFee: damageFee, note: note)
        }
        sheet.onReceive = { [weak self] complete, note, surcharge in
            self?.receiveItems(complete: complete, note: note, surcharge: surcharge)
        }
        sheet.onHandOver = { [weak self] papers, securityDeposit, photos in
            self?.confirmHandOver(papers: papers, securityDeposit: securityDeposit, photos: photos)
        }
        sheet.onCancel = { [weak self] in self?.returnToListIfStartedFromRow() }
        // #1762: a discount, a new return day or fewer items go through Sửa đơn; the link is for whoever may edit this order
        if mode == .takeReturn,
           RentedOrderEdit.showsReturnEditLink(canEdit: actions(for: detail).canEdit, orderType: detail.orderType, status: detail.status) {
            sheet.onEdit = { [weak self] in self?.editOrderTapped() }
        }
        if let presentation = sheet.sheetPresentationController {
            // #1418: the hand-over sheet opens tall, so the photo buttons and the money show together (layout A2).
            // #1419: the return sheet too when it has photos; without them it stays as it was
            // #1744: the return sheet always: the tick, the note and "Nhận đồ, trả sau", or the received box at
            // settling, push the money total under the buttons of a half-height sheet
            presentation.detents = [.large()]
            presentation.prefersGrabberVisible = true
            presentation.preferredCornerRadius = 24
        }
        present(sheet, animated: true)
    }

    private func confirm(_ mode: OrderHandOverSheetViewController.Mode, lateFee: Double, damageFee: Double, note: String = "") {
        guard let detail, let viewModel = orderViewModel else { return }
        showProgressText(text: "Updating...".localized())
        // #1494 one "Phụ thu": saved only when the total changed, then as damageFee with lateFee 0
        let update = mode == .takeReturn
            ? OrderDetailLogic.surchargeUpdate(typed: lateFee + damageFee, savedLateFee: detail.lateFee, savedDamageFee: detail.damageFee)
            : nil
        // #1744: a note typed in the return sheet is kept as the return note
        let noteChanged = mode == .takeReturn && !note.isEmpty && note != (detail.returnNotes ?? "")
        guard update != nil || noteChanged else {
            changeStatus(with: viewModel)
            return
        }
        let request = UpdateOrderRequest(returnNotes: noteChanged ? note : nil, damageFee: update?.damageFee, lateFee: update?.lateFee)
        OrderService.shared.updateOrder(orderId: detail.id, request: request) { [weak self] updated, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.hideProgress()
                    self.handleStatusError(error)
                    return
                }
                self.changeStatus(with: updated.map { OrderViewModel(order: $0) } ?? viewModel)
            }
        }
    }

    /// #1744 "Nhận đồ, trả sau": `PUT` with `itemsReceived`, the note and the surcharge; the order stays PICKUPED
    private func receiveItems(complete: Bool, note: String, surcharge: Double) {
        guard let detail else { return }
        let update = OrderDetailLogic.surchargeUpdate(typed: surcharge, savedLateFee: detail.lateFee, savedDamageFee: detail.damageFee)
        var request = UpdateOrderRequest(returnNotes: note, damageFee: update?.damageFee, lateFee: update?.lateFee)
        request.itemsReceived = true
        request.itemsComplete = complete
        showProgressText(text: "Updating...".localized())
        OrderService.shared.updateOrder(orderId: detail.id, request: request) { [weak self] updated, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                if let error {
                    self.handleStatusError(error)
                    return
                }
                if let updated {
                    self.didChangeOrder(updated)
                } else {
                    OrdersChangeSignal.post()
                    self.load()
                }
                self.returnToListIfStartedFromRow()
            }
        }
    }

    /// RESERVED → PICKUPED with the optional papers / security deposit of the sheet (#427)
    private func confirmHandOver(papers: String, securityDeposit: Double, photos: [Data]) {
        guard let viewModel = orderViewModel else { return }
        let baseline = detail.map(OrderPhotoField.pickup.serverCount(in:)) ?? 0
        showProgressText(text: "Updating...".localized())
        viewModel.handOver(papers: papers, securityDeposit: securityDeposit) { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                switch result {
                case .success:
                    // #1418 the status went through; the photos follow on their own and cannot undo it
                    self.handOverPhotoDraft = []
                    if !photos.isEmpty {
                        OrderPhotoUploader.shared.add(orderId: self.orderId, field: .pickup, baseline: baseline, photos: photos)
                    }
                    self.didChangeOrder(viewModel.currentOrder)
                    self.returnToListIfStartedFromRow()
                case .failure(let error):
                    self.handOverPhotoDraft = photos
                    self.handleStatusError(error as NSError)
                }
            }
        }
    }

    /// PICKUPED → RETURNED through the current OrderViewModel rules
    private func changeStatus(with viewModel: OrderViewModel) {
        viewModel.saveOrder { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                switch result {
                case .success:
                    self.didChangeOrder(viewModel.currentOrder)
                    self.returnToListIfStartedFromRow()
                case .failure(let error):
                    self.handleStatusError(error as NSError)
                }
            }
        }
    }

    @objc private func cancelTapped() {
        // #1199: an order with collected stages: "Khách đã trả / Tiệm giữ lại / Hoàn cho khách"
        // #1491: so is a RENT order without a plan that was not handed over, with its single deposit
        if let detail, let collected = DepositPlanLogic.cancelSheetCollected(
            hasPlan: DepositPlanLogic.hasPlan(detail), planCollected: detail.installmentSummary?.collected ?? 0,
            orderType: detail.orderType, status: detail.status, depositAmount: detail.depositAmount, role: User.account()?.role) {
            presentCancelSheet(detail, collected: collected)
            return
        }
        UIAlertController.alert(
            parent: self,
            title: "order.cancel.title".localized(),
            message: "order.cancel.confirmation".localized(),
            okTitle: "common.action.confirm".localized(),
            cancelTitle: "common.action.cancel".localized(),
            okAction: { [weak self] _ in self?.performCancel() },
            cancelAction: nil
        )
    }

    private func performCancel(kept: Double = 0, note: String? = nil) {
        guard let viewModel = orderViewModel else { return }
        showProgressText(text: "Updating...".localized())
        viewModel.cancelOrder(keptAmount: kept, note: note) { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                switch result {
                case .success:
                    self.didChangeOrder(viewModel.currentOrder)
                case .failure(let error):
                    self.handleStatusError(error as NSError)
                }
            }
        }
    }

    private func deleteTapped() {
        UIAlertController.alert(
            parent: self,
            title: "Delete Order".localized(),
            message: "Are you sure you want to delete this order? This action cannot be undone.".localized(),
            okTitle: "Delete".localized(),
            cancelTitle: "Cancel".localized(),
            okAction: { [weak self] _ in self?.performDelete() },
            cancelAction: nil
        )
    }

    private func performDelete() {
        guard let viewModel = orderViewModel else { return }
        showProgressText(text: "Deleting order...".localized())
        viewModel.deleteOrder { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                switch result {
                case .success:
                    OrderListViewModel.shared.setNeedsRefresh()
                    OrdersChangeSignal.post()
                    self.navigationController?.popViewController(animated: true)
                case .failure(let error):
                    UIAlertController.errorAlert(parent: self, error: error)
                }
            }
        }
    }

    @objc private func editNotesTapped() {
        guard let detail else { return }
        let original = noteImageURLs(detail)
        // #477: full-screen editor of board GC-ghi-chu
        let editor = OrderNotesEditorViewController(text: detail.notes ?? "", savedURLs: original, orderNumber: detail.orderNumber)
        editor.onSave = { [weak self] text, kept, added in
            self?.saveNotes(text: text, original: original, kept: kept, added: added)
        }
        present(editor, animated: true)
    }

    private func saveNotes(text: String, original: [String], kept: [String], added: [UIImage]) {
        guard let viewModel = orderViewModel else { return }
        guard let plan = OrderDetailLogic.notesPlan(original: original, kept: kept, newCount: added.count) else {
            UIAlertController.alert(parent: self, title: "Limit reached".localized(),
                                    message: String(format: "You can attach up to %d images.".localized(), OrderDetailLogic.maxNotePhotos))
            return
        }
        // Same ~180KB note photos as the old detail (#435); the API compresses again as a backstop (#477)
        let data = added.compactMap(NoteEditorLogic.compressedJPEG)
        showProgressText(text: "Updating...".localized())
        viewModel.updateNotes(text, keptNoteImageURLs: plan.keptURLs, newNoteImageData: data.isEmpty ? nil : data) { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                switch result {
                case .success:
                    self.didChangeOrder(viewModel.currentOrder)
                case .failure(let error):
                    UIAlertController.errorAlert(parent: self, error: error)
                    self.load()
                }
            }
        }
    }

    // MARK: - Thu cọc theo giai đoạn (#1199)

    private func openPlanEditor() {
        guard let detail else { return }
        let editor = EditDepositPlanViewController(detail: detail, canEdit: DepositPlanLogic.canEditPlan(role: User.account()?.role))
        editor.onSaved = { [weak self] in
            OrdersChangeSignal.post()
            self?.load()
        }
        navigationController?.pushViewController(editor, animated: true)
    }

    private func presentCollect(_ stage: OrderInstallment, then: (() -> Void)? = nil) {
        guard let detail, presentedViewController == nil else { return }
        let number = DepositPlanLogic.stageNumber(detail.installments ?? [], key: stage.key) ?? 1
        let sheet = CollectInstallmentSheet(detail: detail, stage: stage, number: number)
        sheet.onCollected = { [weak self] in
            OrdersChangeSignal.post()
            self?.reloadThen(then)
        }
        present(sheet, animated: true)
    }

    /// Reload the order, then run `then` (the hand-over goes on once the last stage is collected)
    private func reloadThen(_ then: (() -> Void)?) {
        OrderService.shared.loadOrderDetail(orderId: orderId) { [weak self] detail, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                if let detail {
                    self.detail = detail
                    self.orderViewModel = OrderViewModel(order: Order.from(detail: detail))
                    self.render()
                }
                then?()
            }
        }
    }

    /// Shows the stages still to collect before a hand-over; false when there are none
    private func presentUnpaidIfNeeded(then: (() -> Void)?) -> Bool {
        guard let detail, detail.status == .reserved, DepositPlanLogic.hasPlan(detail), presentedViewController == nil else { return false }
        let stages = detail.installments ?? []
        let unpaid = DepositPlanLogic.unpaidBeforePickup(stages)
        guard !unpaid.isEmpty else { return false }
        let sheet = UnpaidStagesSheet(unpaid: unpaid, all: stages)
        sheet.onCollect = { [weak self] stage in
            self?.presentCollect(stage, then: { [weak self] in
                // more stages left: ask again; none left: the hand-over goes on
                if self?.presentUnpaidIfNeeded(then: then) == false { then?() }
            })
        }
        present(sheet, animated: true)
        return true
    }

    private func confirmVoid(_ stage: OrderInstallment) {
        guard let detail else { return }
        let number = DepositPlanLogic.stageNumber(detail.installments ?? [], key: stage.key) ?? 1
        UIAlertController.alert(parent: self, title: String(format: "deposit.void.title".localized(), number),
                                message: String(format: "deposit.void.message".localized(), MoneyFormatter.format(stage.paidAmount)),
                                okTitle: "deposit.void.confirm".localized(), cancelTitle: "common.action.cancel".localized(),
                                okAction: { [weak self] _ in self?.void(stage) }, cancelAction: nil)
    }

    private func void(_ stage: OrderInstallment) {
        showProgressText(text: "Updating...".localized())
        DepositPlanAPIService.shared.void(orderId: orderId, key: stage.key, note: nil) { [weak self] ok, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.hideProgress()
                if ok {
                    OrdersChangeSignal.post()
                    self.load()
                } else if let error {
                    UIAlertController.errorAlert(parent: self, error: error)
                }
            }
        }
    }

    private func presentCancelSheet(_ detail: OrderDetail, collected: Double) {
        guard presentedViewController == nil else { return }
        let sheet = CancelDepositOrderSheet(orderNumber: OrdersHomeLogic.shortNumber(detail.orderNumber),
                                            collected: collected,
                                            policy: detail.depositPlanPolicy ?? DepositModeStore.latest?.cancellationPolicy,
                                            canKeep: DepositPlanLogic.canKeepOnCancel(role: User.account()?.role))
        sheet.onConfirm = { [weak self, weak sheet] kept, note in
            sheet?.dismiss(animated: true) { self?.performCancel(kept: kept, note: note) }
        }
        present(sheet, animated: true)
    }

    private func didChangeOrder(_ order: Order) {
        OrderListViewModel.shared.updateOrder(order)
        OrderListViewModel.shared.setNeedsRefresh()
        OrdersChangeSignal.post() // #674: Orders, Calendar and Overview mark themselves dirty
        load()
    }

    /// 4xx (e.g. INVALID_ORDER_STATUS): show the message and reload the order
    private func handleStatusError(_ error: NSError) {
        let outcome = OrderDetailLogic.statusErrorOutcome(error)
        if outcome.reload, let detail, DepositPlanLogic.hasPlan(detail) { checkUnpaidAfterLoad = true }
        UIAlertController.alert(parent: self, title: "Error".localized(), message: outcome.message) { [weak self] _ in
            if outcome.reload { self?.load() }
        }
    }

    // MARK: - Helpers

    private func noteImageURLs(_ detail: OrderDetail) -> [String] {
        absoluteURLs(detail.notesImages)
    }

    private func absoluteURLs(_ paths: [String]?) -> [String] {
        let base = APIEndpoint.currentBaseURL
        return (paths ?? []).map { path in
            path.hasPrefix("http") ? path : (base.hasSuffix("/") ? base + path : base + "/" + path)
        }
    }

    private func showFullScreen(_ image: UIImage) {
        let viewer = UIViewController()
        viewer.view.backgroundColor = .black
        let imageView = UIImageView(image: image)
        imageView.contentMode = .scaleAspectFit
        viewer.view.addSubview(imageView)
        imageView.snp.makeConstraints { make in make.edges.equalTo(viewer.view.safeAreaLayoutGuide) }
        let close = UIButton(type: .system)
        close.setImage(UIImage(systemName: "xmark.circle.fill"), for: .normal)
        close.tintColor = .white
        close.accessibilityLabel = "Close".localized()
        close.addAction(UIAction { [weak viewer] _ in viewer?.dismiss(animated: true) }, for: .touchUpInside)
        viewer.view.addSubview(close)
        close.snp.makeConstraints { make in
            make.top.trailing.equalTo(viewer.view.safeAreaLayoutGuide).inset(DS.Spacing.md)
            make.size.equalTo(DS.touchTarget)
        }
        viewer.modalPresentationStyle = .fullScreen
        present(viewer, animated: true)
    }

    private enum ButtonStyle { case primary, outline, destructive, tinted }

    private func makeButton(title: String, style: ButtonStyle, symbol: String? = nil) -> UIButton {
        var config: UIButton.Configuration
        switch style {
        case .primary:
            config = .filled()
            config.baseBackgroundColor = DS.Color.primary
            config.baseForegroundColor = .white
        case .outline:
            config = .plain()
            config.baseForegroundColor = DS.Color.text
            config.background.strokeColor = UIColor(hexString: "CBD5E1")
            config.background.strokeWidth = 1
        case .destructive:
            config = .plain()
            config.baseForegroundColor = DS.Status.late.text
            config.background.strokeColor = UIColor(hexString: "FECACA")
            config.background.strokeWidth = 1
        case .tinted:
            config = .filled()
            config.baseBackgroundColor = UIColor(hexString: "F1F5F9")
            config.baseForegroundColor = DS.Color.text
        }
        config.background.cornerRadius = style == .tinted ? 10 : 14
        config.cornerStyle = .fixed
        config.title = title
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var updated = attributes
            updated.font = Utils.boldFont(size: style == .primary ? DS.TextSize.input : DS.TextSize.body)
            return updated
        }
        config.titleLineBreakMode = .byTruncatingTail
        if style == .primary {
            // #1243: "Giao đồ · thu 12.345.678" wraps on a small phone; the amount is never cut
            config.titleLineBreakMode = .byWordWrapping
            config.titleAlignment = .center
            config.contentInsets = NSDirectionalEdgeInsets(top: 4, leading: 10, bottom: 4, trailing: 10)
        }
        if let symbol {
            // Board CT-gon: the call glyph is a 16px outline
            config.image = DS.symbol(symbol, 16)
            config.imagePadding = 6
        }
        return UIButton(configuration: config)
    }

    private func keyValue(_ title: String, _ value: String, bold: Bool = false, divider: Bool = true) -> UIView {
        let left = UILabel()
        left.font = Utils.regularFont(size: DS.TextSize.body)
        left.textColor = DS.Color.textMuted
        left.text = title
        let right = UILabel()
        right.font = bold ? Utils.boldFont(size: DS.TextSize.name) : Utils.regularFont(size: DS.TextSize.body)
        right.textColor = DS.Color.text
        right.text = value
        right.numberOfLines = 2
        right.textAlignment = .right
        left.setContentCompressionResistancePriority(.required, for: .horizontal)
        left.setContentHuggingPriority(.required, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [left, right])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = DS.Spacing.md
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(divider ? 48 : 36) }
        guard divider else { return row }
        return withDivider(row)
    }

    private func totalRow(_ title: String, _ value: String) -> UIView {
        let left = UILabel()
        left.font = Utils.boldFont(size: DS.TextSize.name)
        left.textColor = DS.Color.text
        left.text = title
        left.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let right = UILabel()
        right.font = Utils.boldFont(size: DS.TextSize.amount)
        right.textColor = DS.Color.text
        right.text = value
        right.textAlignment = .right
        right.setContentCompressionResistancePriority(.required, for: .horizontal)
        right.setContentHuggingPriority(.required, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [left, right])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = DS.Spacing.md
        row.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(48) }
        let line = UIView()
        line.backgroundColor = UIColor(hexString: "E2E8F0")
        line.snp.makeConstraints { make in make.height.equalTo(1) }
        let stack = UIStackView(arrangedSubviews: [line, row])
        stack.axis = .vertical
        return stack
    }

    private func withDivider(_ content: UIView) -> UIView {
        let line = UIView()
        line.backgroundColor = DS.Color.divider
        line.snp.makeConstraints { make in make.height.equalTo(1) }
        let stack = UIStackView(arrangedSubviews: [content, line])
        stack.axis = .vertical
        return stack
    }

    /// Side gutters; `thickBottom` draws the 8pt band between the header and the body
    private func padded(_ content: UIView, top: CGFloat, bottom: CGFloat, divider: Bool = false, thickBottom: Bool = false) -> UIView {
        let container = UIView()
        let inner = divider ? withDivider(content) : content
        container.addSubview(inner)
        inner.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(top)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalToSuperview().offset(-(bottom + (thickBottom ? 8 : 0)))
        }
        if thickBottom {
            let band = UIView()
            band.backgroundColor = DS.Color.background
            container.addSubview(band)
            band.snp.makeConstraints { make in
                make.leading.trailing.bottom.equalToSuperview()
                make.height.equalTo(8)
            }
        }
        return container
    }
}

// MARK: - ⋯ action sheet (#519, board CT-thao-tac)

/// The title and a close button (#1395; the order number stays on the screen's top bar, #1297), the everyday rows with a small
/// description under each name and a small icon left of it (#1438), then the red group apart. A row closes the sheet and then runs
/// its action on the detail screen.
final class OrderActionSheet: V2FittingSheet {
    struct Row {
        let action: OrderSheetAction
        let title: String
        let subtitle: String?
    }

    var onSelect: ((OrderSheetAction) -> Void)?
    private let main: [Row]
    private let destructive: [Row]

    init(main: [Row], destructive: [Row]) {
        self.main = main
        self.destructive = destructive
        super.init()
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    static func title(of action: OrderSheetAction) -> String {
        switch action {
        case .print: return "order.sheet.print".localized()
        case .share: return "order.sheet.share".localized()
        case .notes: return "order.sheet.notes".localized()
        case .edit: return "Edit order".localized()
        case .history: return "order.sheet.history".localized()
        case .cancel: return "order.sheet.cancel".localized()
        case .delete: return "order.sheet.delete".localized()
        case .reorder: return "order.quick.reorder".localized()
        }
    }

    /// #1438: the SF Symbol left of a row's title. Android `orderActionIcon`
    static func symbol(of action: OrderSheetAction) -> String {
        switch action {
        case .print: return "printer"
        case .share: return "square.and.arrow.up"
        case .notes: return "note.text"
        case .edit: return "pencil"
        case .history: return "clock.arrow.circlepath"
        case .cancel: return "xmark.circle"
        case .delete: return "trash"
        case .reorder: return "square.on.square"
        }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        stack.spacing = 0

        let sheetTitle = V2.sheetTitle("order.sheetTitle.actions".localized())
        let close = UIButton(type: .system)
        close.setImage(DS.symbol("xmark", 16, weight: .bold), for: .normal)
        close.tintColor = UIColor(hexString: "475569")
        close.backgroundColor = UIColor(hexString: "F1F5F9")
        close.layer.cornerRadius = 18
        close.accessibilityLabel = "Close".localized()
        close.accessibilityIdentifier = "order.sheet.close"
        close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
        close.snp.makeConstraints { make in make.size.equalTo(36) }
        close.setContentCompressionResistancePriority(.required, for: .horizontal)
        let header = UIStackView(arrangedSubviews: [sheetTitle, close])
        header.alignment = .top
        header.spacing = DS.Spacing.md
        stack.addArrangedSubview(header)
        stack.setCustomSpacing(6, after: header)

        for row in main {
            stack.addArrangedSubview(rowView(row))
        }
        if !destructive.isEmpty {
            let gap = UIView()
            gap.snp.makeConstraints { make in make.height.equalTo(8) }
            stack.addArrangedSubview(gap)
            for row in destructive {
                stack.addArrangedSubview(rowView(row))
            }
        }
    }

    private func rowView(_ row: Row) -> UIView {
        let danger = row.action.isDestructive
        let control = UIControl()

        let muted = UIColor(hexString: "475569")
        let title = V2.label(row.title, size: 16, weight: .medium, color: danger ? V2.danger : DS.Color.text, lines: 2)
        let subtitle = V2.label(row.subtitle, size: DS.TextSize.secondary, color: muted, lines: 2)
        subtitle.isHidden = (row.subtitle ?? "").isEmpty
        let line = UIStackView(arrangedSubviews: [title, subtitle])
        line.axis = .vertical
        line.isUserInteractionEnabled = false
        control.addSubview(line)
        // #1438: decorative, centred on the title's first line; the control is the one accessibility element.
        // One neutral colour, except the red of the Cancel and Delete rows' text
        // `pencil` is one thin diagonal that draws a quarter smaller than the others at the same point size.
        // Zero insets and the 2 pt below: measured, the glyphs then sit within 0.5 pt of the title's cap-height middle.
        let glyph = row.action == .edit ? DS.Icon.md * 1.25 : DS.Icon.md
        let icon = UIImageView(image: DS.symbol(Self.symbol(of: row.action), glyph, weight: .light)?.withAlignmentRectInsets(.zero))
        icon.tintColor = danger ? V2.danger : muted
        icon.contentMode = .center
        control.addSubview(icon)
        icon.snp.makeConstraints { make in
            make.leading.equalToSuperview()
            make.size.equalTo(DS.Icon.md)
            make.centerY.equalTo(title.snp.firstBaseline).offset(-title.font.capHeight / 2 + 2)
        }
        line.snp.makeConstraints { make in
            make.top.bottom.equalToSuperview().inset(8)
            make.leading.equalTo(icon.snp.trailing).offset(12)
            make.trailing.equalToSuperview()
        }
        let divider = V2.divider()
        divider.backgroundColor = UIColor(hexString: "F1F5F9")
        divider.isUserInteractionEnabled = false
        control.addSubview(divider)
        divider.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        control.snp.makeConstraints { make in make.height.greaterThanOrEqualTo(56) }
        control.isAccessibilityElement = true
        control.accessibilityTraits = UIAccessibilityTraitButton
        control.accessibilityLabel = row.title
        control.accessibilityValue = row.subtitle
        control.addAction(UIAction { [weak self] _ in self?.select(row.action) }, for: .touchUpInside)
        return control
    }

    private func select(_ action: OrderSheetAction) {
        let onSelect = self.onSelect
        dismiss(animated: true) { onSelect?(action) }
    }

    @objc private func closeTapped() {
        dismiss(animated: true)
    }
}
