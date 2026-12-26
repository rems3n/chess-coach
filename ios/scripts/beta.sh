#!/usr/bin/env bash
# Runs only in a clean, protected macOS runner after simulator validation.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}" "${ASC_PRIVATE_KEY:?}" "${APPLE_TEAM_ID:?}"
: "${IOS_CERTIFICATE_P12:?}" "${IOS_CERTIFICATE_PASSWORD:?}" "${IOS_PROFILE:?}"
: "${GITHUB_RUN_NUMBER:?}" "${RUNNER_TEMP:?}"
umask 077
work=$(mktemp -d "$RUNNER_TEMP/coach.XXXXXX")
keychain="$work/signer.keychain-db"
password=$(openssl rand -hex 24)
profile=""
cleanup() {
  security delete-keychain "$keychain" 2>/dev/null || true
  if [[ -n "$profile" ]]; then rm -f "$profile"; fi
  rm -rf "$work"
}
trap cleanup EXIT
printf %s "$IOS_PROFILE" | base64 -D >"$work/coach.mobileprovision"
security cms -D -i "$work/coach.mobileprovision" >"$work/profile.plist"
uuid=$(/usr/libexec/PlistBuddy -c 'Print :UUID' "$work/profile.plist")
profile_name=$(/usr/libexec/PlistBuddy -c 'Print :Name' "$work/profile.plist")
bundle=$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$work/profile.plist")
[[ "$bundle" == "$APPLE_TEAM_ID.com.gustygroup.chesscoach" ]] || { echo 'Provisioning profile does not match Chess Coach'; exit 1; }
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
profile="$profiles/$uuid.mobileprovision"
cp "$work/coach.mobileprovision" "$profile"
printf %s "$IOS_CERTIFICATE_P12" | base64 -D >"$work/distribution.p12"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$work/distribution.p12" -k "$keychain" -P "$IOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
api="$work/AuthKey_$ASC_KEY_ID.p8"
if [[ "$ASC_PRIVATE_KEY" == *"BEGIN PRIVATE KEY"* ]]; then printf '%s\n' "$ASC_PRIVATE_KEY" >"$api"; else printf %s "$ASC_PRIVATE_KEY" | base64 -D >"$api"; fi
unset IOS_CERTIFICATE_P12 IOS_CERTIFICATE_PASSWORD IOS_PROFILE ASC_PRIVATE_KEY
xcodebuild archive -project ios/ChessCoach.xcodeproj -scheme ChessCoach -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$work/Coach.xcarchive" \
  TARGETED_DEVICE_FAMILY=1 CURRENT_PROJECT_VERSION="$GITHUB_RUN_NUMBER.$GITHUB_RUN_ATTEMPT" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Distribution" PROVISIONING_PROFILE_SPECIFIER="$profile_name"
info="$work/Coach.xcarchive/Products/Applications/ChessCoach.app/Info.plist"
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$info")" == "com.gustygroup.chesscoach" ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print :ITSAppUsesNonExemptEncryption' "$info")" == "false" ]] || {
  echo 'Check the approved export compliance setting in the signed app'; exit 1;
}
python3 - "$work/export.plist" "$APPLE_TEAM_ID" "$uuid" "$info" <<'PY'
import sys,plistlib
path,team,profile,info=sys.argv[1:]
with open(info, 'rb') as f:
    app = plistlib.load(f)
if app.get('UIDeviceFamily') != [1]:
    raise SystemExit('Expected an iPhone-only archive')
print('Verified iPhone archive', app['CFBundleShortVersionString'], app['CFBundleVersion'])
with open(path,'wb') as f:
    plistlib.dump(dict(method='app-store-connect',destination='upload',teamID=team,
      signingStyle='manual',signingCertificate='Apple Distribution',manageAppVersionAndBuildNumber=False,
      provisioningProfiles={'com.gustygroup.chesscoach':profile}),f)
PY
xcodebuild -exportArchive -archivePath "$work/Coach.xcarchive" -exportPath "$work/export" \
  -exportOptionsPlist "$work/export.plist" -authenticationKeyPath "$api" \
  -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID"
