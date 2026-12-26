import XCTest

final class PlayTests: XCTestCase {
    @MainActor func testSharedSession() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--local-test"]
        app.launch()
        let play = app.buttons["tab-play"]
        if !play.waitForExistence(timeout: 60) {
            let reconnect = app.buttons["Try again"]
            if reconnect.exists { reconnect.tap() }
            XCTAssertTrue(play.waitForExistence(timeout: 60))
        }
        play.tap()
        let settings = app.buttons["coach-settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 30))
        settings.tap()
        app.buttons["mode-every"].tap()
        app.buttons["Done"].tap()
        let start = app.buttons["square-e2"]
        XCTAssertTrue(start.waitForExistence(timeout: 20))
        start.tap()
        app.buttons["square-e4"].tap()
        // Scope this to native chat. The underlying session also renders the move.
        let moveLabels = app.staticTexts.matching(identifier: "coach-move-1. e4")
        let first = moveLabels.firstMatch
        if !first.waitForExistence(timeout: 30) {
            let retry = app.buttons["Retry opponent move"]
            if retry.exists { retry.tap() }
            XCTAssertTrue(first.waitForExistence(timeout: 60))
        }
        XCTAssertEqual(moveLabels.count, 1)
        XCTAssertEqual(first.label, "1. e4")
        let input = app.textFields["coach-input"].firstMatch
        let editor = input.exists ? input : app.textViews["coach-input"].firstMatch
        editor.tap()
        editor.typeText("Why my last move?")
        app.buttons["Send question"].tap()
        let answer = app.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] %@", "reasonable")).firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 65))
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "Play and coach"
        attachment.lifetime = .keepAlways
        add(attachment)
        app.buttons["Undo move"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format:"label CONTAINS %@", "was rewound")).firstMatch.waitForExistence(timeout: 30))
        app.buttons["tab-train"].tap()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 30))
    }
}
