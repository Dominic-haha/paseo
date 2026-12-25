#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
dest="$HOME/Applications/MT Relay Connect.app"
if [[ -e "$dest" || -L "$dest" ]]; then
  echo "Already installed at $dest" >&2
  exit 1
fi
mkdir -p "$HOME/Applications"
stage=$(mktemp -d "$HOME/Applications/.mt-relay-connect.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
bundle="$stage/MT Relay Connect.app"
mkdir -p "$bundle/Contents/MacOS"
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>Connect</string>
  <key>CFBundleIdentifier</key><string>com.moodytiger.mtrelay.connect</string>
  <key>CFBundleName</key><string>MT Relay Connect</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
xcrun swiftc -O main.swift -o "$bundle/Contents/MacOS/Connect"
codesign --sign - "$bundle"
codesign --verify --strict "$bundle"
"$bundle/Contents/MacOS/Connect" --check
mv "$bundle" "$dest"
