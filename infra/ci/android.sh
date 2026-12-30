#!/usr/bin/env bash
# Runs the application on an emulator of the runner (.github/workflows/android.yml) and walks through it, or measures it.
# Usage: infra/ci/android.sh demo|real <application.apk>
#        infra/ci/android.sh mesures <application.apk> [<the one before.apk>]
set -euo pipefail
kind="$1"
apk="$2"
sdk="${ANDROID_HOME:?}"
image='system-images;android-35;google_apis;x86_64'
screens=/tmp/ecrans
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
# The tool that creates the phone and the one that starts it do not look in the same place by themselves.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$screens" "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
sdkmanager --install "$image" emulator platform-tools >/dev/null
echo no | avdmanager create avd --force --name phone --package "$image" --device pixel_6
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back emulated >"$screens/emulator.log" 2>&1 &
timeout 180 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
# Without animations a screen is still as soon as it is drawn, and can be read.
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global "$scale" 0; done
if [ "$kind" = mesures ]; then
  # The processor time of an application is read by the administrator of the phone alone.
  adb root && adb wait-for-device
  exec node infra/ci/android-mesures.mjs "${@:2}"
fi
adb install "$apk"
# Installed on the way: the walk begins on a phone without 3CX.
[ "$kind" = demo ] && infra/ci/android-3cx.sh /tmp/3cx.apk
status=0
node infra/ci/android-parcours.mjs "$kind" "$screens" | tee "$screens/$kind-parcours.txt" || status=1
adb logcat -d -s AndroidRuntime:E ReactNativeJS:V System.err:W >"$screens/$kind-journal.txt"
exit "$status"
