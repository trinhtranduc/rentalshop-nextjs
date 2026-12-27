//
//  ProductVariantsE2ETests.swift
//  POS ADBDUITests
//
//  #1305 child products (loại) on a visible simulator against the local seeded API. Run with
//  E2E_TEST_CLASS=ProductVariantsE2ETests scripts/mobile-e2e/ios-e2e.sh --lang vi --no-stage (flag `productVariants` on).
//  Methods run in name order and build on each other:
//   test1  create a product with 3 loại, see "3 loại" on the list
//   test2  add a loại to an existing plain product (the product becomes the first loại)
//   test3  cart picker (+ on a main row), adds two loại
//   test4  product detail of a main product: "Sản phẩm con (N)", chooser, calendar
//   test5  the loại screen (name, quantity, barcode, "Giá riêng")
//   test9  flag off run (E2E_FLAG_OFF=1, API started without productVariants): list and form look like before
//

import XCTest

final class ProductVariantsE2ETests: XCTestCase {
    private var app: XCUIApplication!
    private var e2e: E2E!
    private let env = ProcessInfo.processInfo.environment
    private let mainName = "Váy dạ hội loại"

    override func setUpWithError() throws {
        continueAfterFailure = true
        app = XCUIApplication()
        e2e = E2E(test: self, app: app)
        XCTAssertFalse(e2e.email.isEmpty, "E2E_EMAIL is not set")
        try FileManager.default.createDirectory(atPath: e2e.outDir, withIntermediateDirectories: true)
    }

    // MARK: helpers

    private func type(_ text: String, into field: XCUIElement) {
        field.tap()
        if let old = field.value as? String, !old.isEmpty, old != field.placeholderValue {
            field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count))
        }
        field.typeText(text)
    }

    private func search(_ text: String) {
        if !e2e.tabBar.exists { e2e.goBackOnce(); sleep(1) }
        e2e.tapTab(["Home", "Trang chủ"], index: 0)
        let field = e2e.field(["Tìm tên, mã vạch hoặc chụp ảnh", "Search name, barcode or take a photo"])
        XCTAssertTrue(field.waitForExistence(timeout: 10), "Home search field")
        type(text, into: field)
        field.typeText("\n")
        sleep(3)
    }

    private func openAddForm() {
        e2e.tapTab(["Home", "Trang chủ"], index: 0)
        let add = e2e.button(["Add product", "Thêm sản phẩm"])
        XCTAssertTrue(add.waitForExistence(timeout: 10), "Add product")
        add.tap()
        XCTAssertTrue(app.textFields["product.form.name"].waitForExistence(timeout: 8), "form opens")
    }

    private func scrollFormTo(_ id: String) -> Bool {
        let element = app.descendants(matching: .any)[id]
        for _ in 0..<8 where !(element.exists && element.isHittable) { app.swipeUp(); sleep(1) }
        return element.exists && element.isHittable
    }

    private func save() {
        let save = app.buttons["product.form.save"]
        save.tap()
        sleep(5)
    }

    private func alertText() -> String? {
        guard app.alerts.firstMatch.waitForExistence(timeout: 2) else { return nil }
        return app.alerts.firstMatch.staticTexts.allElementsBoundByIndex.map { $0.label }.joined(separator: " | ")
    }

    // MARK: 1 create with three loại

    func test1CreateWithThreeVariants() throws {
        try e2e.requireFlag("productVariants")
        try e2e.start()
        openAddForm()
        type(mainName, into: app.textFields["product.form.name"])
        let perRental = app.textFields["product.form.perRental"]
        if perRental.exists { type("150000", into: perRental) }
        e2e.hideKeyboard()
        e2e.shot("c1-form-before")
        XCTAssertTrue(scrollFormTo("product.form.variants.add"), "+ Thêm loại on a new product")
        e2e.shot("c2-form-variants-button")
        app.buttons["product.form.variants.add"].tap()
        sleep(1)
        // Two rows appear (rule 21); name them, add a third
        let name0 = app.textFields["product.form.variant.name.0"]
        XCTAssertTrue(name0.waitForExistence(timeout: 5), "first loại name field")
        XCTAssertTrue(app.textFields["product.form.variant.name.1"].exists, "second loại name field")
        XCTAssertTrue(app.staticTexts["product.form.quantity.locked"].exists || app.staticTexts["product.form.stock.total"].exists,
                      "main quantity is locked (a sum)")
        XCTAssertFalse(app.staticTexts["product.form.variants.firstNote"].exists, "no 'first loại' note on a new product")
        type("S", into: name0)
        e2e.hideKeyboard()
        type("M", into: app.textFields["product.form.variant.name.1"])
        e2e.hideKeyboard()
        e2e.shot("c3-two-rows")
        XCTAssertTrue(scrollFormTo("product.form.variants.add"))
        app.buttons["product.form.variants.add"].tap()
        sleep(1)
        let name2 = app.textFields["product.form.variant.name.2"]
        XCTAssertTrue(name2.waitForExistence(timeout: 5), "third loại")
        type("L", into: name2)
        e2e.hideKeyboard()
        // quantities: S 2, M 3, L 1 (stepper default 1)
        let more = NSPredicate(format: "label IN %@", ["Thêm 1", "One more"])
        let s0 = app.otherElements["product.form.variant.stepper.0"]
        s0.buttons.matching(more).firstMatch.tap()
        let s1 = app.otherElements["product.form.variant.stepper.1"]
        s1.buttons.matching(more).firstMatch.tap()
        s1.buttons.matching(more).firstMatch.tap()
        sleep(1)
        e2e.shot("c4-three-rows-quantities")
        let locked = app.staticTexts["product.form.quantity.locked"]
        let total = locked.exists ? locked : app.staticTexts["product.form.stock.total"]
        e2e.note("locked total: \(total.label)")
        XCTAssertTrue(total.label.hasSuffix("6"), "2 + 3 + 1 (\(total.label))")
        // a duplicate name is refused with the catalog sentence
        type("s", into: name2)
        e2e.hideKeyboard()
        app.buttons["product.form.save"].tap()
        let dup = alertText()
        e2e.note("duplicate alert: \(dup ?? "none")")
        e2e.shot("c5-duplicate-name")
        XCTAssertNotNil(dup, "a name used twice is refused")
        e2e.dismissAlerts()
        type("L", into: name2)
        e2e.hideKeyboard()
        save()
        if let text = alertText() { e2e.note("alert after save: \(text)"); e2e.shot("c6-save-alert"); e2e.dismissAlerts() }
        e2e.shot("c7-after-save")
        search("Váy dạ hội")
        e2e.shot("c8-list-main-row")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '3 loại'")).firstMatch.waitForExistence(timeout: 5),
                      "row shows '3 loại'")
    }

    // MARK: 2 add a loại to an existing plain product

    func test2AddVariantToExistingProduct() throws {
        try e2e.requireFlag("productVariants")
        try e2e.start()
        guard e2e.openProduct(named: env["E2E_PLAIN_PRODUCT"] ?? "Product 4 -") else { return XCTFail("plain product not found") }
        e2e.shot("a1-plain-detail")
        let edit = e2e.button(["Edit product", "Sửa sản phẩm", "Edit", "Sửa"])
        XCTAssertTrue(edit.waitForExistence(timeout: 5)); edit.tap(); sleep(2)
        XCTAssertTrue(scrollFormTo("product.form.variants.add"), "+ Thêm loại on an existing product")
        e2e.shot("a2-form-before-add")
        app.buttons["product.form.variants.add"].tap()
        sleep(1)
        XCTAssertTrue(app.staticTexts["product.form.variants.firstNote"].waitForExistence(timeout: 4), "note: first loại = the product you have")
        e2e.shot("a3-two-rows-first-note")
        // the existing product is the first loại: it needs a name too
        let first = app.textFields["product.form.variant.name.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 3), "first loại is named on the form")
        type("Bản gốc", into: first)
        e2e.hideKeyboard()
        type("Bản mới", into: app.textFields["product.form.variant.name.1"])
        e2e.hideKeyboard()
        e2e.shot("a4-named")
        save()
        if let text = alertText() { e2e.note("alert after save: \(text)"); e2e.shot("a5-alert"); e2e.dismissAlerts() }
        e2e.shot("a6-after-save")
        search(env["E2E_PLAIN_PRODUCT"] ?? "Product 4 -")
        e2e.shot("a7-list-after")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '2 loại'")).firstMatch.waitForExistence(timeout: 5),
                      "row shows '2 loại'")
    }

    // MARK: 3 cart picker

    func test3CartPicker() throws {
        try e2e.requireFlag("productVariants")
        try e2e.start()
        search("Váy dạ hội")
        e2e.shot("p1-list")
        let plus = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Thêm' AND label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(plus.waitForExistence(timeout: 8), "+ on the main row")
        plus.tap()
        XCTAssertTrue(app.otherElements["variant.picker"].waitForExistence(timeout: 5), "Chọn loại sheet")
        sleep(2)
        e2e.shot("p2-picker")
        let moreFirst = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'variant.picker.stepper.'")).element(boundBy: 0)
        XCTAssertTrue(moreFirst.exists, "a stepper per loại")
        let more = NSPredicate(format: "label IN %@", ["Thêm 1", "One more"])
        moreFirst.buttons.matching(more).firstMatch.tap()
        moreFirst.buttons.matching(more).firstMatch.tap()
        app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'variant.picker.stepper.'")).element(boundBy: 1)
            .buttons.matching(more).firstMatch.tap()
        sleep(1)
        e2e.shot("p3-picker-chosen")
        let add = app.buttons["variant.picker.add"]
        e2e.note("picker button: \(add.label)")
        XCTAssertTrue(add.label.contains("3"), "button counts the items")
        add.tap()
        sleep(2)
        e2e.shot("p4-after-add")
        // the row now shows how many are in the cart
        e2e.note("texts after add: \(e2e.screenTexts().prefix(14))")
        e2e.emptyCart()
    }

    // MARK: 4 detail of a main product

    func test4MainDetail() throws {
        try e2e.requireFlag("productVariants")
        try e2e.start()
        search("Váy dạ hội")
        let row = app.cells.containing(NSPredicate(format: "label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        e2e.tapRow(row)
        sleep(3)
        e2e.shot("d1-detail-top")
        XCTAssertTrue(app.staticTexts["product.detail.variants.title"].waitForExistence(timeout: 5) || scrollFormTo("product.detail.variants.title"),
                      "'Sản phẩm con (3)' on the detail")
        e2e.shot("d2-detail-variants")
        app.swipeDown(); app.swipeDown()
        let chooser = app.scrollViews["product.detail.chooser"]
        e2e.note("chooser exists: \(chooser.exists)")
        let second = app.buttons["product.detail.chooser.1"]
        if second.waitForExistence(timeout: 3) { second.tap(); sleep(2); e2e.shot("d3-chooser-variant") }
        let calendar = app.descendants(matching: .any)["product.detail.calendar"]
        if scrollFormTo("product.detail.calendar") { e2e.shot("d4-calendar-tile"); calendar.tap(); sleep(3); e2e.shot("d5-calendar-open") }
    }

    // MARK: 5 loại screen

    func test5VariantScreen() throws {
        try e2e.requireFlag("productVariants")
        try e2e.start()
        search("Váy dạ hội")
        let row = app.cells.containing(NSPredicate(format: "label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8)); e2e.tapRow(row); sleep(3)
        let edit = e2e.button(["Edit product", "Sửa sản phẩm", "Edit", "Sửa"])
        XCTAssertTrue(edit.waitForExistence(timeout: 5)); edit.tap(); sleep(2)
        XCTAssertTrue(scrollFormTo("product.form.variants.add"))
        e2e.shot("v1-main-form")
        let open = app.buttons["product.form.variant.open.1"]
        XCTAssertTrue(open.waitForExistence(timeout: 4), "› on a saved loại")
        open.tap()
        XCTAssertTrue(app.otherElements["variant.screen"].waitForExistence(timeout: 5), "loại screen")
        sleep(1)
        e2e.shot("v2-variant-screen")
        let barcode = app.textFields["variant.screen.barcode"]
        if barcode.exists { type("VAR-M-001", into: barcode); e2e.hideKeyboard() }
        let own = app.switches["variant.screen.ownPrice"]
        XCTAssertTrue(own.waitForExistence(timeout: 3), "Giá riêng switch (owner)")
        own.tap()
        sleep(1)
        let perRental = app.textFields["variant.screen.perRental"]
        XCTAssertTrue(perRental.waitForExistence(timeout: 3), "price fields appear")
        type("90000", into: perRental)
        e2e.hideKeyboard()
        e2e.shot("v3-own-price-on")
        app.buttons["variant.screen.done"].tap()
        sleep(1)
        e2e.shot("v4-back-on-form")
        save()
        if let text = alertText() { e2e.note("alert after save: \(text)"); e2e.shot("v5-alert"); e2e.dismissAlerts() }
        e2e.shot("v6-after-save")
    }

    // MARK: 6 inventory role (--account inventory): the loại screen follows the form's price fields

    func test6InventoryHasNoOwnPrice() throws {
        try e2e.requireFlag("productVariants")
        try e2e.requireRole("inventory")
        try e2e.start()
        search("Váy dạ hội")
        let row = app.cells.containing(NSPredicate(format: "label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8)); e2e.tapRow(row); sleep(3)
        e2e.shot("r1-detail-inventory")
        let edit = e2e.button(["Edit product", "Sửa sản phẩm", "Edit", "Sửa"])
        XCTAssertTrue(edit.waitForExistence(timeout: 5)); edit.tap(); sleep(2)
        let formHasPrices = app.textFields["product.form.perRental"].exists
        XCTAssertTrue(scrollFormTo("product.form.variants.add"))
        e2e.shot("r2-form-inventory")
        let open = app.buttons["product.form.variant.open.1"]
        XCTAssertTrue(open.waitForExistence(timeout: 4)); open.tap()
        XCTAssertTrue(app.otherElements["variant.screen"].waitForExistence(timeout: 5))
        sleep(1)
        // OUTLET_STAFF never reaches the form; the loại screen follows the form: Giá riêng only where the form shows prices
        e2e.note("form shows prices: \(formHasPrices)")
        XCTAssertEqual(app.switches["variant.screen.ownPrice"].exists, formHasPrices, "Giá riêng follows the form's price fields")
        e2e.shot("r3-variant-screen-inventory")
    }

    // MARK: 7 edit the main product (shared part) and delete a loại

    func test7EditMainAndDeleteVariant() throws {
        try e2e.requireFlag("productVariants")
        try e2e.requireRole("merchant")
        try e2e.start()
        search("Váy dạ hội")
        let row = app.cells.containing(NSPredicate(format: "label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8)); e2e.tapRow(row); sleep(3)
        let edit = e2e.button(["Edit product", "Sửa sản phẩm", "Edit", "Sửa"])
        XCTAssertTrue(edit.waitForExistence(timeout: 5)); edit.tap(); sleep(2)
        let name = app.textFields["product.form.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        e2e.note("main name on form: \(name.value as? String ?? "?")")
        type("Váy dạ hội xanh", into: name)
        let perRental = app.textFields["product.form.perRental"]
        if perRental.exists { type("160000", into: perRental) }
        e2e.hideKeyboard()
        e2e.shot("m1-main-form-edited")
        XCTAssertTrue(scrollFormTo("product.form.variant.open.2"), "› on the third loại")
        app.buttons["product.form.variant.open.2"].tap()
        XCTAssertTrue(app.otherElements["variant.screen"].waitForExistence(timeout: 5))
        let delete = app.buttons["variant.screen.delete"]
        XCTAssertTrue(delete.waitForExistence(timeout: 3), "Xoá loại")
        delete.tap()
        sleep(1)
        e2e.shot("m2-delete-confirm")
        let confirm = app.alerts.firstMatch.buttons["Xoá loại"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 3), "confirm alert")
        confirm.tap()
        sleep(4)
        e2e.shot("m3-after-delete")
        if let text = alertText() { e2e.note("alert: \(text)"); e2e.dismissAlerts() }
        search("Váy dạ hội")
        e2e.shot("m4-list-after")
    }

    // MARK: 8 save the shared part of a main product (name, price)

    func test8SaveMainSharedPart() throws {
        try e2e.requireFlag("productVariants")
        try e2e.requireRole("merchant")
        try e2e.start()
        search("Váy dạ hội")
        let row = app.cells.containing(NSPredicate(format: "label CONTAINS 'Váy dạ hội'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8)); e2e.tapRow(row); sleep(3)
        let edit = e2e.button(["Edit product", "Sửa sản phẩm", "Edit", "Sửa"])
        XCTAssertTrue(edit.waitForExistence(timeout: 5)); edit.tap(); sleep(2)
        type("Váy dạ hội xanh", into: app.textFields["product.form.name"])
        type("160000", into: app.textFields["product.form.perRental"])
        e2e.hideKeyboard()
        save()
        if let text = alertText() { e2e.note("alert: \(text)"); e2e.shot("g1-alert"); e2e.dismissAlerts() }
        e2e.shot("g2-after-save")
        search("Váy dạ hội xanh")
        e2e.shot("g3-list-renamed")
        XCTAssertTrue(app.staticTexts["Váy dạ hội xanh"].waitForExistence(timeout: 5), "renamed main product")
    }

    // MARK: 9 flag off

    func test9FlagOff() throws {
        try XCTSkipUnless(env["E2E_FLAG_OFF"] == "1", "run with the API started without productVariants and E2E_FLAG_OFF=1")
        try e2e.start()
        search("Váy dạ hội")
        e2e.shot("o1-list-flag-off")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label MATCHES '.*[0-9]+ loại.*'")).firstMatch.exists, "no 'N loại' with the flag off")
        openAddForm()
        XCTAssertFalse(app.buttons["product.form.variants.add"].exists, "no + Thêm loại with the flag off")
        for _ in 0..<4 { app.swipeUp() }
        sleep(1)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label ==[c] 'Sản phẩm con'")).firstMatch.exists, "no Sản phẩm con block")
        e2e.shot("o2-form-flag-off")
    }
}
