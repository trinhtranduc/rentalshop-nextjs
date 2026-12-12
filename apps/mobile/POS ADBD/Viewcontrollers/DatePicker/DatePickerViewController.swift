import UIKit
import FSCalendar

protocol DatePickerViewControllerDelegate: AnyObject {
    func didSelectDate(_ date: Date, sender: DatePickerViewController)
    // Add a new delegate method for date range selection
    func didSelectDateRange(start: Date, end: Date, sender: DatePickerViewController)
}

// Provide default implementation for backward compatibility
extension DatePickerViewControllerDelegate {
    func didSelectDateRange(start: Date, end: Date, sender: DatePickerViewController) {
        // Default empty implementation
    }
}

class DatePickerViewController: UIViewController {
    // MARK: - Properties
    weak var delegate: DatePickerViewControllerDelegate?
    private var selectedDate: Date?
    private var minimumDate: Date?
    private var maximumDate: Date?
    var tag: Int = 0
    
    // Properties for date range selection
    private var firstDate: Date?
    private var lastDate: Date?
    private var datesRange: [Date]?

    /// When true, remaining units are shown; green = still available, red = none left.
    var occupancyColoringEnabled = false
    /// #1767: whether a day of a range may be picked (`PickupDayRule.canPick`). A day it refuses is drawn like a day out of
    /// bounds, shows no stock and does nothing when tapped. nil = every day between the minimum and the maximum.
    var dayAllowed: ((Date) -> Bool)?
    var onVisibleMonthChange: ((Date) -> Void)?
    private var occupancyLoaded = false
    private var availableByDate: [String: Int] = [:]
    private var legendHeightConstraint: NSLayoutConstraint?
    
    // Mode of operation
    enum SelectionMode {
        case single     // Select a single date
        case range      // Select a date range
        case extend     // #696 Gia hạn: the pickup day is fixed, a tap moves the return day past the rented days
    }

    /// #696: shown inside another sheet (Gia hạn), without the header and the Confirm button
    var isEmbedded = false
    /// #696: the new return day (phone-zone midnight, as FSCalendar reports it) after each tap in `.extend`
    var onExtendDayChange: ((Date) -> Void)?
    /// #696: last day already rented; only later days can be picked in `.extend`
    private var rentedEnd: Date?
    
    private var selectionMode: SelectionMode = .single
    
    // MARK: - UI Components
    private lazy var containerView: UIView = {
        let view = UIView()
        view.backgroundColor = .white
        view.layer.cornerRadius = 12
        view.translatesAutoresizingMaskIntoConstraints = false
        return view
    }()
    
    private lazy var headerView: RCSheetHeaderView = {
        let header = RCSheetHeaderView()
        header.title = "Select date".localized()
        return header
    }()

    private lazy var occupancyLegendView: UIView = {
        let view = UIView()
        view.isHidden = true
        view.translatesAutoresizingMaskIntoConstraints = false

        func swatch(_ color: UIColor, _ title: String) -> UIView {
            let row = UIStackView()
            row.axis = .horizontal
            row.spacing = 6
            row.alignment = .center
            let dot = UIView()
            dot.backgroundColor = color
            dot.layer.cornerRadius = 6
            dot.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                dot.widthAnchor.constraint(equalToConstant: 12),
                dot.heightAnchor.constraint(equalToConstant: 12),
            ])
            let label = UILabel()
            label.text = title
            label.font = Utils.regularFont(size: 13)
            label.textColor = .textSecondary
            row.addArrangedSubview(dot)
            row.addArrangedSubview(label)
            return row
        }

        let stack = UIStackView(arrangedSubviews: [
            swatch(.systemGreen, "Remaining qty".localized()),
            swatch(.systemRed, "None left".localized()),
        ])
        stack.axis = .horizontal
        stack.spacing = 16
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.topAnchor.constraint(equalTo: view.topAnchor),
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        return view
    }()

    private lazy var confirmButton: RCPrimaryButton = {
        let button = RCPrimaryButton(title: "Confirm".localized(), backgroundColor: APP_TONE_COLOR)
        button.addTarget(self, action: #selector(confirmTapped), for: .touchUpInside)
        button.isEnabled = false
        button.translatesAutoresizingMaskIntoConstraints = false
        return button
    }()

    private lazy var calendar: FSCalendar = {
        let calendar = FSCalendar()
        calendar.delegate = self
        calendar.dataSource = self
        calendar.appearance.titleDefaultColor = .textPrimary
        calendar.appearance.headerTitleColor = .textPrimary
        calendar.appearance.weekdayTextColor = .textSecondary
        calendar.appearance.todayColor = UIColor.label.withAlphaComponent(0.12)
        calendar.appearance.selectionColor = .label
        calendar.appearance.headerTitleFont = Utils.boldFont(size: 17)
        calendar.appearance.titleFont = Utils.regularFont(size: 15)
        calendar.appearance.subtitleFont = Utils.mediumFont(size: 11)
        calendar.appearance.subtitleDefaultColor = .white
        calendar.appearance.subtitleSelectionColor = .white
        calendar.appearance.subtitleTodayColor = .white
        calendar.appearance.subtitleOffset = CGPoint(x: 0, y: 1)
        calendar.appearance.weekdayFont = Utils.regularFont(size: 14)
        calendar.allowsMultipleSelection = false
        calendar.appearance.selectionColor = .label
        calendar.appearance.titleSelectionColor = .white
        calendar.appearance.titlePlaceholderColor = UIColor.lightGray
        calendar.appearance.titleTodayColor = .textPrimary
        
        calendar.translatesAutoresizingMaskIntoConstraints = false
        return calendar
    }()

    // MARK: - Lifecycle
    override func viewDidLoad() {
        super.viewDidLoad()
        setupUI()
    }
    
    // MARK: - Setup
    private func setupUI() {
        view.backgroundColor = .systemBackground
        if isEmbedded {
            view.backgroundColor = .clear
            view.addSubview(calendar)
            NSLayoutConstraint.activate([
                calendar.topAnchor.constraint(equalTo: view.topAnchor),
                calendar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                calendar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                calendar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            ])
            return
        }

        headerView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(headerView)
        view.addSubview(occupancyLegendView)
        view.addSubview(calendar)
        view.addSubview(confirmButton)

        NSLayoutConstraint.activate([
            headerView.topAnchor.constraint(equalTo: view.topAnchor),
            headerView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            headerView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            headerView.heightAnchor.constraint(equalToConstant: 56),

            occupancyLegendView.topAnchor.constraint(equalTo: headerView.bottomAnchor, constant: 4),
            occupancyLegendView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            occupancyLegendView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),

            calendar.topAnchor.constraint(equalTo: occupancyLegendView.bottomAnchor, constant: 4),
            calendar.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            calendar.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            calendar.bottomAnchor.constraint(equalTo: confirmButton.topAnchor, constant: -16),

            confirmButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            confirmButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            confirmButton.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            confirmButton.heightAnchor.constraint(equalToConstant: 50),
        ])

        let legendHeight = occupancyLegendView.heightAnchor.constraint(equalToConstant: occupancyColoringEnabled ? 20 : 0)
        legendHeight.isActive = true
        legendHeightConstraint = legendHeight
        occupancyLegendView.isHidden = !occupancyColoringEnabled
    }
    
    // MARK: - Public Methods
    func configure(selectedDate: Date?, minimumDate: Date? = nil, maximumDate: Date? = nil) {
        self.selectionMode = .single
        self.calendar.allowsMultipleSelection = false
        
        self.minimumDate = minimumDate
        self.maximumDate = maximumDate
        
        // Reset range selection properties
        self.firstDate = nil
        self.lastDate = nil
        self.datesRange = nil
        
        // Ensure calendar reloads with the new min/max dates before selecting a date
        calendar.reloadData()
        
        // Only select the date if it's within the valid range
        if let date = selectedDate {
            let minDate = self.minimumDate ?? Date()
            let maxDate = self.maximumDate ?? Date().addingTimeInterval(365*24*60*60)
            
            // Check if the date is within bounds
            if date >= minDate && date <= maxDate {
                calendar.select(date)
                self.selectedDate = date
                confirmButton.isEnabled = true
            } else {
                // If date is out of bounds, select the closest valid date
                let validDate = date < minDate ? minDate : maxDate
                calendar.select(validDate)
                self.selectedDate = validDate
                confirmButton.isEnabled = true
            }
        }
    }
    
    // Configure for date range selection
    func configureForDateRange(startDate: Date?, endDate: Date?, minimumDate: Date? = nil, maximumDate: Date? = nil) {
        self.selectionMode = .range
        self.calendar.allowsMultipleSelection = true
        
        self.minimumDate = minimumDate
        self.maximumDate = maximumDate
        
        // Reset range selection properties
        self.firstDate = startDate
        self.lastDate = endDate
        
        // Ensure calendar reloads with the new min/max dates
        calendar.reloadData()
        
        // If we have both start and end dates, select the range
        if let start = startDate, let end = endDate {
            let range = datesRange(from: start, to: end)
            self.datesRange = range
            
            // Select all dates in the range
            for date in range {
                calendar.select(date)
            }
            
            confirmButton.isEnabled = true
        } 
        // If we only have a start date, select it
        else if let start = startDate {
            calendar.select(start)
            self.datesRange = [start]
            confirmButton.isEnabled = true
        }
    }
    
    /// #696 Gia hạn: shade pickup → current return, and the new return day after it. Dates are phone-zone midnights
    /// (`devicePickFromShopDay`), like the cart's range.
    func configureForExtension(pickup: Date, currentReturn: Date, newReturn: Date, maximumDate: Date? = nil) {
        selectionMode = .extend
        calendar.allowsMultipleSelection = true
        let day = Calendar.current
        minimumDate = day.startOfDay(for: pickup)
        self.maximumDate = maximumDate
        firstDate = day.startOfDay(for: pickup)
        rentedEnd = day.startOfDay(for: currentReturn)
        calendar.reloadData()
        selectExtension(to: newReturn)
        calendar.setCurrentPage(newReturn, animated: false)
    }

    private func selectExtension(to date: Date) {
        guard let first = firstDate else { return }
        for d in calendar.selectedDates { calendar.deselect(d) }
        let range = datesRange(from: first, to: date)
        lastDate = range.last
        datesRange = range
        range.forEach { calendar.select($0, scrollToDate: false) }
        calendar.reloadData()
    }

    private func isExtensionDay(_ date: Date) -> Bool {
        guard let rentedEnd else { return false }
        return Calendar.current.startOfDay(for: date) > rentedEnd
    }

    // Helper method to generate a range of dates
    private func datesRange(from: Date, to: Date) -> [Date] {
        // Normalize dates to start of day
        let calendar = Calendar.current
        var tempDate = calendar.startOfDay(for: from)
        let endDate = calendar.startOfDay(for: to)
        
        var dates = [Date]()
        
        while tempDate <= endDate {
            dates.append(tempDate)
            tempDate = calendar.date(byAdding: .day, value: 1, to: tempDate)!
        }
        
        return dates
    }

    func enableOccupancyColoring() {
        occupancyColoringEnabled = true
        occupancyLegendView.isHidden = false
        legendHeightConstraint?.constant = 20
        calendar.appearance.todayColor = .clear
        calendar.appearance.titleTodayColor = .white
        calendar.rowHeight = 48
        if let sheet = sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.selectedDetentIdentifier = .large
        }
        calendar.reloadData()
        onVisibleMonthChange?(calendar.currentPage)
    }

    func setDayAvailability(_ availableByDate: [String: Int]) {
        occupancyLoaded = true
        self.availableByDate = availableByDate
        calendar.reloadData()
    }

    private func isAllowed(_ date: Date) -> Bool {
        guard selectionMode == .range, let dayAllowed else { return true }
        return dayAllowed(date)
    }

    private func remainingQuantity(for date: Date) -> Int? {
        guard occupancyColoringEnabled, occupancyLoaded, isAllowed(date) else { return nil }
        let day = Calendar.current.startOfDay(for: date)
        if let minimumDate, day < Calendar.current.startOfDay(for: minimumDate) {
            return nil
        }
        if let maximumDate, day > Calendar.current.startOfDay(for: maximumDate) {
            return nil
        }
        guard let key = date.dateServerInString() else { return nil }
        return availableByDate[key]
    }

    private func occupancyFillColor(for date: Date) -> UIColor? {
        guard let remaining = remainingQuantity(for: date) else { return nil }
        return remaining > 0
            ? UIColor.systemGreen.withAlphaComponent(0.88)
            : UIColor.systemRed.withAlphaComponent(0.88)
    }
    
    // MARK: - Actions
    @objc private func confirmTapped() {
        switch selectionMode {
        case .single:
            guard let date = selectedDate else { return }
            delegate?.didSelectDate(date, sender: self)
            
        case .extend:
            guard let first = firstDate, let last = lastDate else { return }
            delegate?.didSelectDateRange(start: first, end: last, sender: self)

        case .range:
            guard let first = firstDate, let last = lastDate else {
                // If only first date is selected, treat it as a single date selection
                if let first = firstDate {
                    delegate?.didSelectDate(first, sender: self)
                }
                dismiss(animated: true)
                return
            }
            
            delegate?.didSelectDateRange(start: first, end: last, sender: self)
        }
        
        dismiss(animated: true)
    }
    
    @objc private func backgroundTapped() {
        dismiss(animated: true)
    }
    
    // Add slide to dismiss functionality
    @objc private func handlePanGesture(_ gesture: UIPanGestureRecognizer) {
        let translation = gesture.translation(in: view)
        let isDraggingDown = translation.y > 0
        
        switch gesture.state {
        case .changed:
            if isDraggingDown {
                containerView.transform = CGAffineTransform(translationX: 0, y: translation.y)
            }
        case .ended:
            let velocity = gesture.velocity(in: view)
            if velocity.y >= 1500 || translation.y >= 200 {
                dismiss(animated: true)
            } else {
                UIView.animate(withDuration: 0.3) {
                    self.containerView.transform = .identity
                }
            }
        default:
            break
        }
    }
}

// MARK: - FSCalendarDelegate
extension DatePickerViewController: FSCalendarDelegate {
    func calendar(_ calendar: FSCalendar, didSelect date: Date, at monthPosition: FSCalendarMonthPosition) {
        // Handle month position changes
        if monthPosition == .previous || monthPosition == .next {
            calendar.setCurrentPage(date, animated: true)
        }
        
        switch selectionMode {
        case .single:
            selectedDate = date
            confirmButton.isEnabled = true

        case .extend:
            selectExtension(to: date)
            onExtendDayChange?(date)

        case .range:
            // Nothing selected yet
            if firstDate == nil {
                firstDate = date
                datesRange = [firstDate!]
                confirmButton.isEnabled = true
                return
            }
            
            // First date is selected, but not last date
            if firstDate != nil && lastDate == nil {
                // If selected date is before or equal to first date, replace first date
                if date <= firstDate! {
                    calendar.deselect(firstDate!)
                    firstDate = date
                    datesRange = [firstDate!]
                    return
                }
                
                // Generate the range of dates
                let range = datesRange(from: firstDate!, to: date)
                lastDate = range.last
                
                // Select all dates in the range
                for d in range {
                    calendar.select(d)
                }
                
                datesRange = range
                confirmButton.isEnabled = true
                return
            }
            
            // Both dates are selected, reset selection
            if firstDate != nil && lastDate != nil {
                for d in calendar.selectedDates {
                    calendar.deselect(d)
                }
                
                firstDate = date
                lastDate = nil
                datesRange = [firstDate!]
                calendar.select(date)
                confirmButton.isEnabled = true
            }
        }
    }
    
    /// #696: in `.extend` only a day after the rented days moves the return day; a tap on a shaded later day
    /// shortens the extension to it instead of clearing the range
    func calendar(_ calendar: FSCalendar, shouldSelect date: Date, at monthPosition: FSCalendarMonthPosition) -> Bool {
        if selectionMode == .extend { return isExtensionDay(date) }
        return isAllowed(date) // #1767: a past day other than the edited order's own pickup day
    }

    func calendar(_ calendar: FSCalendar, shouldDeselect date: Date, at monthPosition: FSCalendarMonthPosition) -> Bool {
        // #1767: a refused day inside the chosen range (the edited order's old days) does nothing either; a tap on an
        // allowed day of the range still clears it, as before
        guard selectionMode == .extend else { return isAllowed(date) }
        if isExtensionDay(date) {
            selectExtension(to: date)
            onExtendDayChange?(date)
        }
        return false
    }

    func calendarCurrentPageDidChange(_ calendar: FSCalendar) {
        onVisibleMonthChange?(calendar.currentPage)
    }
    
    func calendar(_ calendar: FSCalendar, didDeselect date: Date, at monthPosition: FSCalendarMonthPosition) {
        if selectionMode == .range {
            // If both dates are selected and user deselects a date, reset the selection
            if firstDate != nil && lastDate != nil {
                for d in calendar.selectedDates {
                    calendar.deselect(d)
                }
                
                firstDate = nil
                lastDate = nil
                datesRange = []
                confirmButton.isEnabled = false
            }
        }
    }
}

// MARK: - FSCalendarDataSource
extension DatePickerViewController: FSCalendarDataSource {
    func minimumDate(for calendar: FSCalendar) -> Date {
        return minimumDate ?? Date()
    }
    
    func maximumDate(for calendar: FSCalendar) -> Date {
        return maximumDate ?? Date().addingTimeInterval(365*24*60*60) // Default 1 year ahead
    }

    func calendar(_ calendar: FSCalendar, subtitleFor date: Date) -> String? {
        guard let remaining = remainingQuantity(for: date) else { return nil }
        return "\(remaining)"
    }
}

// MARK: - FSCalendarDelegateAppearance
extension DatePickerViewController: FSCalendarDelegateAppearance {
    func calendar(_ calendar: FSCalendar, appearance: FSCalendarAppearance, fillDefaultColorFor date: Date) -> UIColor? {
        occupancyFillColor(for: date)
    }

    func calendar(_ calendar: FSCalendar, appearance: FSCalendarAppearance, titleDefaultColorFor date: Date) -> UIColor? {
        if !isAllowed(date) { return appearance.titlePlaceholderColor }
        if occupancyFillColor(for: date) != nil {
            return .white
        }
        return nil
    }

    func calendar(_ calendar: FSCalendar, appearance: FSCalendarAppearance, fillSelectionColorFor date: Date) -> UIColor? {
        if selectionMode == .extend {
            // Pickup black as in the cart, rented days grey, added days light blue, the new return day blue
            if date == lastDate, isExtensionDay(date) { return DS.Color.primary }
            if date == firstDate { return .label }
            return isExtensionDay(date) ? UIColor(hexString: "DBEAFE") : UIColor.label.withAlphaComponent(0.12)
        }
        if selectionMode == .range {
            if date == firstDate || date == lastDate {
                return .label
            } else if datesRange?.contains(date) == true {
                return UIColor.label.withAlphaComponent(0.12)
            }
        }
        if occupancyColoringEnabled {
            return .label
        }
        return nil
    }

    func calendar(_ calendar: FSCalendar, appearance: FSCalendarAppearance, titleSelectionColorFor date: Date) -> UIColor? {
        if selectionMode == .extend {
            if date == firstDate || (date == lastDate && isExtensionDay(date)) { return .white }
            return isExtensionDay(date) ? DS.Color.primary : .textPrimary
        }
        if selectionMode == .range, datesRange?.contains(date) == true,
           date != firstDate, date != lastDate {
            return .textPrimary
        }
        return .white
    }
}

// MARK: - Instance Creation
extension DatePickerViewController {
    static func instance() -> DatePickerViewController {
        let controller = DatePickerViewController()
        
        if let sheet = controller.sheetPresentationController {
            sheet.detents = [.medium()]
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = 16
            sheet.prefersScrollingExpandsWhenScrolledToEdge = false
        }
        
        return controller
    }
} 
