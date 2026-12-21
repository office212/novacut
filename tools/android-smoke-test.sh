#!/usr/bin/env bash
# Installs each APK in the given folder on a running emulator, launches it, and fails
# if the app crashes or is not running after a few seconds. Saves a screenshot per app.
# Usage: bash tools/android-smoke-test.sh <folder-with-apks>
set -u
dir="$1"
status=0
adb wait-for-device
AAPT2="$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)aapt2"
for apk in "$dir"/*.apk; do
  name=$(basename "$apk" .apk)
  pkg=$("$AAPT2" dump badging "$apk" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
  echo "::group::$name ($pkg)"
  adb install -r -g "$apk" || { echo "::error::$name failed to install"; status=1; echo "::endgroup::"; continue; }
  adb logcat -c
  adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 > /dev/null
  sleep 12
  adb exec-out screencap -p > "$dir/$name.png"
  adb logcat -d > "$dir/$name.log"
  if grep -q "FATAL EXCEPTION" "$dir/$name.log" || ! adb shell pidof "$pkg" > /dev/null; then
    echo "::error::$name crashed or is not running"
    grep -A 25 "FATAL EXCEPTION" "$dir/$name.log" | head -40
    status=1
  else
    echo "$name is running"
  fi
  adb shell am force-stop "$pkg"
  echo "::endgroup::"
done
exit $status
