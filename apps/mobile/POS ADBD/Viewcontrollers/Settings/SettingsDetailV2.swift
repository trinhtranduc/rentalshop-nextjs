//
//  SettingsDetailV2.swift
//  POS ADBD
//
//  Pieces of the Settings detail pages in the new style (#459). The pages opened from Settings v2 set `v2 = true`
//  and build their layout from these; with `newSettings` off the same pages keep their old layout.
//  Same look as the redesigned customer screens (#387): ‹ + 20pt title, grey bands, thin dividers, 52pt fields,
//  14pt-radius buttons.
//

import UIKit
import SnapKit

enum SettingsDetailV2 {
    static func backButton() -> UIButton {
        CustomersV2UI.iconButton("chevron.left", label: "Back".localized(), size: DS.Icon.lg)
    }

    /// ‹ + title (+ trailing views) under the safe area, with a border line below. Returns the line: lay the content under it.
    @discardableResult
    static func installHeader(on view: UIView, title: String, back: UIButton, trailing: [UIView] = []) -> UIView {
        let titleLabel = V2.label(title, size: 20, weight: .bold)
        titleLabel.accessibilityTraits = UIAccessibilityTraitHeader
        titleLabel.setContentHuggingPriority(UILayoutPriority(1), for: .horizontal)
        titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let header = UIStackView(arrangedSubviews: [back, titleLabel] + trailing)
        header.alignment = .center
        header.spacing = 4
        let line = V2.divider()
        line.backgroundColor = DS.Color.border
        [header, line].forEach(view.addSubview)
        // #973: centered column on iPad, like the content under it
        header.snp.makeConstraints { make in
            make.top.equalTo(view.safeAreaLayoutGuide).offset(8)
            make.leading.equalTo(view.readableColumn()).offset(8)
            make.trailing.equalTo(view.readableColumn()).offset(-8)
            make.height.equalTo(DS.touchTarget)
        }
        line.snp.makeConstraints { make in
            make.top.equalTo(header.snp.bottom).offset(8)
            make.leading.trailing.equalTo(view.readableColumn())
        }
        return line
    }

    /// White bar with a top border and the buttons side by side, above the safe area bottom. Returns the bar.
    @discardableResult
    static func installBottomBar(on view: UIView, buttons: [UIButton]) -> UIView {
        let bar = UIView()
        bar.backgroundColor = .white
        let line = V2.divider()
        line.backgroundColor = DS.Color.border
        let stack = UIStackView(arrangedSubviews: buttons)
        stack.spacing = 12
        [line, stack].forEach(bar.addSubview)
        view.addSubview(bar)
        bar.snp.makeConstraints { make in
            make.leading.trailing.equalToSuperview()
            make.bottom.equalTo(view.safeAreaLayoutGuide)
        }
        line.snp.makeConstraints { make in make.top.leading.trailing.equalToSuperview() }
        stack.snp.makeConstraints { make in
            make.top.equalToSuperview().offset(12)
            make.leading.trailing.equalTo(view.readableColumn()).inset(DS.Spacing.lg) // #973 centered on iPad
            make.bottom.equalToSuperview().offset(-12)
        }
        return bar
    }

    /// Plain white list with the v2 cell and band headers
    static func configureList(_ table: UITableView) {
        table.backgroundColor = .white
        table.separatorStyle = .none
        table.rowHeight = UITableViewAutomaticDimension
        table.estimatedRowHeight = 52
        table.sectionHeaderTopPadding = 0
        table.sectionHeaderHeight = UITableViewAutomaticDimension
        table.estimatedSectionHeaderHeight = 40
        table.sectionFooterHeight = 0
        table.register(SettingsDetailV2Cell.self, forCellReuseIdentifier: SettingsDetailV2Cell.reuseId)
    }

    /// Input look of the new customer / product forms: 16pt text, 1pt border, 12pt corners, 52pt high
    static func styleInput(_ input: UITextField, enabled: Bool = true) {
        input.font = Utils.regularFont(size: DS.TextSize.input)
        input.textColor = enabled ? DS.Color.text : DS.Color.textMuted
        input.textAlignment = .natural
        input.backgroundColor = enabled ? .white : V2.sectionFill
        input.layer.borderWidth = 1
        input.layer.borderColor = V2.border.cgColor
        input.layer.cornerRadius = 12
        if let padded = input as? RCSimpleTextField {
            // Drops the old leading icon; the field already pads its text by 16
            padded.setLeftIcon(nil)
        } else {
            input.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 14, height: 1))
            input.leftViewMode = .always
        }
        input.rightView = nil
        input.rightViewMode = .never
    }

    /// Bold label over an input. `chevron` marks a field that opens a picker.
    static func field(_ title: String, _ input: UITextField, enabled: Bool = true, chevron: Bool = false) -> UIStackView {
        styleInput(input, enabled: enabled)
        if chevron {
            let icon = UIImageView(image: DS.symbol("chevron.right", DS.Icon.sm))
            icon.tintColor = UIColor(hexString: "94A3B8")
            icon.contentMode = .center
            icon.frame = CGRect(x: 0, y: 0, width: 36, height: 20)
            input.rightView = icon
            input.rightViewMode = .always
        }
        input.accessibilityLabel = title
        // Old fields carry a fixed 50pt height; the new forms use 52
        input.constraints.filter { $0.firstAttribute == .height && $0.firstItem === input && $0.secondItem == nil }
            .forEach { $0.isActive = false }
        input.snp.makeConstraints { make in make.height.equalTo(52) }
        let stack = UIStackView(arrangedSubviews: [label(title), input])
        stack.axis = .vertical
        stack.spacing = 6
        return stack
    }

    /// Bold label over a bordered multi-line text view
    static func textArea(_ title: String, _ textView: UITextView, height: CGFloat = 120) -> UIStackView {
        textView.font = Utils.regularFont(size: DS.TextSize.input)
        textView.textColor = DS.Color.text
        textView.backgroundColor = .white
        textView.layer.borderWidth = 1
        textView.layer.borderColor = V2.border.cgColor
        textView.layer.cornerRadius = 12
        textView.textContainerInset = UIEdgeInsets(top: 12, left: 10, bottom: 12, right: 10)
        textView.accessibilityLabel = title
        textView.snp.makeConstraints { make in make.height.equalTo(height) }
        let stack = UIStackView(arrangedSubviews: [label(title), textView])
        stack.axis = .vertical
        stack.spacing = 6
        return stack
    }

    /// Field label; a `*` in the title is drawn in the danger colour
    static func label(_ title: String) -> UILabel {
        let label = V2.label(title, size: DS.TextSize.body, weight: .bold, lines: 0)
        if let star = title.range(of: "*") {
            let text = NSMutableAttributedString(string: title, attributes: [
                NSAttributedString.Key.font: Utils.boldFont(size: DS.TextSize.body),
                NSAttributedString.Key.foregroundColor: DS.Color.text,
            ])
            text.addAttribute(NSAttributedString.Key.foregroundColor, value: V2.danger, range: NSRange(star, in: title))
            label.attributedText = text
        }
        return label
    }
}

/// "title ……… value" row with an optional leading icon and a chevron or a check
final class SettingsDetailV2Cell: UITableViewCell {
    enum Accessory { case none, chevron, check }

    static let reuseId = "SettingsDetailV2Cell"
    private let iconView = UIImageView()
    private let titleLabel = V2.label(size: DS.TextSize.body)
    private let valueLabel = V2.label(size: DS.TextSize.body, color: DS.Color.textMuted, lines: 0)
    private let accessoryIcon = UIImageView()
    private let line = V2.divider()

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        iconView.tintColor = DS.Color.textMuted
        iconView.contentMode = .center
        iconView.snp.makeConstraints { make in make.width.height.equalTo(DS.Icon.md) }
        valueLabel.textAlignment = .right
        titleLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        titleLabel.setContentHuggingPriority(.required, for: .horizontal)
        valueLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        accessoryIcon.contentMode = .center
        accessoryIcon.snp.makeConstraints { make in make.width.height.equalTo(DS.Icon.md) }

        let spacer = UIView()
        spacer.setContentHuggingPriority(UILayoutPriority(1), for: .horizontal)
        let row = UIStackView(arrangedSubviews: [iconView, titleLabel, spacer, valueLabel, accessoryIcon])
        row.spacing = DS.Spacing.md
        row.alignment = .center
        contentView.addSubview(row)
        row.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 8, left: DS.Spacing.lg, bottom: 8, right: DS.Spacing.lg))
            make.height.greaterThanOrEqualTo(36)
        }
        contentView.addSubview(line)
        line.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(DS.Spacing.lg)
            make.trailing.bottom.equalToSuperview()
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func configure(title: String, value: String? = nil, icon: UIImage? = nil, accessory: Accessory = .none, selectable: Bool = false) {
        titleLabel.text = title
        valueLabel.text = value
        valueLabel.isHidden = (value ?? "").isEmpty
        iconView.image = icon
        iconView.isHidden = icon == nil
        switch accessory {
        case .none:
            accessoryIcon.isHidden = true
        case .chevron:
            accessoryIcon.isHidden = false
            accessoryIcon.image = DS.symbol("chevron.right", DS.Icon.sm)
            accessoryIcon.tintColor = UIColor(hexString: "94A3B8")
        case .check:
            accessoryIcon.isHidden = false
            accessoryIcon.image = DS.symbol("checkmark", DS.Icon.md, weight: .semibold)
            accessoryIcon.tintColor = DS.Color.primary
        }
        let tappable = selectable || accessory != .none
        selectionStyle = tappable ? .default : .none
        var traits = tappable ? UIAccessibilityTraitButton : UIAccessibilityTraitStaticText
        if accessory == .check { traits |= UIAccessibilityTraitSelected }
        accessibilityTraits = traits
    }
}

/// User row: initials, name + status pill, email, "role · outlet", ⋯ menu
final class UserV2Cell: UITableViewCell {
    static let reuseId = "UserV2Cell"
    private let avatar = CustomersV2UI.avatar(size: 44, fontSize: DS.TextSize.body)
    private let nameLabel = V2.label(size: DS.TextSize.name, weight: .bold)
    private let statusPill = OrderStatusPillLabel()
    private let emailLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted)
    private let roleLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 2)
    let moreButton = CustomersV2UI.iconButton("ellipsis", label: "More".localized(), size: DS.Icon.md)

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        statusPill.font = Utils.boldFont(size: DS.TextSize.pill)
        statusPill.contentInsets = UIEdgeInsets(top: 2, left: 8, bottom: 2, right: 8)
        statusPill.layer.cornerRadius = 10
        statusPill.clipsToBounds = true
        statusPill.setContentCompressionResistancePriority(.required, for: .horizontal)
        statusPill.setContentHuggingPriority(.required, for: .horizontal)
        nameLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        moreButton.tintColor = DS.Color.textMuted
        moreButton.showsMenuAsPrimaryAction = true

        let nameRow = UIStackView(arrangedSubviews: [nameLabel, statusPill, UIView()])
        nameRow.spacing = 8
        nameRow.alignment = .center
        let texts = UIStackView(arrangedSubviews: [nameRow, emailLabel, roleLabel])
        texts.axis = .vertical
        texts.spacing = DS.Gap.lineTight
        let row = UIStackView(arrangedSubviews: [avatar, texts, moreButton])
        row.spacing = DS.Spacing.md
        row.alignment = .center
        contentView.addSubview(row)
        row.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 12, left: DS.Spacing.lg, bottom: 12, right: 4))
        }
        let line = V2.divider()
        contentView.addSubview(line)
        line.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(DS.Spacing.lg)
            make.trailing.bottom.equalToSuperview()
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func bind(user: User, menu: UIMenu) {
        let name = user.fullName ?? user.email ?? "Unknown"
        avatar.text = SettingsV2Logic.initials(name)
        nameLabel.text = name
        nameLabel.textColor = user.isActive ? DS.Color.text : DS.Color.textMuted
        let pill = user.isActive ? DS.Status.done : DS.Status.late
        statusPill.text = user.isActive ? "Active".localized() : "Disabled".localized()
        statusPill.textColor = pill.text
        statusPill.backgroundColor = pill.fill
        emailLabel.text = user.email
        emailLabel.isHidden = (user.email ?? "").isEmpty
        let outlet = (user.outlet?.name).map { String(format: "Outlet: %@".localized(), $0) }
        roleLabel.text = [user.role.displayName, outlet].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        moreButton.menu = menu
    }
}

// MARK: - Settings list pages (#1259): Thu tiền, Nâng cao, Hồ sơ & bảo mật

struct SettingsPageRow {
    var title: String
    var value: String?
    var identifier: String?
    var destructive = false
    /// #1270: looks dimmed but stays tappable (Mẫu giai đoạn, Chính sách in "Thu cọc 1 lần")
    var dimmed = false
    var action: (() -> Void)?
}

struct SettingsPageSection {
    var header: String?
    var rows: [SettingsPageRow]
}

/// A flat list page in the Settings style: optional band headers, a value row per line, a thin divider under each.
/// Subclasses give the sections; `reload()` redraws them (values change after a save).
class SettingsListPageViewController: BaseViewControler {
    private let scroll = UIScrollView()
    private let stack = UIStackView()
    private let pageTitle: String
    private var actions: [() -> Void] = []

    init(title: String) {
        pageTitle = title
        super.init(nibName: nil, bundle: nil)
        hidesBottomBarWhenPushed = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func sections() -> [SettingsPageSection] { [] }

    override func viewDidLoad() {
        super.viewDidLoad()
        DepositUI.scaffold(in: self, title: pageTitle, scroll: scroll, stack: stack)
        reload()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        reload()
    }

    func reload() {
        guard isViewLoaded else { return }
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        actions = []
        for section in sections() {
            if let header = section.header { stack.addArrangedSubview(V2.sectionHeader(header)) }
            for row in section.rows {
                let control = V2ValueRow(title: row.title, chevron: row.action != nil)
                control.valueLabel.text = row.value
                control.accessibilityIdentifier = row.identifier
                if row.destructive { control.titleLabel.textColor = V2.danger }
                if row.dimmed { control.titleLabel.alpha = 0.45; control.valueLabel.alpha = 0.45 }
                if let action = row.action {
                    control.tag = actions.count
                    actions.append(action)
                    control.addTarget(self, action: #selector(rowTapped(_:)), for: .touchUpInside)
                }
                control.snp.makeConstraints { make in make.height.equalTo(52) }
                stack.addArrangedSubview(DepositUI.withDivider(control))
            }
        }
    }

    @objc private func rowTapped(_ sender: UIControl) {
        guard sender.tag < actions.count else { return }
        actions[sender.tag]()
    }
}

enum SettingsBankCount {
    /// Active bank accounts of the own branch (the owner: the default, else the first, branch). Completion on the
    /// main queue; nil when unknown or the role has no bank accounts.
    static func load(role: Role?, ownOutletId: Int?, completion: @escaping (Int?) -> Void) {
        guard SettingsV2Logic.canViewBankAccounts(role: role) else { completion(nil); return }
        let count: (Int?) -> Void = { outletId in
            guard let outletId else { completion(nil); return }
            BankAccountService.shared.getBankAccounts(outletId: outletId) { accounts, error in
                DispatchQueue.main.async {
                    guard error == nil, let accounts else { completion(nil); return }
                    completion(accounts.filter { $0.isActive ?? true }.count)
                }
            }
        }
        if let ownOutletId {
            count(ownOutletId)
            return
        }
        OutletService.shared.getOutlets { outlets, _ in
            let active = (outlets ?? []).filter { $0.isActive ?? true }
            DispatchQueue.main.async { count((active.first { $0.isDefault == true } ?? active.first)?.id) }
        }
    }
}

/// Cài đặt › Cọc (#1270 plan B): CÁCH THU CỌC (the mode screen) and GIAI ĐOẠN & CHÍNH SÁCH (Mẫu giai đoạn, Chính sách
/// huỷ / dời ngày). Every role reads; only the shop owner edits. The two lower rows look dimmed in "Thu cọc 1 lần".
final class DepositHubViewController: SettingsListPageViewController {
    private var settings = DepositSettings(depositMode: DepositModeStore.current)
    private var loaded = false
    private var generation = 0

    private var canEdit: Bool { User.account()?.role == .merchant }

    init() { super.init(title: "settings.v2.deposit".localized()) }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        loadSettings()
    }

    private func loadSettings() {
        generation += 1
        let token = generation
        DepositPlanAPIService.shared.settings { [weak self] settings, _ in
            DispatchQueue.main.async {
                guard let self, token == self.generation, let settings else { return }
                self.settings = settings
                self.loaded = true
                DepositModeStore.didSave(settings)
                self.reload()
            }
        }
    }

    override func sections() -> [SettingsPageSection] {
        let staged = settings.depositMode == .staged
        let dimmed = SettingsV2Logic.depositStagesDimmed(staged: staged)
        let isSet = !settings.cancellationPolicy.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return [
            SettingsPageSection(header: "settings.v2.deposit.group.mode".localized(), rows: [
                SettingsPageRow(title: "deposit.settings.title".localized(),
                                value: (staged ? "settings.v2.collect.staged" : "settings.v2.collect.oneTime").localized(),
                                identifier: "settings.collect.mode") { [weak self] in
                    self?.navigationController?.pushViewController(DepositSettingsViewController(), animated: true)
                },
            ]),
            SettingsPageSection(header: "settings.v2.deposit.group.stages".localized(), rows: [
                SettingsPageRow(title: "deposit.templates.row".localized(),
                                value: String(format: "deposit.templates.count".localized(), settings.choices.count),
                                identifier: "deposit.templates.row", dimmed: dimmed) { [weak self] in self?.openTemplates(focusPolicy: false) },
                SettingsPageRow(title: "deposit.policy.row".localized(),
                                value: (isSet ? "settings.v2.collect.policy.set" : "settings.v2.collect.policy.unset").localized(),
                                identifier: "deposit.policy.row", dimmed: dimmed) { [weak self] in self?.openTemplates(focusPolicy: true) },
            ]),
        ]
    }

    private func openTemplates(focusPolicy: Bool) {
        guard loaded else {
            loadSettings()
            return
        }
        let page = DepositTemplatesViewController(settings: settings, canEdit: canEdit, focusPolicy: focusPolicy)
        page.onChange = { [weak self] saved in
            self?.settings = saved
            self?.reload()
        }
        navigationController?.pushViewController(page, animated: true)
    }
}

/// Cài đặt › Nâng cao: Thông tin ứng dụng, Xoá tài khoản (no longer next to Đổi mật khẩu)
final class AdvancedSettingsViewController: SettingsListPageViewController {
    init() { super.init(title: "settings.v2.advanced".localized()) }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func sections() -> [SettingsPageSection] {
        [SettingsPageSection(header: nil, rows: [
            SettingsPageRow(title: "App Information".localized(), identifier: "settings.advanced.appInfo") { [weak self] in
                let page = AppInformationViewController()
                page.v2 = true
                self?.navigationController?.pushViewController(page, animated: true)
            },
            SettingsPageRow(title: "Delete Account".localized(), identifier: "settings.advanced.deleteAccount", destructive: true) { [weak self] in
                // Same as the current settings screen
                guard let self else { return }
                let alert = UIAlertController(title: "Delete Account".localized(),
                                              message: "Are you sure you want to delete your account? This action cannot be undone.".localized(),
                                              preferredStyle: .alert)
                alert.addAction(UIAlertAction(title: "Cancel".localized(), style: .cancel))
                alert.addAction(UIAlertAction(title: "Delete".localized(), style: .destructive))
                self.present(alert, animated: true)
            },
        ])]
    }
}

/// Cài đặt › the name card: Hồ sơ (name, email, role) and Đổi mật khẩu
final class ProfileSecurityViewController: SettingsListPageViewController {
    init() { super.init(title: "settings.v2.profile.title".localized()) }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func sections() -> [SettingsPageSection] {
        let user = User.account()
        let name = [user?.firstName, user?.lastName].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        return [
            SettingsPageSection(header: "settings.v2.profile.group".localized(), rows: [
                SettingsPageRow(title: "Staff Name".localized(), value: name.isEmpty ? "N/A".localized() : name),
                SettingsPageRow(title: "Email".localized(), value: user?.email),
                SettingsPageRow(title: "Role".localized(), value: user?.role.displayName),
            ]),
            SettingsPageSection(header: "settings.v2.profile.security".localized(), rows: [
                SettingsPageRow(title: "Change Password".localized(), identifier: "settings.profile.password") { [weak self] in self?.askPassword() },
            ]),
        ]
    }

    /// #482 (board DMK-doi-mat-khau): a bottom sheet over Cài đặt; same call and validation as before
    private func askPassword() {
        let sheet = ChangePasswordSheetViewController()
        sheet.onSubmit = { [weak self, weak sheet] current, new in
            self?.changePassword(current: current, new: new, sheet: sheet)
        }
        if let presentation = sheet.sheetPresentationController {
            presentation.detents = [.large()]
            if #available(iOS 16.0, *) {
                presentation.detents = [.custom { [weak sheet] context in
                    sheet.map { min(context.maximumDetentValue, $0.fittingHeight()) }
                }]
            }
            presentation.prefersGrabberVisible = true
            presentation.preferredCornerRadius = 24
        }
        present(sheet, animated: true)
    }

    private func changePassword(current: String, new: String, sheet: ChangePasswordSheetViewController?) {
        sheet?.setBusy(true)
        TabsV2APIService.shared.changePassword(current: current, new: new) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                sheet?.setBusy(false)
                if let error {
                    UIAlertController.errorAlert(parent: sheet ?? self, error: error)
                    return
                }
                sheet?.dismiss(animated: true)
                // The API revokes every token of the account: sign in again with the new password
                UIAlertController.alert(parent: self, title: "Change Password".localized(),
                                        message: "settings.v2.password.done".localized()) { _ in
                    AuthenticationService.shared.logout { _, _ in appDelegate.logout() }
                }
            }
        }
    }
}

/// Cài đặt › Đơn hàng (#1698): "Cho đặt trùng lịch" (#518, saved as before) and "Cho chọn ngày quá khứ". Every role with a
/// shop reads; only the shop owner changes them, the others see the switches dimmed.
final class OrdersSettingsViewController: BaseViewControler, UITableViewDataSource {
    private enum Row { case overlap, pastDates, rowPhone }
    private let rows: [Row] = [.overlap, .pastDates, .rowPhone]
    private let table = UITableView(frame: .zero, style: .plain)

    private var role: Role? { User.account()?.role }

    init() {
        super.init(nibName: nil, bundle: nil)
        hidesBottomBarWhenPushed = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface
        _ = setupCustomNavigationBar(title: "settings.v2.group.orders".localized(), hideBackButton: false)
        table.dataSource = self
        table.backgroundColor = DS.Color.surface
        table.separatorStyle = .none
        table.rowHeight = UITableViewAutomaticDimension
        table.estimatedRowHeight = 72
        table.register(SettingsV2SwitchCell.self, forCellReuseIdentifier: SettingsV2SwitchCell.reuseId)
        view.addSubview(table)
        table.snp.makeConstraints { make in
            if let navBar = customNavBar { make.top.equalTo(navBar.snp.bottom) } else { make.top.equalTo(view.safeAreaLayoutGuide) }
            make.leading.trailing.equalTo(view.readableColumn())
            make.bottom.equalToSuperview()
        }
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        // The owner may have changed them on another device: show what the shop has now
        OverlapSetting.refresh(force: true) { [weak self] _ in self?.reloadIfIdle() }
        PastDatesSetting.refresh(force: true) { [weak self] _ in self?.reloadIfIdle() }
    }

    private func reloadIfIdle() {
        guard !OverlapSetting.saving, !PastDatesSetting.saving, !RowPhoneSetting.saving else { return }
        table.reloadData()
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { rows.count }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: SettingsV2SwitchCell.reuseId, for: indexPath) as! SettingsV2SwitchCell
        switch rows[indexPath.row] {
        case .overlap:
            cell.configure(title: "settings.v2.overlap.title".localized(), subtitle: "settings.v2.overlap.subtitle".localized(),
                           isOn: OverlapSetting.isAllowed,
                           isEnabled: OrderSettingsLogic.switchEnabled(role: role, saving: OverlapSetting.saving))
            cell.onChange = { [weak self] isOn, toggle in self?.setOverlapAllowed(isOn, toggle: toggle) }
        case .pastDates:
            cell.configure(title: "settings.v2.pastDates.title".localized(), subtitle: "settings.v2.pastDates.subtitle".localized(),
                           isOn: PastDatesSetting.isAllowed,
                           isEnabled: OrderSettingsLogic.switchEnabled(role: role, saving: PastDatesSetting.saving))
            cell.onChange = { [weak self] isOn, toggle in self?.setPastDatesAllowed(isOn, toggle: toggle) }
        case .rowPhone:
            cell.configure(title: "settings.v2.rowPhone.title".localized(), subtitle: "settings.v2.rowPhone.subtitle".localized(),
                           isOn: RowPhoneSetting.showsFull,
                           isEnabled: OrderSettingsLogic.switchEnabled(role: role, saving: RowPhoneSetting.saving))
            cell.onChange = { [weak self] isOn, toggle in self?.setShowFullPhone(isOn, toggle: toggle) }
        }
        return cell
    }

    /// Optimistic: the cached value and the switch change at once; a failed save puts both back and says why (#518)
    private func setOverlapAllowed(_ allowed: Bool, toggle: UISwitch) {
        guard OrderSettingsLogic.canEdit(role: role), !OverlapSetting.saving else {
            toggle.setOn(!allowed, animated: true)
            return
        }
        let previous = OverlapSetting.isAllowed
        OverlapSetting.saving = true
        OverlapSetting.store(allowed)
        toggle.isEnabled = false
        TabsV2APIService.shared.setAllowOverlappingOrders(allowed) { [weak self] saved, error in
            DispatchQueue.main.async {
                OverlapSetting.saving = false
                if let saved, error == nil {
                    OverlapSetting.store(saved)
                    self?.table.reloadData()
                    return
                }
                OverlapSetting.store(previous)
                self?.saveFailed(error)
            }
        }
    }

    /// Same, for "Cho chọn ngày quá khứ" (PUT /api/settings/orders)
    private func setPastDatesAllowed(_ allowed: Bool, toggle: UISwitch) {
        guard OrderSettingsLogic.canEdit(role: role), !PastDatesSetting.saving else {
            toggle.setOn(!allowed, animated: true)
            return
        }
        let previous = PastDatesSetting.isAllowed
        PastDatesSetting.saving = true
        PastDatesSetting.store(allowed)
        toggle.isEnabled = false
        TabsV2APIService.shared.setAllowPastDates(allowed) { [weak self] saved, error in
            DispatchQueue.main.async {
                PastDatesSetting.saving = false
                if let saved, error == nil {
                    PastDatesSetting.store(saved.allowPastDates)
                    self?.table.reloadData()
                    return
                }
                PastDatesSetting.store(previous)
                self?.saveFailed(error)
            }
        }
    }

    /// #1706 same, for "Hiện đủ số điện thoại ở danh sách đơn" (PUT `{ showFullPhone }` only)
    private func setShowFullPhone(_ full: Bool, toggle: UISwitch) {
        guard OrderSettingsLogic.canEdit(role: role), !RowPhoneSetting.saving else {
            toggle.setOn(!full, animated: true)
            return
        }
        let previous = RowPhoneSetting.showsFull
        RowPhoneSetting.saving = true
        RowPhoneSetting.store(full)
        toggle.isEnabled = false
        TabsV2APIService.shared.setShowFullPhone(full) { [weak self] saved, error in
            DispatchQueue.main.async {
                RowPhoneSetting.saving = false
                if let saved, error == nil {
                    RowPhoneSetting.store(saved.showFullPhone)
                    self?.table.reloadData()
                    return
                }
                RowPhoneSetting.store(previous)
                self?.saveFailed(error)
            }
        }
    }

    private func saveFailed(_ error: NSError?) {
        table.reloadData()
        let failure = error ?? NSError.errorWithOwnMessage(message: "settings.v2.overlap.failed".localized(), domain: "RC")
        UIAlertController.errorAlert(parent: self, error: failure)
    }
}

/// Cài đặt › Trang công khai (#1710): "Hiện giá trên trang shop" and, while it is on, "Cách tính giá" (Theo lần / Theo ngày /
/// Theo block ngày). Read from GET /api/users/profile, saved with PUT /api/settings/merchant one key at a time. Every role with a shop
/// reads; only the shop owner changes them, the others see them dimmed. Gói Basic has no web, so this is the only place.
final class PublicPageSettingsViewController: BaseViewControler, UITableViewDataSource, UITableViewDelegate {
    private enum Section { case price, mode }
    private let table = UITableView(frame: .zero, style: .plain)

    private var role: Role? { User.account()?.role }
    /// Until the first read answers: prices on, nothing chosen (what the API answers for a shop that never changed them)
    private var settings: PublicPriceSettings { PublicPriceSetting.cached ?? PublicPriceSettings() }
    private var sections: [Section] { PublicPriceSettingsLogic.showsModeChoice(settings) ? [.price, .mode] : [.price] }
    private var editable: Bool { PublicPriceSettingsLogic.controlEnabled(role: role, saving: PublicPriceSetting.saving) }

    init() {
        super.init(nibName: nil, bundle: nil)
        hidesBottomBarWhenPushed = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = DS.Color.surface
        _ = setupCustomNavigationBar(title: "settings.v2.publicPage".localized(), hideBackButton: false)
        table.dataSource = self
        table.delegate = self
        table.backgroundColor = DS.Color.surface
        table.separatorStyle = .none
        table.rowHeight = UITableViewAutomaticDimension
        table.estimatedRowHeight = 72
        table.sectionHeaderHeight = UITableViewAutomaticDimension
        table.estimatedSectionHeaderHeight = 36
        table.sectionFooterHeight = UITableViewAutomaticDimension
        table.estimatedSectionFooterHeight = 40
        if #available(iOS 15.0, *) { table.sectionHeaderTopPadding = 0 }
        table.register(SettingsV2SwitchCell.self, forCellReuseIdentifier: SettingsV2SwitchCell.reuseId)
        table.register(PublicPriceChoiceCell.self, forCellReuseIdentifier: PublicPriceChoiceCell.reuseId)
        view.addSubview(table)
        table.snp.makeConstraints { make in
            if let navBar = customNavBar { make.top.equalTo(navBar.snp.bottom) } else { make.top.equalTo(view.safeAreaLayoutGuide) }
            make.leading.trailing.equalTo(view.readableColumn())
            make.bottom.equalToSuperview()
        }
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        // The owner may have changed them on the web: show what the shop has now
        PublicPriceSetting.refresh(force: true) { [weak self] _ in self?.reloadIfIdle() }
    }

    private func reloadIfIdle() {
        guard !PublicPriceSetting.saving else { return }
        table.reloadData()
    }

    func numberOfSections(in tableView: UITableView) -> Int { sections.count }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        sections[section] == .price ? 1 : PublicPriceMode.allCases.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        if sections[indexPath.section] == .price {
            let cell = tableView.dequeueReusableCell(withIdentifier: SettingsV2SwitchCell.reuseId, for: indexPath) as! SettingsV2SwitchCell
            cell.configure(title: "settings.v2.publicPage.showPrice.title".localized(),
                           subtitle: "settings.v2.publicPage.showPrice.subtitle".localized(),
                           isOn: settings.showPublicPrice, isEnabled: editable)
            cell.onChange = { [weak self] isOn, toggle in self?.setShowPublicPrice(isOn, toggle: toggle) }
            return cell
        }
        let mode = PublicPriceMode.allCases[indexPath.row]
        let cell = tableView.dequeueReusableCell(withIdentifier: PublicPriceChoiceCell.reuseId, for: indexPath) as! PublicPriceChoiceCell
        switch mode {
        case .perRental:
            cell.configure(title: "settings.v2.publicPage.mode.fixed".localized(),
                           subtitle: "settings.v2.publicPage.mode.fixed.subtitle".localized(),
                           isChosen: settings.mode == mode, isEnabled: editable)
        case .perDay:
            cell.configure(title: "products.price.perDay".localized(),
                           subtitle: "settings.v2.publicPage.mode.daily.subtitle".localized(),
                           isChosen: settings.mode == mode, isEnabled: editable)
        case .block:
            cell.configure(title: "settings.v2.publicPage.mode.block".localized(),
                           subtitle: "settings.v2.publicPage.mode.block.subtitle".localized(),
                           isChosen: settings.mode == mode, isEnabled: editable)
        }
        return cell
    }

    func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? {
        guard sections[section] == .mode else { return nil }
        let label = V2.label("settings.v2.publicPage.mode.header".localized().uppercased(), size: DS.TextSize.pill, weight: .bold,
                             color: DS.Color.textMuted)
        label.accessibilityTraits = UIAccessibilityTraitHeader
        return Self.padded(label, top: 18, bottom: 6)
    }

    func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat {
        sections[section] == .mode ? UITableViewAutomaticDimension : 0
    }

    func tableView(_ tableView: UITableView, viewForFooterInSection section: Int) -> UIView? {
        guard sections[section] == .mode else { return nil }
        let text = PublicPriceSettingsLogic.footerKeys(mode: settings.mode).map { $0.localized() }.joined(separator: "\n")
        let label = V2.label(text, size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
        return Self.padded(label, top: 8, bottom: 16)
    }

    func tableView(_ tableView: UITableView, heightForFooterInSection section: Int) -> CGFloat {
        sections[section] == .mode ? UITableViewAutomaticDimension : 0
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard sections[indexPath.section] == .mode else { return }
        setMode(PublicPriceMode.allCases[indexPath.row])
    }

    private static func padded(_ label: UILabel, top: CGFloat, bottom: CGFloat) -> UIView {
        let box = UIView()
        box.addSubview(label)
        label.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: top, left: DS.Spacing.lg, bottom: bottom, right: DS.Spacing.lg))
        }
        return box
    }

    /// Optimistic: the cached value and the screen change at once; a failed save puts both back and says why
    private func setShowPublicPrice(_ on: Bool, toggle: UISwitch) {
        guard editable else {
            toggle.setOn(!on, animated: true)
            return
        }
        let previous = settings
        var next = previous
        next.showPublicPrice = on
        save(next, previous: previous) { TabsV2APIService.shared.setShowPublicPrice(on, completion: $0) }
    }

    private func setMode(_ mode: PublicPriceMode) {
        guard editable, settings.mode != mode else { return }
        let previous = settings
        var next = previous
        next.mode = mode
        save(next, previous: previous) { TabsV2APIService.shared.setPublicPriceMode(mode, completion: $0) }
    }

    private func save(_ next: PublicPriceSettings, previous: PublicPriceSettings,
                      call: (@escaping (PublicPriceSettings?, NSError?) -> Void) -> Void) {
        PublicPriceSetting.saving = true
        PublicPriceSetting.store(next)
        table.reloadData()
        call { [weak self] saved, error in
            DispatchQueue.main.async {
                PublicPriceSetting.saving = false
                if let saved, error == nil {
                    // An answer without the mode (an API before #1710 never gets here: it refuses the body) keeps the choice
                    PublicPriceSetting.store(PublicPriceSettings(showPublicPrice: saved.showPublicPrice, mode: saved.mode ?? next.mode))
                    self?.table.reloadData()
                    return
                }
                PublicPriceSetting.store(previous)
                self?.table.reloadData()
                let failure = error ?? NSError.errorWithOwnMessage(message: "settings.v2.publicPage.failed".localized(), domain: "RC")
                if let self { UIAlertController.errorAlert(parent: self, error: failure) }
            }
        }
    }
}

/// A "Cách tính giá" row: title, a line under it and a check mark when chosen; dimmed for the other roles
final class PublicPriceChoiceCell: UITableViewCell {
    static let reuseId = "PublicPriceChoiceCell"
    private let titleLabel = V2.label(size: DS.TextSize.body, lines: 0)
    private let subtitleLabel = V2.label(size: DS.TextSize.secondary, color: DS.Color.textMuted, lines: 0)
    private let check = UIImageView(image: DS.symbol("checkmark", DS.Icon.md, weight: .bold))

    override init(style: UITableViewCellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        check.tintColor = DS.Color.primary
        check.contentMode = .center
        check.setContentHuggingPriority(.required, for: .horizontal)
        check.snp.makeConstraints { make in make.width.equalTo(24) }
        let texts = UIStackView(arrangedSubviews: [titleLabel, subtitleLabel])
        texts.axis = .vertical
        texts.spacing = 2
        let row = UIStackView(arrangedSubviews: [texts, check])
        row.spacing = DS.Spacing.md
        row.alignment = .center
        contentView.addSubview(row)
        row.snp.makeConstraints { make in
            make.edges.equalToSuperview().inset(UIEdgeInsets(top: 10, left: DS.Spacing.lg, bottom: 10, right: DS.Spacing.lg))
            make.height.greaterThanOrEqualTo(44)
        }
        let line = V2.divider()
        contentView.addSubview(line)
        line.snp.makeConstraints { make in
            make.leading.equalToSuperview().offset(DS.Spacing.lg)
            make.trailing.bottom.equalToSuperview()
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(title: String, subtitle: String, isChosen: Bool, isEnabled: Bool) {
        titleLabel.text = title
        subtitleLabel.text = subtitle
        check.isHidden = !isChosen
        selectionStyle = isEnabled ? .default : .none
        contentView.alpha = isEnabled ? 1 : 0.5
        isAccessibilityElement = true
        accessibilityLabel = "\(title), \(subtitle)"
        var traits = UIAccessibilityTraitButton
        if isChosen { traits |= UIAccessibilityTraitSelected }
        if !isEnabled { traits |= UIAccessibilityTraitNotEnabled }
        accessibilityTraits = traits
    }
}
