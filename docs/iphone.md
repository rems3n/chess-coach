# Chess Coach for iPhone

The SwiftUI app targets iPhone on iOS 17 or later. It uses the production Chess Coach service. Internet access is required. The board, clocks, tap and drag moves, promotion picker, chat, controls, tab bar and share sheet use native views. Today, Review, Train, Progress, account screens and the new game form use a persistent WKWebView. A signed-in account uses the same saved progress as the website. Guest play stays on the device. Wait for sync before switching devices. Concurrent edits are not merged.

## Build on a Mac

Install Xcode with an iPhone simulator, Node 22, XcodeGen and Stockfish. From the repository root run

```sh
brew install xcodegen stockfish
bash ios/scripts/prepare.sh
open ios/ChessCoach.xcodeproj
```

Select the ChessCoach scheme and an iPhone simulator. For a physical iPhone select your Apple development team under Signing & Capabilities. Production builds connect only to the Railway origin in Session.swift. The simulator in Debug can run against the local server by passing the launch argument `--local-test`. No host override exists in Release.

For the automated tests run

```sh
npx playwright install chromium
bash ios/scripts/test.sh
```

The script starts its own disposable guest server on port 3000. Leave the port free and DATABASE_URL unset. It decodes the actual browser-generated session in Swift and runs a UI test on the simulator. The simulator ZIP under ios/build can be used with Simulator on a Mac. It cannot be installed on a physical iPhone.

## One change path

| Change | Delivery |
| --- | --- |
| Engine, chat, coaching, analysis or account logic | Update lib or server.mjs. Railway deploys main. Both clients use the same service on the next request. |
| Game rules, client decisions, settings, lessons or shared screens | Update public. A fresh session loads the deployed version. An active game is never automatically reloaded mid-move. |
| Native UI or bridge contract | Update ios and the iPhone contract tests. GitHub Actions builds and tests the simulator. A signed build is required for new native code. |
| Board artwork and app icon | The build renders the web knight mark and Chessground Cburnett pieces from the locked dependencies. |

The JavaScript session owns the game. Swift sends versioned actions tied to the current game revision. The shared client validates legal moves and rejects assistance during silent matches. The app receives only display information and never reads account cookies. Keep version 1 backward-compatible for installed clients. For incompatible changes serve both interfaces until old builds have been retired.

## TestFlight setup

Use the bundle ID `com.gustygroup.chesscoach` for the Apple app record and App Store distribution profile. The GitHub Actions environment `ios-beta` should restrict deployments to main. Add the following as environment secrets through GitHub. Never commit or paste signing keys into chat.

| Name | Value |
| --- | --- |
| APPLE_TEAM_ID | Apple Developer team ID |
| ASC_ISSUER_ID, ASC_KEY_ID | App Store Connect API issuer and key IDs |
| ASC_PRIVATE_KEY | Corresponding .p8 private key, raw PEM or base64 |
| IOS_CERTIFICATE_P12 | Base64 Apple Distribution certificate and private key |
| IOS_CERTIFICATE_PASSWORD | Password for that .p12 |
| IOS_PROFILE | Base64 App Store provisioning profile specific to Chess Coach |

Run **Chess Coach iPhone** on main with the TestFlight input enabled for an initial upload. Set the repository Actions variable `IOS_AUTO_TESTFLIGHT` to `true` to upload after validation on subsequent main pushes. The variable is read before the environment job starts. Pull requests and feature branches never receive signing secrets. Upload does not release to the App Store or invite testers. Check build processing in App Store Connect.

A web deployment and an iOS upload are separate jobs. Check the Railway deployment and the iPhone workflow independently. Revert a shared change through Git to roll back the website and shared logic. Use a new build for Swift fixes.
