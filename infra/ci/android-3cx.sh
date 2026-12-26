#!/usr/bin/env bash
# Builds what stands for 3CX on the emulator of the runner: an application with its identifier, which takes a number and shows
# it, and does nothing else. The real one asks for an account. Usage: infra/ci/android-3cx.sh <application.apk>
set -euo pipefail
sdk="${ANDROID_HOME:?}"
tools="$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)"
platform="$(ls -d "$sdk"/platforms/android-*/android.jar | sort -V | tail -1)"
work="$(mktemp -d)"
mkdir -p "$work/src" "$work/classes"
cat >"$work/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.tcx.sipphone14">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />
  <application android:label="3CX (essai)">
    <activity android:name=".Dial" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.DIAL" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:scheme="tel" />
      </intent-filter>
    </activity>
  </application>
</manifest>
XML
cat >"$work/src/Dial.java" <<'JAVA'
package com.tcx.sipphone14;

public class Dial extends android.app.Activity {
  @Override
  protected void onCreate(android.os.Bundle state) {
    super.onCreate(state);
    android.widget.TextView text = new android.widget.TextView(this);
    text.setPadding(60, 400, 60, 60);
    text.setTextSize(24);
    text.setText("Essai de 3CX, reçu : " + getIntent().getDataString());
    setContentView(text);
  }
}
JAVA
javac -encoding UTF-8 -source 11 -target 11 -classpath "$platform" -d "$work/classes" "$work/src/Dial.java"
"$tools/d8" --min-api 26 --lib "$platform" --output "$work" "$work/classes/com/tcx/sipphone14/Dial.class"
"$tools/aapt2" link -I "$platform" --manifest "$work/AndroidManifest.xml" -o "$work/bare.apk"
(cd "$work" && zip -q bare.apk classes.dex)
"$tools/zipalign" -f 4 "$work/bare.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/essai.jks" -storepass essai-3cx -alias essai -keyalg RSA -dname 'CN=Essai' >/dev/null 2>&1
"$tools/apksigner" sign --ks "$work/essai.jks" --ks-pass pass:essai-3cx --out "$1" "$work/aligned.apk"
