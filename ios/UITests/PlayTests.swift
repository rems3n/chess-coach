import XCTest

final class PlayTests: XCTestCase {
    @MainActor func testSharedSession() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--local-test"]
        app.launch()
        let play = app.buttons["tab-play"]
        XCTAssertTrue(play.waitForExistence(timeout: 35))
        play.tap()
        let settings = app.buttons["coach-settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        settings.tap()
        app.buttons["mode-every"].tap()
        app.buttons["Done"].tap()
        let start = app.buttons["square-e2"]
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        start.tap()
        app.buttons["square-e4"].tap()
        let first = app.staticTexts["1. e4"]
        XCTAssertTrue(first.waitForExistence(timeout: 35))
        let input = app.textFields["coach-input"].firstMatch
        let editor = input.exists ? input : app.textViews["coach-input"].firstMatch
        editor.tap()
        editor.typeText("Why my last move?")
        app.buttons["Send question"].tap()
        let answer = app.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] %@", "reasonable")).firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 40))
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "Play and coach"
        attachment.lifetime = .keepAlways
        add(attachment)
        app.buttons["Undo move"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format:"label CONTAINS %@", "was rewound")).firstMatch.waitForExistence(timeout: 8))
        app.buttons["tab-train"].tap()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 10))
    }
}
