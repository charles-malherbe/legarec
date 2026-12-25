#!/usr/bin/env bash
# Opens the application out of its disk image, as a colleague does, and keeps a picture of the screen. Nobody is signed in.
set -euo pipefail
mkdir -p ecrans
image=$(ls apps/desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg)
volume=$(hdiutil attach -nobrowse "$image" | grep -o '/Volumes/.*' | tail -1)
cp -R "$volume/Legarec.app" /Applications/
hdiutil detach "$volume" >/dev/null
codesign --verify --deep --strict /Applications/Legarec.app
lipo -archs "/Applications/Legarec.app/Contents/MacOS/"* | grep -q 'x86_64.*arm64\|arm64.*x86_64'
open /Applications/Legarec.app
sleep 25
# The picture is refused where nobody has allowed it: it is a help, not the check.
screencapture -x ecrans/mac.png || echo 'No picture of the screen here'
# A legarec:// link is given to the copy already open.
plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw /Applications/Legarec.app/Contents/Info.plist | grep -qx legarec
open legarec://relances
sleep 5
[ "$(pgrep -f /Applications/Legarec.app/Contents/MacOS/ | wc -l)" -eq 1 ] || { echo 'A link opened a second copy, or closed the first one'; exit 1; }
pgrep -f /Applications/Legarec.app/Contents/MacOS/ >/dev/null || { echo 'The application closed by itself'; exit 1; }
pkill -f /Applications/Legarec.app/Contents/MacOS/
