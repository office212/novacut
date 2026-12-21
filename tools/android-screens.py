#!/usr/bin/env python3
"""Walks through NovaCut Pro on a running emulator and saves a screenshot of each screen.

Finds buttons by their visible text (uiautomator dump), so it doesn't depend on pixel
positions. Used by CI to review the design; failures to find a step are reported, not fatal.

Usage: python3 tools/android-screens.py <output-folder>
"""
import os
import re
import subprocess
import sys
import time

OUT = sys.argv[1] if len(sys.argv) > 1 else "screens"
PKG = "com.novacut.mobile"
os.makedirs(OUT, exist_ok=True)


def adb(*args, binary=False):
    r = subprocess.run(["adb", *args], capture_output=True)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def shot(name):
    time.sleep(2.5)
    with open(os.path.join(OUT, f"{name}.png"), "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))
    print("saved", name)


def find(text):
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    xml = adb("shell", "cat", "/sdcard/ui.xml")
    for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        if text.lower() in m.group(1).lower():
            x1, y1, x2, y2 = map(int, m.groups()[1:])
            return (x1 + x2) // 2, (y1 + y2) // 2
    return None


def tap(*texts):
    for t in texts:
        pos = find(t)
        if pos:
            adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
            time.sleep(2)
            return True
    print("not found:", texts)
    return False


def back():
    adb("shell", "input", "keyevent", "4")
    time.sleep(1.5)


def start(lang):
    adb("shell", "pm", "clear", PKG)
    # The app follows the phone's language on first launch; Android 13+ can set it per app.
    adb("shell", "cmd", "locale", "set-app-locales", PKG, "--locales", lang)
    adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(8)


start("en")
shot("01-home")
adb("shell", "input", "swipe", "540", "1600", "540", "600", "400")
shot("02-home-scrolled")
adb("shell", "input", "swipe", "540", "600", "540", "1600", "400")

if tap("Create with Magic", "Magic"):
    shot("03-magic-styles")
    back()
    back()

start("en")
if tap("Demo reel", "Demo"):
    time.sleep(6)
    shot("04-editor-demo")
    if tap("Format"):
        shot("05-format-canvas")
        back()
    adb("shell", "input", "swipe", "900", "2050", "200", "2050", "300")
    shot("06-editor-dock-scrolled")
    # Select the first clip on the timeline (tap the video lane).
    pos = find("Cyber Neon")
    if pos:
        adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    else:
        adb("shell", "input", "tap", "300", "1640")
    time.sleep(2)
    shot("07-clip-tools")
    if tap("Adjust"):
        shot("08-adjust-panel")
    back()  # closes the panel
    shot("08b-after-back")
    back()  # clears the selection
    if tap("Export"):
        shot("09-export-presets")
        back()
    adb("shell", "input", "swipe", "900", "2050", "100", "2050", "300")
    if tap("Format"):
        shot("05-format-canvas")
        back()

# Hebrew, right-to-left
start("he")
shot("10-home-he")
if tap("\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4"):  # "Demo reel"
    time.sleep(6)
    shot("11-editor-he")
    if tap("\u05E7\u05E1\u05DD"):  # "Magic"
        shot("12-magic-he")
        back()
print("done")
