#!/bin/bash
# Install the prebuilt MoodyTiger workspace on a single paired iPhone.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../ios"
fail() { printf '%s\n' "$*" >&2; exit 1; }
workspace=MoodyTiger.xcworkspace
plist=MoodyTiger/Info.plist
entitlements=MoodyTiger/MoodyTiger.entitlements
[[ -d "$workspace" && -f "$plist" && -f "$entitlements" ]] ||
  fail "Generate the MoodyTiger iOS preview and install Pods first."
plutil -lint "$entitlements" >/dev/null
if /usr/libexec/PlistBuddy -c 'Print :aps-environment' "$entitlements" >/dev/null 2>&1; then
  fail "Regenerate iOS with MOODYTIGER_IOS_PERSONAL_TEAM=1 to remove APNs."
fi
export APP_VARIANT=production MOODYTIGER_IOS_PERSONAL_TEAM=1
unset MOODYTIGER_ANDROID_VERSION
MOODYTIGER_IOS_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")"
export MOODYTIGER_IOS_VERSION
if [[ -z "${DEVELOPER_DIR:-}" && -d /Applications/Xcode.app/Contents/Developer ]]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>&1 ||
  fail "Install Xcode and the iOS platform, then complete first launch."
xcodebuild -checkFirstLaunchStatus || fail "Complete Xcode first launch."
command -v node >/dev/null || fail "Node.js is required."
device="$(xcrun xcdevice list --timeout 6 | node -e '
const devices = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const phones = devices.filter(d => d.available && !d.simulator &&
  d.platform === "com.apple.platform.iphoneos" && d.modelCode?.startsWith("iPhone") &&
  (!process.env.IPHONE_UDID || d.identifier === process.env.IPHONE_UDID));
if (phones.length !== 1) {
  console.error("Connect and unlock one trusted iPhone with Developer Mode enabled. If several are connected, set IPHONE_UDID.");
  process.exit(1);
}
process.stdout.write(phones[0].identifier);
')"
[[ "$device" =~ ^[a-fA-F0-9-]+$ ]] || fail "Invalid device identifier."
signing=(CODE_SIGN_STYLE=Automatic)
if [[ -n "${IOS_TEAM_ID:-}" ]]; then
  [[ "$IOS_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || fail "Invalid team ID."
  signing+=("DEVELOPMENT_TEAM=$IOS_TEAM_ID")
elif ! grep -Eq 'DEVELOPMENT_TEAM = "?[A-Z0-9]{10}"?;' MoodyTiger.xcodeproj/project.pbxproj; then
  fail "Select your Personal Team under Signing & Capabilities in Xcode, or set IOS_TEAM_ID."
fi
export COCOAPODS_DISABLE_STATS=1
pod install --deployment
derived="$PWD/build/PersonalTeam"
xcodebuild -workspace "$workspace" -scheme MoodyTiger -configuration Release \
  -sdk iphoneos -destination "id=$device" -derivedDataPath "$derived" \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  "${signing[@]}" build
app="$derived/Build/Products/Release-iphoneos/MoodyTiger.app"
codesign --verify --deep --strict "$app"
[[ -s "$app/main.jsbundle" && -s "$app/embedded.mobileprovision" ]] ||
  fail "Missing offline bundle or provisioning profile."
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
[[ "$bundle_id" == com.moodytiger.agentos.preview* ]] || fail "Unexpected application ID."
xcrun devicectl device install app --device "$device" "$app"
xcrun devicectl device process launch --device "$device" "$bundle_id"
