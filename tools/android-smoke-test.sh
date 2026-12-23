#!/usr/bin/env bash
# Installs each APK in the given folder on a running emulator, launches it, and fails
# if the app crashes or is not running after a few seconds. Saves a screenshot per app.
# Usage: bash tools/android-smoke-test.sh <folder-with-apks>
set -u
dir="$1"
status=0
adb wait-for-device
# Wait until Android has fully booted and settled before launching anything.
for _ in $(seq 1 60); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
sleep 15
# "Pixel Launcher isn't responding" and the like would cover the app being checked.
# The same problem in NovaCut itself is found in the log below.
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null
AAPT2="$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)aapt2"
for apk in "$dir"/*.apk; do
  name=$(basename "$apk" .apk)
  pkg=$("$AAPT2" dump badging "$apk" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
  echo "::group::$name ($pkg)"
  adb install -r -g "$apk" || { echo "::error::$name failed to install"; status=1; echo "::endgroup::"; continue; }
  # Launch; retry only when the emulator itself failed to start the process
  # (e.g. "Zygote fork() failed"), never when the app threw an exception.
  for attempt in 1 2 3; do
    adb logcat -c
    launched=$(date +%s)
    adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 > /dev/null
    sleep 12
    adb logcat -d > "$dir/$name.log"
    if grep -q "FATAL EXCEPTION" "$dir/$name.log" || adb shell pidof "$pkg" > /dev/null; then
      break
    fi
    if grep -q "Failure starting process $pkg" "$dir/$name.log"; then
      echo "::warning::Emulator could not start $pkg (attempt $attempt); retrying"
      sleep 10
      continue
    fi
    break
  done
  # A running process can still show an empty page: wait for the editor itself.
  if [ "$name" = "NovaCut-Web" ]; then
    shown=""
    for _ in $(seq 1 30); do
      adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
      if adb shell cat /sdcard/ui.xml 2>/dev/null | grep -q "Launch campaign"; then shown=1; break; fi
      sleep 2
    done
    if [ -n "$shown" ]; then
      echo "$name shows the editor $(($(date +%s) - launched)) s after launch"
    else
      echo "::error::$name does not show the editor"
      status=1
    fi
  fi
  adb exec-out screencap -p > "$dir/$name.png"
  if grep -q "FATAL EXCEPTION" "$dir/$name.log" || ! adb shell pidof "$pkg" > /dev/null; then
    echo "::error::$name crashed or is not running"
    grep -A 25 "FATAL EXCEPTION" "$dir/$name.log" | head -40
    status=1
  else
    echo "$name is running"
  fi
  adb logcat -d > "$dir/$name.log"
  if grep -q "ANR in $pkg" "$dir/$name.log"; then
    echo "::error::$name stopped responding"
    status=1
  fi
  adb shell am force-stop "$pkg"
  echo "::endgroup::"
done
exit $status
