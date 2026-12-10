//
//  CalendarV2ViewController.swift
//  POS ADBD
//
//  Redesigned calendar tab (#374, board Lich), shown when `newCalendar` is on: month grid with hand-over dots,
//  return rings and late-return squares, and the hand-overs and returns of the selected day.
//

import UIKit
import SnapKit
import Alamofire

final class CalendarV2ViewController: BaseViewControler {
    private enum DayState: Equatable {
        case loading, loaded, failed(String)
    }

    private var year: Int
    private var month: Int
    private var selectedKey: String
    private var counts: CalendarMonthCounts?
    private var rows: [CalendarDayRow] = []
    private var dayState: DayState = .loading
    private var monthGeneration = 0
    private var dayGeneration = 0
    private var monthRequest: DataRequest?
    private var dayRequests: [DataRequest] = []
    /// #674: reload on appear only when an order changed or the data is 5 minutes old
    private var freshness = RefreshTracker()

    private let listView = UITableView(frame: .zero, style: .plain)
    private let headerContainer = UIView()
    private let monthLabel = V2.label(size: DS.TextSize.name, weight: .bold)
    private let gridStack = UIStackView()
    /// #1740 (owner, 07/12): the calendar opens as the selected day's week; "Xem cả tháng ⌄" opens the month
    private var isCollapsed = true
    private let expandButton = UIButton(type: .system)
    private var legendRow: UIView?
    private var previousButton: UIButton?
    private var nextButton: UIButton?
    /// #1740: the day list filter (Tất cả · Giao · Trả · Chưa soạn đồ) and the open "N món" boxes
    private var filter: CalendarDayFilter = .all
    private let itemsExpansion = RowItemsExpansion()
    private let rowHeights = RowHeightCache() // #1740

    /// #1740: the rows the filter keeps
    private var visibleRows: [CalendarDayRow] { CalendarV2Logic.filter(rows, by: filter) }

    private var todayKey: String { DayFormatter.key(Date()) }

    private var hidesMoney: Bool {
        OrdersHomeLogic.hidesMoney(role: User.current()?.role, hideForStaff: Utils.shouldHideFinancialDataForStaff())
    }

    override init(nibName nibNameOrNil: String?, bundle nibBundleOrNil: Bundle?) {
        let today = DayFormatter.key(Date())
        let parts = CalendarV2Logic.parts(of: today)!
        year = parts.year
        month = parts.month
        selectedKey = today
        super.init(nibName: nibNameOrNil, bundle: nibBundleOrNil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        setupUI()
        NotificationCenter.default.addObserver(self, selector: #selector(ordersChanged), name: OrdersChangeSignal.name, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(outletChanged), name: .currentOutletDidChange, object: nil)
        // #1145: the owner changed the shop currency: money is redrawn
        NotificationCenter.default.addObserver(self, selector: #selector(currencyChanged), name: .shopCurrencyDidChange, object: nil)
        loadMonth()
        loadDay()
    }

    /// #828: hand-overs and returns of the branch chosen on Home
    @objc private func outletChanged() {
        loadMonth()
        loadDay()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setNavigationBarHidden(true, animated: false)
        refreshIfNeeded()
    }

    /// #674: quiet (the day's rows stay, no spinner) and only when dirty or stale
    private func refreshIfNeeded() {
        guard dayState != .loading, freshness.shouldReload(now: Date(), ttl: RefreshPolicy.listTTL) else { return }
        loadMonth()
        loadDay(quiet: true)
    }

    @objc private func ordersChanged() {
        freshness.markDirty()
        if isViewLoaded, view.window != nil { refreshIfNeeded() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        sizeHeaderToFit()
    }

    override func setupUI() {
        view.backgroundColor = DS.Color.surface

        let title = V2.label("calendar.v2.title".localized(), size: DS.TextSize.title, weight: .bold)
        let previous = arrowButton("chevron.left", label: "calendar.v2.prevMonth".localized(), action: #selector(previousMonth))
        let next = arrowButton("chevron.right", label: "calendar.v2.nextMonth".localized(), action: #selector(nextMonth))
        previousButton = previous
        nextButton = next
        monthLabel.textAlignment = .center
        monthLabel.adjustsFontSizeToFitWidth = true
        monthLabel.minimumScaleFactor = 0.8
        monthLabel.snp.makeConstraints { make in make.width.greaterThanOrEqualTo(108) }
        let titleRow = UIStackView(arrangedSubviews: [title, UIView(), previous, monthLabel, next])
        titleRow.alignment = .center
        titleRow.spacing = 4

        let weekdays = UIStackView(arrangedSubviews: "calendar.v2.weekdays".localized().split(separator: ",").map {
            let label = V2.label(String($0), size: DS.TextSize.pill, color: DS.Color.textMuted) // board Lich: weekday header 12
            label.textAlignment = .center
            return label
        })
        weekdays.distribution = .fillEqually

        gridStack.axis = .vertical
        gridStack.spacing = 2

        let legend = UIStackView(arrangedSubviews: [
            legendItem(MarkView(kind: .handOver), "calendar.v2.legend.handOver".localized()),
            legendItem(MarkView(kind: .returning), "calendar.v2.legend.return".localized()),
            legendItem(MarkView(kind: .late), "calendar.v2.legend.late".localized()),
        ])
        legend.spacing = DS.Spacing.lg
        let legendRow = UIStackView(arrangedSubviews: [UIView(), legend, UIView()])
        legendRow.distribution = .equalCentering
        self.legendRow = legendRow

        expandButton.addTarget(self, action: #selector(expandTapped), for: .touchUpInside)
        expandButton.accessibilityIdentifier = "calendar.expand"
        expandButton.snp.makeConstraints { make in make.height.equalTo(36) }

        let calendarStack = UIStackView(arrangedSubviews: [weekdays, gridStack, legendRow, expandButton])
        calendarStack.axis = .vertical
        calendarStack.spacing = 4
        calendarStack.setCustomSpacing(6, after: gridStack)

        let band = UIView()
        band.backgroundColor = DS.Color.background

        headerContainer.addSubview(titleRow)
        headerContainer.addSubview(calendarStack)
        headerContainer.addSubview(band)
        titleRow.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(DS.Spacing.lg)
            make.leading.equalToSuperview().offset(DS.Spacing.lg)
            make.trailing.equalToSuperview().offset(-DS.Spacing.sm)
        }
        calendarStack.snp.makeConstraints { make in
            make.top.equalTo(titleRow.snp.bottom).offset(4)
            make.leading.trailing.equalToSuperview().inset(10)
        }
        band.snp.makeConstraints { make in
            make.top.equalTo(calendarStack.snp.bottom).offset(DS.Spacing.sm)
            make.leading.trailing.bottom.equalToSuperview()
            make.height.equalTo(8)
        }

        listView.backgroundColor = DS.Color.surface
        listView.separatorStyle = .none
        listView.rowHeight = UITableViewAutomaticDimension
        listView.estimatedRowHeight = 68
        listView.sectionHeaderTopPadding = 0
        listView.sectionHeaderHeight = UITableViewAutomaticDimension
        listView.estimatedSectionHeaderHeight = 40
        listView.dataSource = self
        listView.delegate = self
        listView.register(CalendarDayRowCell.self, forCellReuseIdentifier: CalendarDayRowCell.reuseId)
        listView.register(CalendarDayStateCell.self, forCellReuseIdentifier: CalendarDayStateCell.reuseId)
        listView.tableHeaderView = headerContainer
        view.addSubview(listView)
        listView.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide)
            make.leading.trailing.equalTo(view.readableColumn()) // #973 centered column on iPad
            make.bottom.equalToSuperview()
        }
        configPullToRefresh(tableview: listView)
        renderMonth()
    }

    override func startRefresh(_ sender: Any) {
        loadMonth()
        loadDay(quiet: true)
    }

    private func sizeHeaderToFit() {
        let width = listView.bounds.width
        guard width > 0 else { return }
        let height = headerContainer.systemLayoutSizeFitting(CGSize(width: width, height: UILayoutFittingCompressedSize.height),
                                                             withHorizontalFittingPriority: .required,
                                                             verticalFittingPriority: .fittingSizeLevel).height
        if headerContainer.frame.height != height || headerContainer.frame.width != width {
            headerContainer.frame = CGRect(x: 0, y: 0, width: width, height: height)
            listView.tableHeaderView = headerContainer
        }
    }

    private func arrowButton(_ symbol: String, label: String, action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setImage(DS.symbol(symbol, DS.Icon.md, weight: .semibold), for: .normal)
        button.tintColor = DS.Color.text
        button.accessibilityLabel = label
        button.addTarget(self, action: action, for: .touchUpInside)
        button.snp.makeConstraints { make in make.width.height.equalTo(DS.touchTarget) }
        return button
    }

    private func legendItem(_ mark: UIView, _ text: String) -> UIView {
        let stack = UIStackView(arrangedSubviews: [mark, V2.label(text, size: DS.TextSize.pill, color: DS.Color.textMuted)]) // board Lich: legend 12
        stack.spacing = 5
        stack.alignment = .center
        return stack
    }

    // MARK: - Data

    private func loadMonth() {
        monthRequest?.cancel()
        monthGeneration += 1
        let generation = monthGeneration
        monthRequest = TabsV2APIService.shared.calendarMonth(year: year, month: month) { [weak self] counts, error in
            DispatchQueue.main.async {
                guard let self, generation == self.monthGeneration else { return }
                self.endRefresh()
                if let counts {
                    self.counts = counts
                } else if let error, (error as NSError).code != NSURLErrorCancelled {
                    // Marks stay empty; the day list shows its own error
                    NSLog("[CalendarV2] month failed: \(error.localizedDescription)")
                }
                self.renderMonth()
                self.listView.reloadData()
            }
        }
    }

    /// `quiet` (#674, same day only): the rows on screen stay until the answer replaces them; a failure keeps them
    private func loadDay(quiet: Bool = false) {
        dayRequests.forEach { $0.cancel() }
        dayGeneration += 1
        let generation = dayGeneration
        let dayKey = selectedKey
        let version = freshness.begin()
        let keepRows = quiet && dayState == .loaded
        if !keepRows {
            dayState = .loading
            rows = []
            listView.reloadData()
        }

        var pickups: [CalendarDayOrder]?
        var returns: [CalendarDayOrder]?
        var failure: NSError?
        let group = DispatchGroup()
        group.enter()
        let pickupRequest = TabsV2APIService.shared.calendarDay(dayKey, returns: false) { orders, error in
            pickups = orders
            if failure == nil { failure = error }
            group.leave()
        }
        group.enter()
        let returnRequest = TabsV2APIService.shared.calendarDay(dayKey, returns: true) { orders, error in
            returns = orders
            if failure == nil { failure = error }
            group.leave()
        }
        dayRequests = [pickupRequest, returnRequest]
        // #938: today also lists the rentals still out past their return day (the "N trễ" of the header), as the web;
        // a failure here leaves today's list as before
        var late: [CalendarDayOrder] = []
        if dayKey == todayKey {
            group.enter()
            dayRequests.append(TabsV2APIService.shared.calendarLateReturns { orders, _ in
                late = orders ?? []
                group.leave()
            })
        }
        group.notify(queue: .main) { [weak self] in
            guard let self, generation == self.dayGeneration else { return }
            self.endRefresh()
            if let pickups, let returns {
                self.rows = CalendarV2Logic.rows(dayKey: dayKey, todayKey: self.todayKey, pickups: pickups, returns: returns,
                                                 late: late)
                self.dayState = .loaded
                self.freshness.loaded(version: version, at: Date())
            } else if !keepRows {
                self.dayState = .failed(failure?.localizedDescription ?? "")
            }
            self.listView.reloadData()
        }
    }

    // MARK: - Render

    @objc private func currencyChanged() {
        guard isViewLoaded else { return }
        listView.reloadData()
    }

    private func renderMonth() {
        let weekdayNames = "calendar.v2.weekdays".localized().split(separator: ",").map(String.init)
        monthLabel.text = isCollapsed
            ? CalendarV2Logic.weekTitle(selectedKey: selectedKey, weekdays: weekdayNames)
            : String(format: "calendar.v2.month".localized(), month, year)
        previousButton?.accessibilityLabel = (isCollapsed ? "calendar.v2.prevWeek" : "calendar.v2.prevMonth").localized()
        nextButton?.accessibilityLabel = (isCollapsed ? "calendar.v2.nextWeek" : "calendar.v2.nextMonth").localized()
        legendRow?.isHidden = isCollapsed
        renderExpandButton()
        gridStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let today = todayKey
        let cells = isCollapsed
            ? CalendarV2Logic.weekGrid(selectedKey: selectedKey, todayKey: today)
            : CalendarV2Logic.monthGrid(year: year, month: month, todayKey: today)
        stride(from: 0, to: cells.count, by: 7).forEach { start in
            let week = UIStackView(arrangedSubviews: cells[start..<min(start + 7, cells.count)].map { cell in
                let button = CalendarDayButton()
                button.configure(cell: cell, marks: CalendarV2Logic.marks(for: cell.key, counts: counts, todayKey: today),
                                 selected: cell.key == selectedKey)
                button.addTarget(self, action: #selector(dayTapped(_:)), for: .touchUpInside)
                return button
            })
            week.distribution = .fillEqually
            gridStack.addArrangedSubview(week)
        }
        view.setNeedsLayout()
    }

    /// #1740: "Xem cả tháng ⌄" under the week, "Thu gọn ⌃" under the month
    private func renderExpandButton() {
        let color = UIColor(hexString: "475569")
        let font = Utils.mediumFont(size: 13)
        let title = (isCollapsed ? "calendar.v2.showMonth" : "calendar.v2.collapse").localized()
        expandButton.setAttributedTitle(NSAttributedString(string: title + " ", attributes: [
            NSAttributedString.Key.font: font, NSAttributedString.Key.foregroundColor: color,
        ]), for: .normal)
        expandButton.setImage(UIImage(systemName: isCollapsed ? "chevron.down" : "chevron.up",
                                      withConfiguration: UIImage.SymbolConfiguration(pointSize: 10, weight: .bold))?
            .withTintColor(color, renderingMode: .alwaysOriginal), for: .normal)
        expandButton.semanticContentAttribute = .forceRightToLeft
        expandButton.accessibilityLabel = title
    }

    // MARK: - Actions

    @objc private func expandTapped() {
        isCollapsed.toggle()
        renderMonth()
        UIView.animate(withDuration: 0.2) {
            self.view.layoutIfNeeded()
            self.sizeHeaderToFit()
        }
    }

    @objc private func dayTapped(_ sender: CalendarDayButton) {
        guard let key = sender.key, sender.isInMonth, key != selectedKey else { return }
        select(key)
    }

    /// #1740: a day of the week row may sit in the next / previous month: the month counts follow it
    private func select(_ key: String) {
        selectedKey = key
        filter = .all
        if let p = CalendarV2Logic.parts(of: key), p.year != year || p.month != month {
            year = p.year
            month = p.month
            counts = nil
            loadMonth()
        }
        renderMonth()
        loadDay()
    }

    @objc private func previousMonth() {
        if isCollapsed { select(CalendarV2Logic.shift(selectedKey, days: -7)) } else { moveMonth(by: -1) }
    }

    @objc private func nextMonth() {
        if isCollapsed { select(CalendarV2Logic.shift(selectedKey, days: 7)) } else { moveMonth(by: 1) }
    }

    /// #1740: Giao đồ / Nhận trả on a day row: the detail opens its sheet at once and comes back here
    private func runQuickAction(_ action: RowQuickAction, orderId: Int) {
        OrderDetailRouter.open(orderId: orderId, from: self, startAction: action)
    }

    /// #1740: "Chưa soạn đồ" ↔ "Sẵn sàng giao" on a day row: shown at once, undone with the error when the save fails
    private func setReady(orderId: Int, ready: Bool) {
        func apply(_ value: Bool?) {
            rows = rows.map { row in
                guard row.order.id == orderId else { return row }
                var changed = row
                changed.order.isReadyToDeliver = value
                return changed
            }
            listView.reloadData()
        }
        let before = rows.first { $0.order.id == orderId }?.order.isReadyToDeliver
        apply(ready)
        OrderService.shared.updateOrder(orderId: orderId, request: UpdateOrderRequest.updateReadyToDeliver(ready)) { [weak self] _, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    apply(before)
                    UIAlertController.errorAlert(parent: self, error: error)
                    return
                }
                OrdersChangeSignal.post()
            }
        }
    }

    @objc private func filterTapped(_ sender: UIButton) {
        let all = CalendarDayFilter.allCases
        guard all.indices.contains(sender.tag), filter != all[sender.tag] else { return }
        filter = all[sender.tag]
        listView.reloadData()
    }

    private func moveMonth(by delta: Int) {
        let moved = CalendarV2Logic.addMonths(year: year, month: month, delta: delta)
        year = moved.year
        month = moved.month
        filter = .all
        selectedKey = CalendarV2Logic.defaultSelection(year: year, month: month, todayKey: todayKey)
        counts = nil
        renderMonth()
        loadMonth()
        loadDay()
    }

    private func dayHeaderTexts() -> (title: String, summary: NSAttributedString) {
        let isToday = selectedKey == todayKey
        let label = OverviewLogic.date(of: selectedKey).map { DayFormatter.short($0) } ?? selectedKey
        let title = isToday ? "\("calendar.v2.today".localized().uppercased()) · \(label)" : label.uppercased()
        let day = counts?.byDate[selectedKey]
        let parts = CalendarV2Logic.headerSummary(isToday: isToday, lateReturns: counts?.lateReturns ?? 0,
                                                  pickups: day?.pickups ?? 0, returns: day?.returns ?? 0)
        let summary = NSMutableAttributedString()
        if let late = parts.late {
            summary.append(NSAttributedString(string: late + " · ", attributes: [
                NSAttributedString.Key.font: Utils.boldFont(size: DS.TextSize.secondary),
                NSAttributedString.Key.foregroundColor: V2.danger,
            ]))
        }
        summary.append(NSAttributedString(string: parts.rest, attributes: [
            NSAttributedString.Key.font: Utils.regularFont(size: DS.TextSize.secondary),
            NSAttributedString.Key.foregroundColor: DS.Color.textMuted,
        ]))
        return (title, summary)
    }
}

// MARK: - Table

extension CalendarV2ViewController: UITableViewDataSource, UITableViewDelegate {
    func tableView(_ tableView: UITableView, willDisplay cell: UITableViewCell, forRowAt indexPath: IndexPath) {
        rowHeights.store(cell, at: indexPath)
    }

    func tableView(_ tableView: UITableView, estimatedHeightForRowAt indexPath: IndexPath) -> CGFloat {
        rowHeights.height(at: indexPath, fallback: tableView.estimatedRowHeight)
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        dayState == .loaded && !visibleRows.isEmpty ? visibleRows.count : 1
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let rows = visibleRows
        guard dayState == .loaded, !rows.isEmpty else {
            let cell = tableView.dequeueReusableCell(withIdentifier: CalendarDayStateCell.reuseId, for: indexPath) as! CalendarDayStateCell
            switch dayState {
            case .loading: cell.show(loading: true, text: nil)
            case .failed(let message):
                cell.show(loading: false, text: (message.isEmpty ? "Something went wrong".localized() : message) + "\n" + "Retry".localized())
            case .loaded:
                // #1740: the day has orders, only not of the chosen kind
                cell.show(loading: false, text: (self.rows.isEmpty ? "calendar.v2.empty" : "calendar.v2.filter.empty").localized())
            }
            return cell
        }
        let cell = tableView.dequeueReusableCell(withIdentifier: CalendarDayRowCell.reuseId, for: indexPath) as! CalendarDayRowCell
        let row = rows[indexPath.row]
        // #1740: the row's Giao đồ / Nhận trả (new detail only) and the tappable ready chip (orders.update)
        cell.onQuickAction = OrderDetailRouter.usesNewDetail
            ? { [weak self] action in self?.runQuickAction(action, orderId: row.order.id) } : nil
        cell.onToggleReady = PermissionManager.shared.hasPermission("orders.update") && CalendarV2Logic.rowState(row) == .action(.handOver)
            ? { [weak self] ready in self?.setReady(orderId: row.order.id, ready: ready) } : nil
        cell.configure(row, hidesMoney: hidesMoney, expansion: itemsExpansion)
        return cell
    }

    func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? {
        let texts = dayHeaderTexts()
        let view = UIView()
        view.backgroundColor = V2.sectionFill
        let title = V2.label(texts.title, size: DS.TextSize.secondary, weight: .bold, color: UIColor(hexString: "334155"))
        let summary = UILabel()
        summary.attributedText = texts.summary
        summary.textAlignment = .right
        view.addSubview(title)
        view.addSubview(summary)
        title.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(DS.Spacing.lg)
            make.top.equalToSuperview().offset(10)
            make.bottom.equalToSuperview().offset(-6)
        }
        summary.snp.makeConstraints { make in
            make.firstBaseline.equalTo(title)
            make.leading.greaterThanOrEqualTo(title.snp.trailing).offset(DS.Spacing.sm)
            make.trailing.equalToSuperview().offset(-DS.Spacing.lg)
        }
        // #1740: Tất cả · Giao · Trả · Chưa soạn đồ with their counts, when the day has orders
        if dayState == .loaded, !rows.isEmpty {
            let chips = filterChips()
            view.addSubview(chips)
            title.snp.remakeConstraints { make in
                make.leading.equalToSuperview().offset(DS.Spacing.lg)
                make.top.equalToSuperview().offset(10)
            }
            chips.snp.makeConstraints { make in
                make.top.equalTo(title.snp.bottom).offset(10)
                make.leading.trailing.equalToSuperview()
                make.bottom.equalToSuperview().offset(-10)
            }
        }
        let line = V2.divider()
        view.addSubview(line)
        line.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        return view
    }

    /// #1740: one chip per filter, "Tất cả 5" (selected: dark fill); scrolls sideways when the words are long
    private func filterChips() -> UIView {
        let counts = CalendarV2Logic.filterCounts(rows)
        let stack = UIStackView()
        stack.spacing = DS.Spacing.sm
        for (index, kind) in CalendarDayFilter.allCases.enumerated() {
            let key: String
            switch kind {
            case .all: key = "calendar.v2.filter.all"
            case .handOver: key = "calendar.v2.legend.handOver"
            case .takeBack: key = "calendar.v2.legend.return"
            case .notPrepared: key = "orders.v2.notPrepared"
            }
            let selected = kind == filter
            let textColor = selected ? UIColor.white : DS.Color.text
            let title = NSMutableAttributedString(string: key.localized() + " ", attributes: [
                NSAttributedString.Key.font: Utils.mediumFont(size: DS.TextSize.secondary),
                NSAttributedString.Key.foregroundColor: textColor,
            ])
            title.append(NSAttributedString(string: "\(counts[kind] ?? 0)", attributes: [
                NSAttributedString.Key.font: Utils.regularFont(size: DS.TextSize.secondary),
                NSAttributedString.Key.foregroundColor: selected ? UIColor.white.withAlphaComponent(0.8) : DS.Color.textMuted,
            ]))
            let button = UIButton(type: .custom)
            button.setAttributedTitle(title, for: .normal)
            button.contentEdgeInsets = UIEdgeInsets(top: 6, left: 12, bottom: 6, right: 12)
            button.backgroundColor = selected ? DS.Color.text : DS.Color.surface
            button.layer.cornerRadius = 16
            button.layer.borderWidth = selected ? 0 : 1
            button.layer.borderColor = UIColor(hexString: "E2E8F0").cgColor
            button.tag = index
            button.accessibilityTraits = selected ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton
            button.accessibilityIdentifier = "calendar.filter.\(index)"
            button.addTarget(self, action: #selector(filterTapped(_:)), for: .touchUpInside)
            button.snp.makeConstraints { make in make.height.equalTo(32) }
            stack.addArrangedSubview(button)
        }
        let scroll = UIScrollView()
        scroll.showsHorizontalScrollIndicator = false
        scroll.addSubview(stack)
        stack.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 0, left: DS.Spacing.lg, bottom: 0, right: DS.Spacing.lg))
            make.height.equalToSuperview()
        }
        scroll.snp.makeConstraints { make in make.height.equalTo(32) }
        return scroll
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        if case .failed = dayState {
            loadDay()
            return
        }
        let rows = visibleRows
        guard dayState == .loaded, rows.indices.contains(indexPath.row) else { return }
        OrderDetailRouter.open(orderId: rows[indexPath.row].order.id, from: self)
    }
}

// MARK: - Views

/// One mark of the grid and the legend: filled dot, ring, red square
final class MarkView: UIView {
    enum Kind { case handOver, returning, late }

    init(kind: Kind) {
        super.init(frame: .zero)
        snp.makeConstraints { make in make.width.height.equalTo(7) }
        switch kind {
        case .handOver:
            backgroundColor = DS.Color.primary
            layer.cornerRadius = 3.5
        case .returning:
            layer.borderWidth = 2
            layer.borderColor = UIColor(hexString: "6D28D9").cgColor
            layer.cornerRadius = 3.5
        case .late:
            backgroundColor = V2.danger
            layer.cornerRadius = 2
        }
        isAccessibilityElement = false
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }
}

final class CalendarDayButton: UIControl {
    private(set) var key: String?
    private(set) var isInMonth = false
    private let background = UIView()
    private let numberLabel = UILabel()
    private let marks = UIStackView()

    override init(frame: CGRect) {
        super.init(frame: frame)
        background.isUserInteractionEnabled = false
        background.layer.cornerRadius = 12
        addSubview(background)
        background.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 1, left: 2, bottom: 1, right: 2))
            make.height.equalTo(46)
        }
        numberLabel.textAlignment = .center
        marks.spacing = 3
        marks.alignment = .center
        let stack = UIStackView(arrangedSubviews: [numberLabel, marks])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 3
        stack.isUserInteractionEnabled = false
        background.addSubview(stack)
        stack.snp.makeConstraints { make in make.center.equalToSuperview() }
        marks.snp.makeConstraints { make in make.height.equalTo(7) }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func configure(cell: CalendarCell, marks dayMarks: CalendarDayMarks, selected: Bool) {
        key = cell.key
        isInMonth = cell.inMonth
        numberLabel.text = "\(cell.day)"
        marks.arrangedSubviews.forEach { $0.removeFromSuperview() }
        if cell.inMonth {
            if dayMarks.handOver { marks.addArrangedSubview(MarkView(kind: .handOver)) }
            if dayMarks.returning { marks.addArrangedSubview(MarkView(kind: .returning)) }
            if dayMarks.lateReturn { marks.addArrangedSubview(MarkView(kind: .late)) }
        }
        if cell.isToday && cell.inMonth {
            background.backgroundColor = DS.Color.text
            numberLabel.textColor = .white
            numberLabel.font = Utils.boldFont(size: DS.TextSize.body)
        } else if selected && cell.inMonth {
            background.backgroundColor = DS.Status.handOver.fill
            numberLabel.textColor = DS.Status.handOver.text
            numberLabel.font = Utils.boldFont(size: DS.TextSize.body)
        } else {
            background.backgroundColor = .clear
            numberLabel.textColor = cell.inMonth ? DS.Color.text : UIColor(hexString: "94A3B8")
            numberLabel.font = Utils.regularFont(size: DS.TextSize.body)
        }
        if selected && cell.inMonth && cell.isToday {
            background.layer.borderWidth = 0
        }
        isEnabled = cell.inMonth
        isAccessibilityElement = true
        accessibilityLabel = OverviewLogic.date(of: cell.key).map { DayFormatter.short($0) } ?? cell.key
        accessibilityTraits = selected ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton
    }
}

final class CalendarDayRowCell: UITableViewCell {
    static let reuseId = "CalendarDayRowCell"
    private let tagLabel = PaddedLabel()
    private let nameLabel = V2.label(size: DS.TextSize.name, weight: .medium)
    /// #496: "#0053 · tạo T7 03/10" and the status line, as on the order list rows
    /// #893 (owner, lean row): the day task's date chip and "Sẵn sàng giao" / "Chưa soạn đồ", wrapping
    private let chipLines = UIStackView()
    private let totalLabel = V2.label(size: DS.TextSize.name, weight: .medium)
    private let noteLabel = V2.label(size: DS.TextSize.secondary, weight: .bold, color: V2.danger)
    /// #1740 (owner, 07/12): the Giao đồ / Nhận trả button where the tag was; "✓ Đã giao" / "✓ Đã trả" once done
    private let actionButton = RowActionButton()
    private let doneLabel = PaddedLabel()
    /// #1740: "N món ⌄" after the chips, and the box it opens
    private let itemsChip = RowItemsChip()
    private let itemsBox = RowItemsBox()
    private var items: [RowItem] = []
    private var orderId = 0
    private var expansion: RowItemsExpansion?
    /// #1740: set before `configure`; nil hides the button / keeps the ready chip still
    var onQuickAction: ((RowQuickAction) -> Void)?
    var onToggleReady: ((Bool) -> Void)?

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        clipsToBounds = true // #1740: the opening "N món" box stays inside its row
        actionButton.isHidden = true
        actionButton.addTarget(self, action: #selector(actionTapped), for: .touchUpInside)
        doneLabel.isHidden = true
        doneLabel.insets = UIEdgeInsets(top: 4, left: 8, bottom: 4, right: 8)
        doneLabel.layer.cornerRadius = 7
        doneLabel.layer.masksToBounds = true
        doneLabel.setContentHuggingPriority(.required, for: .horizontal)
        doneLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        itemsChip.isHidden = true
        itemsChip.addTarget(self, action: #selector(itemsTapped), for: .touchUpInside)
        itemsBox.isHidden = true
        tagLabel.font = Utils.boldFont(size: DS.TextSize.pill)
        tagLabel.layer.cornerRadius = 6
        tagLabel.layer.masksToBounds = true
        tagLabel.setContentHuggingPriority(.required, for: .horizontal)
        tagLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        nameLabel.lineBreakMode = .byTruncatingTail
        nameLabel.numberOfLines = 1
        nameLabel.setContentHuggingPriority(.defaultLow, for: .horizontal)
        nameLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        totalLabel.textAlignment = .right
        noteLabel.textAlignment = .right
        totalLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        noteLabel.setContentCompressionResistancePriority(.required, for: .horizontal)

        // #891 (owner, mockup "Lịch"): line 1 name (one line, full width) + the day-task tag right;
        // then "#code · tạo …" and the Lấy / Trả chips on the left, total and "còn thu" on the right
        let nameRow = UIStackView(arrangedSubviews: [nameLabel, tagLabel, actionButton, doneLabel])
        nameRow.spacing = DS.Spacing.sm
        nameRow.alignment = .center
        chipLines.axis = .vertical
        chipLines.alignment = .leading
        chipLines.spacing = 6
        let left = UIStackView(arrangedSubviews: [chipLines])
        left.axis = .vertical
        left.spacing = DS.Gap.orderRowLine
        left.alignment = .leading
        let right = UIStackView(arrangedSubviews: [totalLabel, noteLabel])
        right.axis = .vertical
        right.alignment = .trailing
        right.spacing = 4
        right.setContentHuggingPriority(.required, for: .horizontal)
        let mid = UIStackView(arrangedSubviews: [left, UIView(), right])
        mid.spacing = DS.Spacing.md
        mid.alignment = .top
        let column = UIStackView(arrangedSubviews: [nameRow, mid, itemsBox])
        column.axis = .vertical
        column.spacing = DS.Gap.orderRowLine
        contentView.addSubview(column)
        column.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 12, left: DS.Spacing.lg, bottom: 12, right: DS.Spacing.lg))
            make.height.greaterThanOrEqualTo(DS.touchTarget)
        }
        let line = V2.divider()
        contentView.addSubview(line)
        line.snp.makeConstraints { make in make.leading.trailing.bottom.equalToSuperview() }
        accessoryType = .none
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    @objc private func actionTapped() {
        onQuickAction?(actionButton.action)
    }

    /// #1740: opens or closes the "N món" box; the table animates the new height
    @objc private func itemsTapped() {
        guard let expansion else { return }
        expansion.toggle(orderId)
        applyItemsOpen(expansion.isOpen(orderId), animated: true)
    }

    private func applyItemsOpen(_ open: Bool, animated: Bool = false) {
        guard let text = RowItemsLogic.chipText(count: items.count) else { return }
        itemsChip.configure(text: text, open: open, animated: animated)
        if open { itemsBox.show(items) }
        if animated {
            animateItemsBox(itemsBox, open: open)
        } else {
            itemsBox.alpha = 1
            itemsBox.isHidden = !open
        }
    }

    /// #1740: the right side of line 1: the button, "✓ Đã giao" / "✓ Đã trả", or the task tag as before
    /// #1752 `collects`: a received row's settle button says "Thu tiền" (else "Hoàn tiền")
    private func applyState(_ state: CalendarRowState, kind: CalendarRowKind, collects: Bool = false) {
        tagLabel.isHidden = true
        actionButton.isHidden = true
        doneLabel.isHidden = true
        switch state {
        case .action(let action) where onQuickAction != nil:
            actionButton.configure(action, collects: collects)
            actionButton.isHidden = false
        case .handedOver, .returned:
            let text = "✓ " + (state == .handedOver ? "calendar.v2.handedOver" : "calendar.v2.returned").localized()
            doneLabel.text = text
            doneLabel.font = Utils.boldFont(size: DS.TextSize.pill)
            doneLabel.textColor = DS.Status.done.text
            doneLabel.backgroundColor = DS.Status.done.fill
            doneLabel.isHidden = false
        default:
            // #891 (owner): the day-task tag keeps its light colours (a task, not an order status)
            let pill = kind == .handOver ? DS.Status.handOver : DS.Status.returning
            tagLabel.text = kind == .handOver ? "Hand over".localized() : "calendar.v2.tag.return".localized()
            tagLabel.textColor = pill.text
            tagLabel.backgroundColor = pill.fill
            tagLabel.isHidden = false
        }
    }

    func configure(_ row: CalendarDayRow, hidesMoney: Bool, expansion: RowItemsExpansion? = nil) {
        self.expansion = expansion
        orderId = row.order.id
        applyState(CalendarV2Logic.rowState(row), kind: row.kind, collects: CalendarV2Logic.settleCollects(row))
        items = expansion == nil ? [] : RowItemsLogic.items(row.order)
        itemsChip.isHidden = items.isEmpty
        itemsBox.isHidden = true
        if !items.isEmpty { applyItemsOpen(expansion?.isOpen(orderId) ?? false) }
        let name = row.order.customerName?.trimmingCharacters(in: .whitespaces) ?? ""
        nameLabel.text = name.isEmpty ? row.order.orderNumber : name
        let order = row.order
        // #893 (owner, lean row): no "#code · tạo", no other date; the day task's chip and ready / not prepared
        let amountWidth = ((MoneyFormatter.format(order.totalAmount)) as NSString)
            .size(withAttributes: [NSAttributedString.Key.font: Utils.mediumFont(size: DS.TextSize.name)]).width
        OrderRowCell.fillChipLines(chipLines, chips: OrdersHomeLogic.calendarChips(row, canToggleReady: onToggleReady != nil),
                                   width: min(UIScreen.main.bounds.width, PadLayout.readableWidth) - 2 * DS.Spacing.lg - max(amountWidth, 110) - DS.Spacing.md,
                                   trailing: items.isEmpty ? nil : itemsChip, onToggleReady: onToggleReady)
        totalLabel.text = hidesMoney ? nil : MoneyFormatter.format(row.order.totalAmount)
        totalLabel.isHidden = hidesMoney
        // Board Lich: late days (+ stored fee) only; no còn thu / refund note (#893)
        // #1032: a reused late row had an attributed note; the refund / due note keeps its 14pt bold
        noteLabel.attributedText = nil
        noteLabel.font = Self.noteFont
        noteLabel.accessibilityLabel = nil
        switch CalendarV2Logic.note(row, hidesMoney: hidesMoney) {
        case .late(let days, let fee):
            // #1032 (owner, mockup "Lịch › đơn trễ: icon"): the order-row late warning (clock + small red text, no
            // box), then the fee in grey; VoiceOver reads "Trễ N ngày · phí …" as before
            let note = Self.lateNote(days: days, fee: fee)
            noteLabel.attributedText = note.text
            noteLabel.accessibilityLabel = note.spoken
        case .refund(let amount):
            noteLabel.text = String(format: "orders.v2.pay.refund".localized(), MoneyFormatter.format(amount))
            noteLabel.textColor = DS.Status.returning.text
        case .due(let amount):
            noteLabel.text = String(format: "orders.v2.pay.due".localized(), MoneyFormatter.format(amount))
            noteLabel.textColor = DS.Status.waiting.text
        case .none:
            noteLabel.text = nil
        }
        noteLabel.isHidden = noteLabel.text == nil
    }

    /// The refund / due note: 14pt bold
    private static var noteFont: UIFont { Utils.boldFont(size: DS.TextSize.secondary) }

    /// #1032 (owner): grey "· phí N" after the late warning
    static let feeColor = UIColor(hexString: "64748B")

    /// #1032 (owner): the late note of a calendar day row: clock + "Trễ N ngày" (`RowWarning.late`), then
    /// " · phí N" in grey regular on the same line; `spoken` is the text VoiceOver read before
    static func lateNote(days: Int, fee: Double?) -> (text: NSAttributedString, spoken: String) {
        let late = LateText.days(days)
        let text = NSMutableAttributedString(attributedString: RowWarningLabel.text(late, .late))
        guard let fee else { return (text, late) }
        let feeText = " · " + String(format: "calendar.v2.fee".localized(), MoneyFormatter.format(fee))
        text.append(NSAttributedString(string: feeText, attributes: [
            NSAttributedString.Key.font: Utils.regularFont(size: RowWarning.fontSize),
            NSAttributedString.Key.foregroundColor: feeColor,
        ]))
        return (text, late + feeText)
    }
}

/// Insets around a label (tags)
final class PaddedLabel: UILabel {
    var insets = UIEdgeInsets(top: 2, left: 6, bottom: 2, right: 6)

    override func drawText(in rect: CGRect) {
        super.drawText(in: UIEdgeInsetsInsetRect(rect, insets))
    }

    override var intrinsicContentSize: CGSize {
        let size = super.intrinsicContentSize
        return CGSize(width: size.width + insets.left + insets.right, height: size.height + insets.top + insets.bottom)
    }
}

final class CalendarDayStateCell: UITableViewCell {
    static let reuseId = "CalendarDayStateCell"
    private let spinner = UIActivityIndicatorView(activityIndicatorStyle: .medium)
    private let messageLabel = V2.label(size: DS.TextSize.body, color: DS.Color.textMuted, lines: 0)

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        selectionStyle = .none
        messageLabel.textAlignment = .center
        contentView.addSubview(spinner)
        contentView.addSubview(messageLabel)
        spinner.snp.makeConstraints { make in make.center.equalToSuperview() }
        messageLabel.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 28, left: DS.Spacing.xl, bottom: 28, right: DS.Spacing.xl))
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func show(loading: Bool, text: String?) {
        if loading { spinner.startAnimating() } else { spinner.stopAnimating() }
        messageLabel.text = loading ? " " : text
    }
}
