//
//  OrdersFilterSheet.swift
//  POS ADBD
//
//  "Lọc & sắp xếp" of the rent list (board Loc, #401): sort, date range and "Xem N đơn".
//  #888: one "Xếp theo" date (Ngày lấy / Ngày trả / Ngày tạo) for both the order and the range.
//  The status is chosen with the chips on the list itself.
//  #1751 (owner, mockup "ordersfilter"): every choice is a single-tap tag (no segmented track); a "Tình trạng" group
//  (Tất cả / Đã soạn đồ / Đã nhận đồ, chưa hoàn tiền) on Tất cả đơn; "Chọn ngày" opens the cart's range calendar.
//

import UIKit
import SnapKit

final class OrdersFilterSheet: UIViewController {
    var onApply: ((RentOrdersFilter) -> Void)?
    /// Size of the list for a filter (nil while unknown)
    var countProvider: ((RentOrdersFilter, @escaping (Int?) -> Void) -> Void)?

    private static let chipBorder = UIColor(hexString: "E2E8F0")

    private var filter: RentOrdersFilter
    /// #1025: the orders of one product only sort (the screen has its own period), so no range part
    private let showsRange: Bool
    /// #1751: the Tình trạng group, Tất cả đơn only (a product's orders have no status)
    private let showsState: Bool
    private let dates = RentOrdersFilter.SortDate.allCases
    private let directions = RentOrdersFilter.Direction.allCases
    private let states = RentOrdersFilter.State.allCases
    private let presets: [RentOrdersFilter.DateRange] = [.any, .today, .next7Days, .thisMonth]
    private var dateButtons: [UIButton] = []
    private var directionButtons: [UIButton] = []
    private var stateButtons: [UIButton] = []
    private let rangeLabel = UILabel()
    private var presetButtons: [UIButton] = []
    private let customButton = UIButton(type: .system)
    private let applyButton = V2.primaryButton("")
    private let contentStack = UIStackView()
    private var tagWidth: CGFloat { UIScreen.main.bounds.width - 2 * DS.Spacing.lg }

    init(filter: RentOrdersFilter, showsRange: Bool = true, showsState: Bool = false) {
        self.filter = filter
        self.showsRange = showsRange
        self.showsState = showsState
        super.init(nibName: nil, bundle: nil)
        if let sheet = sheetPresentationController {
            sheet.detents = [.large()]
            if #available(iOS 16.0, *) {
                // As tall as the content (board Loc), never taller than the screen allows
                sheet.detents = [.custom { [weak self] context in
                    guard let self else { return nil }
                    return min(context.maximumDetentValue, self.fittingHeight())
                }]
            }
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = 24
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface

        let title = V2.label("orders.v2.filter.title".localized(), size: 20, weight: .bold)
        let reset = UIButton(type: .system)
        reset.setTitle("Reset Filter".localized(), for: .normal)
        reset.setTitleColor(DS.Color.primary, for: .normal)
        reset.titleLabel?.font = Utils.boldFont(size: DS.TextSize.body)
        reset.addTarget(self, action: #selector(resetTapped), for: .touchUpInside)
        reset.snp.makeConstraints { make in make.height.equalTo(40) }
        let titleRow = UIStackView(arrangedSubviews: [title, UIView(), reset])
        titleRow.alignment = .center

        // #1751: Xếp theo and Thứ tự are tags like Khoảng ngày (bold selected title fits: `wrap` leaves room)
        dateButtons = dates.enumerated().map { index, date in
            tag(OrdersHomeLogic.sortDateTitle(date), index: index, action: #selector(dateTapped(_:)))
        }
        directionButtons = directions.enumerated().map { index, direction in
            tag(OrdersHomeLogic.directionTitle(filter.sortDate, direction), index: index, action: #selector(directionTapped(_:)))
        }
        presetButtons = presets.enumerated().map { index, preset in
            tag(Self.presetTitle(preset), index: index, action: #selector(presetTapped(_:)))
        }
        stateButtons = states.enumerated().map { index, state in
            let button = tag(Self.stateTitle(state), index: index, action: #selector(stateTapped(_:)))
            button.accessibilityIdentifier = "orders.filter.state.\(state)"
            return button
        }
        customButton.setImage(DS.symbol("calendar", 16), for: .normal)
        customButton.titleLabel?.font = Utils.regularFont(size: DS.TextSize.body)
        customButton.imageEdgeInsets = UIEdgeInsets(top: 0, left: -3, bottom: 0, right: 3)
        customButton.titleEdgeInsets = UIEdgeInsets(top: 0, left: 3, bottom: 0, right: -3)
        customButton.accessibilityIdentifier = "orders.filter.customRange"
        customButton.addTarget(self, action: #selector(customTapped), for: .touchUpInside)
        stylePill(customButton)

        applyButton.addTarget(self, action: #selector(applyTapped), for: .touchUpInside)

        rangeLabel.font = Utils.boldFont(size: DS.TextSize.secondary)
        rangeLabel.textColor = DS.Color.textMuted
        let sortSection = section(sectionLabel("orders.v2.filter.sortBy".localized()), wrap(dateButtons, width: tagWidth))
        let orderSection = section(sectionLabel("orders.v2.filter.order".localized()), wrap(directionButtons, width: tagWidth))
        // #1751: the title "Khoảng ngày lấy / trả / tạo" says which date counts; the hint line below it is gone
        let rangeSection = section(rangeLabel, wrap(presetButtons + [customButton], width: tagWidth))
        rangeSection.isHidden = !showsRange
        let stateSection = section(sectionLabel("orders.v2.filter.state".localized()), wrap(stateButtons, width: tagWidth))
        stateSection.isHidden = !showsState

        let stack = contentStack
        [titleRow, sortSection, orderSection, rangeSection, stateSection, applyButton].forEach { stack.addArrangedSubview($0) }
        stack.axis = .vertical
        stack.spacing = DS.Spacing.lg
        view.addSubview(stack)
        stack.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(DS.Spacing.xl)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
        }
        refresh()
    }

    /// Top inset + content + the board's 28pt bottom padding
    private func fittingHeight() -> CGFloat {
        loadViewIfNeeded()
        let width = (view.bounds.width > 0 ? view.bounds.width : UIScreen.main.bounds.width) - 2 * DS.Spacing.lg
        let size = contentStack.systemLayoutSizeFitting(CGSize(width: width, height: 0),
                                                       withHorizontalFittingPriority: .required,
                                                       verticalFittingPriority: .fittingSizeLevel)
        return DS.Spacing.xl + size.height + 28
    }

    // MARK: - Texts

    private static func presetTitle(_ range: RentOrdersFilter.DateRange) -> String {
        switch range {
        case .any: return "orders.v2.range.any".localized()
        case .today: return "orders.v2.range.today".localized()
        case .next7Days: return "orders.v2.range.next7".localized()
        case .thisMonth: return "orders.v2.range.month".localized()
        case .custom(let from, let to):
            return "\(OrdersHomeLogic.dayMonth(from, timeZone: Date.shopTimeZone)) – \(OrdersHomeLogic.dayMonth(to, timeZone: Date.shopTimeZone))"
        }
    }

    /// #1751 "Tất cả", "Đã soạn đồ", "Đã nhận đồ, chưa hoàn tiền"
    static func stateTitle(_ state: RentOrdersFilter.State) -> String {
        switch state {
        case .all: return "orders.v2.status.all".localized()
        case .ready: return "orders.v2.state.ready".localized()
        case .received: return "orders.v2.state.received".localized()
        }
    }

    // MARK: - Building blocks

    private func sectionLabel(_ text: String) -> UILabel {
        let label = V2.label(nil, size: DS.TextSize.secondary, weight: .bold, color: DS.Color.textMuted)
        setSectionText(label, text)
        return label
    }

    private func setSectionText(_ label: UILabel, _ text: String) {
        label.attributedText = NSAttributedString(string: text.uppercased(), attributes: [NSAttributedString.Key.kern: 0.5])
    }

    private func section(_ label: UIView, _ body: UIView) -> UIStackView {
        let stack = UIStackView(arrangedSubviews: [label, body])
        stack.axis = .vertical
        stack.spacing = DS.Spacing.sm
        return stack
    }

    /// One tag of the sheet (board Loc): a 40pt pill, dark when chosen
    private func tag(_ title: String, index: Int, action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.tag = index
        button.setTitle(title, for: .normal)
        button.titleLabel?.font = Utils.regularFont(size: DS.TextSize.body)
        button.addTarget(self, action: action, for: .touchUpInside)
        stylePill(button)
        return button
    }

    private func stylePill(_ button: UIButton) {
        button.layer.cornerRadius = 20
        button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 14, bottom: 0, right: 14)
        button.snp.makeConstraints { make in make.height.equalTo(40) }
    }

    /// Pills in lines that fit `width` (board Loc: chips wrap)
    private func wrap(_ buttons: [UIButton], width: CGFloat) -> UIStackView {
        let column = UIStackView()
        column.axis = .vertical
        column.alignment = .leading
        column.spacing = DS.Spacing.sm
        var line = UIStackView()
        var used: CGFloat = 0
        for button in buttons {
            let size = button.intrinsicContentSize.width + 8 // room for the bold selected title
            if used > 0 && used + DS.Spacing.sm + size > width {
                column.addArrangedSubview(line)
                line = UIStackView()
                used = 0
            }
            line.spacing = DS.Spacing.sm
            line.addArrangedSubview(button)
            used += (used > 0 ? DS.Spacing.sm : 0) + size
        }
        column.addArrangedSubview(line)
        return column
    }

    // MARK: - State

    private func refresh() {
        for (index, button) in dateButtons.enumerated() {
            stylePillState(button, selected: dates[index] == filter.sortDate)
        }
        for (index, button) in directionButtons.enumerated() {
            button.setTitle(OrdersHomeLogic.directionTitle(filter.sortDate, directions[index]), for: .normal)
            stylePillState(button, selected: directions[index] == filter.direction)
        }
        for (index, button) in stateButtons.enumerated() {
            stylePillState(button, selected: states[index] == filter.state)
        }
        let dateName = OrdersHomeLogic.sortDateTitle(filter.sortDate).lowercased()
        setSectionText(rangeLabel, String(format: "orders.v2.filter.rangeOf".localized(), dateName))
        var customSelected = false
        if case .custom = filter.dateRange { customSelected = true }
        for (index, button) in presetButtons.enumerated() {
            stylePillState(button, selected: presets[index] == filter.dateRange)
        }
        customButton.setTitle(customSelected ? Self.presetTitle(filter.dateRange) : "Select date".localized(), for: .normal)
        stylePillState(customButton, selected: customSelected)
        updateCount()
    }

    private func stylePillState(_ button: UIButton, selected: Bool) {
        button.backgroundColor = selected ? DS.Color.text : DS.Color.surface
        button.layer.borderWidth = selected ? 0 : 1
        button.layer.borderColor = Self.chipBorder.cgColor
        button.setTitleColor(selected ? .white : DS.Color.text, for: .normal)
        button.tintColor = selected ? .white : DS.Color.text
        button.titleLabel?.font = selected ? Utils.boldFont(size: DS.TextSize.body) : Utils.regularFont(size: DS.TextSize.body)
        button.accessibilityTraits = selected ? (UIAccessibilityTraitButton | UIAccessibilityTraitSelected) : UIAccessibilityTraitButton
    }

    private func updateCount() {
        applyButton.setTitle("orders.v2.filter.show".localized(), for: .normal)
        let requested = filter
        countProvider?(requested) { [weak self] count in
            DispatchQueue.main.async {
                guard let self, self.filter == requested, let count else { return }
                self.applyButton.setTitle(PluralText.format("orders.v2.filter.showCount", count: count, count), for: .normal)
            }
        }
    }

    // MARK: - Actions

    @objc private func dateTapped(_ sender: UIButton) {
        filter.sortDate = dates[sender.tag]
        refresh()
    }

    @objc private func directionTapped(_ sender: UIButton) {
        filter.direction = directions[sender.tag]
        refresh()
    }

    @objc private func presetTapped(_ sender: UIButton) {
        filter.dateRange = presets[sender.tag]
        refresh()
    }

    @objc private func stateTapped(_ sender: UIButton) {
        filter.state = states[sender.tag]
        refresh()
    }

    /// #1751: the cart's range calendar (tap the first day, then the last; past days allowed, no time). FSCalendar
    /// draws the phone's days: the range's shop days are selected there, and a picked day comes back as a shop day.
    @objc private func customTapped() {
        let picker = DatePickerViewController.instance()
        picker.delegate = self
        var start: Date?
        var end: Date?
        if case .custom(let from, let to) = filter.dateRange {
            start = from.devicePickFromShopDay()
            end = to.devicePickFromShopDay()
        }
        let now = Date()
        picker.configureForDateRange(startDate: start, endDate: end,
                                     minimumDate: Calendar.current.date(byAdding: .year, value: -10, to: now),
                                     maximumDate: Calendar.current.date(byAdding: .year, value: 2, to: now))
        present(picker, animated: true)
    }

    @objc private func resetTapped() {
        var cleared = RentOrdersFilter()
        cleared.status = filter.status
        filter = cleared
        refresh()
    }

    @objc private func applyTapped() {
        onApply?(filter)
        dismiss(animated: true)
    }
}

extension OrdersFilterSheet: DatePickerViewControllerDelegate {
    /// One day tapped then confirmed: that day only
    func didSelectDate(_ date: Date, sender: DatePickerViewController) {
        let day = date.shopDayFromDevicePick()
        filter.dateRange = .custom(from: day, to: day)
        refresh()
    }

    func didSelectDateRange(start: Date, end: Date, sender: DatePickerViewController) {
        let days = [start.shopDayFromDevicePick(), end.shopDayFromDevicePick()].sorted()
        filter.dateRange = .custom(from: days[0], to: days[1])
        refresh()
    }
}
