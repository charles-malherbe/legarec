#!/usr/bin/env bash
# Runs the application on an emulator of the runner (.github/workflows/android.yml): its tests, then a picture of the sign-in
# page and of the page shown without a network. Only public pages are read: nobody signs in.
set -euo pipefail
sdk="${ANDROID_HOME:?}"
image='system-images;android-35;google_apis;x86_64'
screens=/tmp/ecrans
app=fr.legarec.espace
outputs=apps/mobile/android/app/build/outputs/apk
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
# The tool that creates the phone and the one that starts it do not look in the same place by themselves.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$screens" "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
sdkmanager --install "$image" emulator platform-tools >/dev/null
echo no | avdmanager create avd --force --name phone --package "$image" --device pixel_6
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >"$screens/emulator.log" 2>&1 &
timeout 180 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'

picture() { adb exec-out screencap -p >"$screens/$1.png"; }

adb install "$outputs/debug/app-debug.apk"
adb install "$outputs/androidTest/debug/app-debug-androidTest.apk"
status=0
adb shell am instrument -w "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee "$screens/tests.txt"
grep -q '^OK (' "$screens/tests.txt" || status=1

adb shell am start -n "$app/.MainActivity"
sleep 20
picture connexion
adb shell am force-stop "$app"
adb shell cmd connectivity airplane-mode enable
# The network takes a moment to go: started before, the application would still receive its page.
for _ in $(seq 1 15); do adb shell ping -c 1 -W 1 1.1.1.1 >/dev/null 2>&1 || break; sleep 1; done
sleep 3
adb shell am start -n "$app/.MainActivity"
sleep 10
picture sans-reseau
adb logcat -d -s AndroidRuntime:E chromium:W >"$screens/journal.txt"
exit "$status"
