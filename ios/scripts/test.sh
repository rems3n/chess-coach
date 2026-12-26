#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p ios/build
export STOCKFISH_PATH="${STOCKFISH_PATH:-$(command -v stockfish)}"
export SWIFT_SAMPLE="$PWD/ios/build/session.json"
if [[ "${USE_BRIDGE_SAMPLE:-0}" == 1 ]]; then
  test -s "$SWIFT_SAMPLE"
else
  npx playwright test tests/iphone.spec.js --workers=1
fi
swiftc ios/App/SessionState.swift ios/Tests/main.swift -o ios/build/state-test
ios/build/state-test "$SWIFT_SAMPLE"
# Exercise the real SwiftUI controls against this checkout, not a live account.
node server.mjs >ios/build/server.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for i in {1..60}; do
  if curl -fsS http://127.0.0.1:3000/health 2>/dev/null | grep -q '"engine":true'; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:3000/health | grep -q '"engine":true'
device=$(xcrun simctl list devices available -j | python3 -c '
import sys,json
devices=json.load(sys.stdin)["devices"]
phones=[d for k,v in devices.items() if ".iOS-" in k for d in v if d["name"].startswith("iPhone")]
print(next((d for d in phones if d["name"] in ("iPhone 16e","iPhone 17e","iPhone SE (3rd generation)")),phones[0])["udid"])')
# Finish compiling before simulator startup to avoid contention on small runners.
build=(-project ios/ChessCoach.xcodeproj -scheme ChessCoach
       -destination "platform=iOS Simulator,id=$device" -derivedDataPath ios/build/Derived)
xcodebuild build-for-testing "${build[@]}" -jobs 2
xcrun simctl bootstatus "$device" -b
xcodebuild test-without-building "${build[@]}" -parallel-testing-enabled NO \
  -resultBundlePath "ios/build/Tests-$RANDOM.xcresult" \
  -retry-tests-on-failure -test-iterations 2
ditto -c -k --keepParent ios/build/Derived/Build/Products/Debug-iphonesimulator/ChessCoach.app ios/build/ChessCoach-Simulator.zip
