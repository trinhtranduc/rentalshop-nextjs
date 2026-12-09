//
//  StockValueViewController.swift
//  POS ADBD
//
//  #1745 Vốn hàng (Cài đặt › Quản lý): the summary (products · units, cost total, missing costs, money earned from
//  rentals) and one row per product, cost total high first. An owner with 2+ branches picks "Tất cả chi nhánh" or one.
//  Tapping a row opens Chi tiết sản phẩm. Rules: StockValueLogic; data: GET /api/analytics/stock-value.
//

import UIKit
import SnapKit
import Kingfisher

final class StockValueViewController: BaseViewControler, UITableViewDataSource, UITableViewDelegate {
    private let table = UITableView(frame: .zero, style: .plain)
    private let refresh = UIRefreshControl()
    private let stateLabel = V2.label(nil, size: DS.TextSize.body, color: DS.Color.textMuted, lines: 0)

    private var role: Role? { User.account()?.role }
    /// nil = the whole shop (owner) or the API's own scope (branch manager)
    private var outletId: Int?
    private var page: StockValuePage?
    private var items: [StockValueItem] = []
    private var loadingMore = false
    private var generation = 0

    init() {
        super.init(nibName: nil, bundle: nil)
        hidesBottomBarWhenPushed = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface
        setupCustomNavigationBar(title: "stockValue.title".localized(), hideBackButton: false)
        table.dataSource = self
        table.delegate = self
        table.backgroundColor = DS.Color.surface
        table.separatorStyle = .none
        table.rowHeight = UITableViewAutomaticDimension
        table.estimatedRowHeight = 68
        table.sectionHeaderTopPadding = 0
        table.register(StockValueSummaryCell.self, forCellReuseIdentifier: StockValueSummaryCell.reuseId)
        table.register(StockValueRowCell.self, forCellReuseIdentifier: StockValueRowCell.reuseId)
        table.refreshControl = refresh
        refresh.addTarget(self, action: #selector(reload), for: .valueChanged)
        table.accessibilityIdentifier = "stockValue.list"
        view.addSubview(table)
        table.snp.makeConstraints { make in
            if let navBar = customNavBar { make.top.equalTo(navBar.snp.bottom) } else { make.top.equalTo(view.safeAreaLayoutGuide) }
            make.leading.trailing.equalTo(view.readableColumn())
            make.bottom.equalToSuperview()
        }
        stateLabel.textAlignment = .center
        // The owner's branches for the picker (already loaded for the Home header)
        if role == .merchant { CurrentOutlet.shared.refresh { [weak self] in self?.table.reloadData() } }
        load(page: 1)
    }

    @objc private func reload() { load(page: 1) }

    private func load(page number: Int) {
        if number == 1 { generation += 1 } else { loadingMore = true }
        let token = generation
        AnalyticsAPIService.shared.loadStockValue(outletId: outletId, page: number) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, token == self.generation else { return }
                self.loadingMore = false
                self.refresh.endRefreshing()
                guard let result else {
                    if number == 1 { self.showState(error?.localizedDescription ?? "stockValue.error".localized()) }
                    return
                }
                self.page = result
                self.items = number == 1 ? result.items : self.items + result.items
                self.showState(result.summary.productCount == 0 ? "stockValue.empty".localized() : nil)
                self.table.reloadData()
            }
        }
    }

    private func showState(_ text: String?) {
        stateLabel.text = text
        if text == nil {
            table.backgroundView = nil
            return
        }
        let wrap = UIView()
        wrap.addSubview(stateLabel)
        stateLabel.snp.makeConstraints { make in
            make.centerY.equalToSuperview().offset(60)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.xl)
        }
        table.backgroundView = wrap
        if page == nil { table.reloadData() }
    }

    private func pick(_ id: Int?) {
        guard id != outletId else { return }
        outletId = id
        page = nil
        items = []
        table.reloadData()
        load(page: 1)
    }

    /// "Tất cả chi nhánh" + every active branch; nil when the owner has one branch (or for a branch manager)
    private func branchMenu() -> (title: String, menu: UIMenu)? {
        let outlets = CurrentOutlet.shared.outlets
        guard StockValueLogic.canPickBranch(role: role, activeCount: outlets.count) else { return nil }
        let all = UIAction(title: "stockValue.allBranches".localized(), state: outletId == nil ? .on : .off) { [weak self] _ in self?.pick(nil) }
        let branches = outlets.map { outlet in
            UIAction(title: outlet.name, state: outletId == outlet.id ? .on : .off) { [weak self] _ in self?.pick(outlet.id) }
        }
        let title = outlets.first { $0.id == outletId }?.name ?? "stockValue.allBranches".localized()
        return (title, UIMenu(title: "", children: [all] + branches))
    }

    // MARK: - Table

    func numberOfSections(in tableView: UITableView) -> Int { page == nil ? 0 : 2 }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        guard let page, page.summary.productCount > 0 else { return 0 }
        return section == 0 ? 1 : items.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        if indexPath.section == 0, let page {
            let cell = tableView.dequeueReusableCell(withIdentifier: StockValueSummaryCell.reuseId, for: indexPath) as! StockValueSummaryCell
            cell.configure(page.summary, branch: branchMenu())
            return cell
        }
        let cell = tableView.dequeueReusableCell(withIdentifier: StockValueRowCell.reuseId, for: indexPath) as! StockValueRowCell
        cell.configure(items[indexPath.row])
        return cell
    }

    func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? {
        guard section == 1, !items.isEmpty else { return nil }
        let trailing = V2.label("stockValue.list.money".localized().uppercased(), size: DS.TextSize.secondary, weight: .bold, color: DS.Color.textMuted)
        return V2.sectionHeader("stockValue.list.products".localized(), trailing: trailing)
    }

    func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat {
        section == 1 && !items.isEmpty ? UITableViewAutomaticDimension : 0
    }

    func tableView(_ tableView: UITableView, willDisplay cell: UITableViewCell, forRowAt indexPath: IndexPath) {
        guard indexPath.section == 1, indexPath.row >= items.count - 5, !loadingMore, let page,
              let next = StockValueLogic.nextPage(loaded: items.count, page: page) else { return }
        load(page: next)
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard indexPath.section == 1 else { return }
        let item = items[indexPath.row]
        var product = Product()
        product.id = item.id
        product.product_id = item.id
        product.name = item.name
        if let image = item.image { product.images = [image] }
        let detail = ProductDetailViewController(product: product)
        detail.hidesBottomBarWhenPushed = true
        navigationController?.pushViewController(detail, animated: true)
    }
}

// MARK: - Cells

/// Branch pill (owner with 2+ branches) and the summary card; the orange box when no product has a cost
final class StockValueSummaryCell: UITableViewCell {
    static let reuseId = "StockValueSummaryCell"

    private let stack = UIStackView()
    private let branchButton = UIButton(type: .system)
    private let countLabel = V2.label(nil, size: DS.TextSize.secondary, weight: .bold, color: DS.Color.text)
    private let costTitle = V2.label("stockValue.costTotal".localized(), size: 13, color: DS.Color.textMuted)
    private let costValue = V2.label(nil, size: DS.TextSize.title, weight: .bold, color: DS.Color.text)
    private let missingLabel = V2.label(nil, size: 13, weight: .semibold, color: V2.warn, lines: 0)
    private let earnedTitle = V2.label("stockValue.earned".localized(), size: 13, color: DS.Color.textMuted)
    private let earnedValue = V2.label(nil, size: DS.TextSize.title, weight: .bold, color: V2.ok)
    private let noteLabel = V2.label("stockValue.earned.note".localized(), size: 12, color: DS.Color.textMuted, lines: 0)
    private let noCost = CartOverlapViews.notice("stockValue.noCost.body".localized(), style: .warning,
                                                 title: "stockValue.noCost.title".localized())

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        selectionStyle = .none
        branchButton.titleLabel?.font = Utils.mediumFont(size: DS.TextSize.secondary)
        branchButton.setTitleColor(DS.Color.text, for: .normal)
        branchButton.tintColor = DS.Color.textMuted
        branchButton.setImage(DS.symbol("chevron.down", 11, weight: .semibold), for: .normal)
        branchButton.semanticContentAttribute = .forceRightToLeft
        branchButton.imageEdgeInsets = UIEdgeInsets(top: 0, left: 6, bottom: 0, right: -6)
        branchButton.contentEdgeInsets = UIEdgeInsets(top: 6, left: 12, bottom: 6, right: 18)
        branchButton.layer.cornerRadius = 16
        branchButton.layer.borderWidth = 1
        branchButton.layer.borderColor = DS.Color.border.cgColor
        branchButton.showsMenuAsPrimaryAction = true
        branchButton.accessibilityIdentifier = "stockValue.branch"
        let branchRow = UIStackView(arrangedSubviews: [branchButton, UIView()])

        let card = UIStackView(arrangedSubviews: [countLabel, costTitle, costValue, missingLabel, earnedTitle, earnedValue, noteLabel])
        card.axis = .vertical
        card.spacing = 2
        card.setCustomSpacing(10, after: countLabel)
        card.setCustomSpacing(10, after: missingLabel)
        card.setCustomSpacing(10, after: costValue)
        card.isLayoutMarginsRelativeArrangement = true
        card.layoutMargins = UIEdgeInsets(top: 12, left: 14, bottom: 12, right: 14)
        card.backgroundColor = V2.sectionFill
        card.layer.cornerRadius = 14
        card.layer.borderWidth = 1
        card.layer.borderColor = DS.Color.border.cgColor
        card.accessibilityIdentifier = "stockValue.summary"
        costValue.accessibilityIdentifier = "stockValue.costTotal"
        earnedValue.accessibilityIdentifier = "stockValue.earned"

        stack.axis = .vertical
        stack.spacing = 10
        [branchRow, card, noCost].forEach(stack.addArrangedSubview)
        contentView.addSubview(stack)
        stack.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(DS.Spacing.md)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
            make.bottom.equalToSuperview().offset(-DS.Spacing.md)
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(_ summary: StockValueSummary, branch: (title: String, menu: UIMenu)?) {
        branchButton.superview?.isHidden = branch == nil
        branchButton.setTitle(branch?.title, for: .normal)
        branchButton.menu = branch?.menu
        countLabel.text = StockValueLogic.countLine(summary)
        costValue.text = StockValueLogic.costTotalText(summary)
        missingLabel.text = StockValueLogic.missingLine(summary)
        missingLabel.isHidden = missingLabel.text == nil
        card(spacingAfterCost: missingLabel.isHidden ? 10 : 2)
        earnedValue.text = MoneyFormatter.format(summary.rentEarned)
        noCost.isHidden = !StockValueLogic.lacksEveryCost(summary)
    }

    private func card(spacingAfterCost: CGFloat) {
        (costValue.superview as? UIStackView)?.setCustomSpacing(spacingAfterCost, after: costValue)
    }
}

/// Photo · name (2 lines) · "2 cái × 15.000.000" or "5 cái · chưa nhập giá vốn" · cost total / "Thu 18.000.000"
final class StockValueRowCell: UITableViewCell {
    static let reuseId = "StockValueRowCell"

    private let photo = V2.thumbnail(size: 40, radius: 8)
    private let nameLabel = V2.label(nil, size: DS.TextSize.body, weight: .semibold, color: DS.Color.text, lines: 2)
    private let subLabel = V2.label(nil, size: 13, color: DS.Color.textMuted)
    private let costLabel = V2.label(nil, size: DS.TextSize.body, weight: .bold, color: DS.Color.text)
    private let earnedLabel = V2.label(nil, size: 13, weight: .semibold, color: V2.ok)

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        photo.image = V2.placeholder
        photo.contentMode = .center
        let texts = UIStackView(arrangedSubviews: [nameLabel, subLabel])
        texts.axis = .vertical
        texts.spacing = 2
        costLabel.textAlignment = .right
        earnedLabel.textAlignment = .right
        let money = UIStackView(arrangedSubviews: [costLabel, earnedLabel])
        money.axis = .vertical
        money.alignment = .trailing
        money.spacing = 2
        [costLabel, earnedLabel, subLabel].forEach {
            $0.setContentCompressionResistancePriority(.required, for: .horizontal)
            $0.setContentHuggingPriority(.required, for: .horizontal)
        }
        let row = UIStackView(arrangedSubviews: [photo, texts, money])
        row.alignment = .center
        row.spacing = 10
        let line = V2.divider()
        contentView.addSubview(row)
        contentView.addSubview(line)
        row.snp.makeConstraints { make in
            make.top.bottom.equalToSuperview().inset(10)
            make.leading.trailing.equalToSuperview().inset(DS.Spacing.lg)
        }
        line.snp.makeConstraints { make in
            make.leading.equalTo(texts)
            make.trailing.bottom.equalToSuperview()
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(_ item: StockValueItem) {
        nameLabel.text = item.name
        let sub = StockValueLogic.rowSubtitle(item)
        subLabel.text = sub.text
        subLabel.textColor = sub.missing ? V2.warn : DS.Color.textMuted
        subLabel.font = sub.missing ? Utils.boldFont(size: 13) : Utils.regularFont(size: 13)
        costLabel.text = StockValueLogic.rowCost(item)
        earnedLabel.text = StockValueLogic.rowEarned(item)
        photo.kf.cancelDownloadTask()
        photo.image = V2.placeholder
        photo.contentMode = .center
        if let url = item.image, let link = URL(string: url) {
            photo.kf.setImage(with: link, placeholder: V2.placeholder, options: [.transition(.fade(0.1))]) { [weak photo] result in
                if case .success = result { photo?.contentMode = .scaleAspectFill }
            }
        }
        accessibilityIdentifier = "stockValue.row.\(item.id)"
    }
}
