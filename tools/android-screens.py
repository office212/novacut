#!/usr/bin/env python3
"""Uses NovaCut Pro on a running emulator like a person would, saving screenshots.

Covers every main screen in English and Hebrew, light and dark, and one full job: pick
photos and a video in Android's file picker, run Magic Edit, export, and copy the
finished MP4 out. Buttons are found by visible text or accessibility label.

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


problems = []


def problem(*what):
    problems.append(" ".join(map(str, what)))
    print(*what, flush=True)


def adb(*args, binary=False):
    r = subprocess.run(["adb", *args], capture_output=True)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def shot(name, wait=1.5):
    time.sleep(wait)
    with open(os.path.join(OUT, f"{name}.png"), "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))
    print("saved", name, flush=True)


def nodes():
    adb("shell", "rm", "-f", "/sdcard/ui.xml")
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    out = []
    for n in re.findall(r"<node [^>]*>", adb("shell", "cat", "/sdcard/ui.xml")):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', n))
        b = list(map(int, re.findall(r"\d+", a.get("bounds", ""))))
        if len(b) == 4 and b[2] > b[0] and b[3] > b[1]:
            out.append((a.get("text", ""), a.get("content-desc", ""), (b[0] + b[2]) // 2, (b[1] + b[3]) // 2))
    return out


def find(text):
    t, ns = text.lower(), nodes()
    for exact in (True, False):
        for txt, desc, x, y in ns:
            for v in (txt.lower(), desc.lower()):
                if (v == t) if exact else (t in v):
                    return x, y
    return None


def tap(text, hold=0, wait=1.5):
    pos = find(text)
    for _ in range(5):  # a slow emulator may still be drawing the screen
        if pos:
            break
        time.sleep(2)
        pos = find(text)
    if not pos:
        problem("NOT FOUND:", text)
        return False
    x, y = map(str, pos)
    if hold:
        adb("shell", "input", "swipe", x, y, x, y, str(hold))
    else:
        adb("shell", "input", "tap", x, y)
    time.sleep(wait)
    return True


def wait_for(text, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if find(text):
            return True
        time.sleep(2)
    problem("TIMED OUT waiting for:", text)
    return False


def back():
    adb("shell", "input", "keyevent", "4")
    time.sleep(1.2)


def swipe(x1, y1, x2, y2):
    adb("shell", "input", "swipe", *map(str, (x1, y1, x2, y2, 300)))
    time.sleep(1)


def launch():
    adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(6)


def start(lang):
    adb("shell", "pm", "clear", PKG)
    # The app follows the phone's language on first launch; Android 13+ can set it per app.
    adb("shell", "cmd", "locale", "set-app-locales", PKG, "--locales", lang)
    launch()


def exported():
    return set(adb("shell", "ls", "/sdcard/Movies/NovaCut").split()) if "NovaCut" in adb("shell", "ls", "/sdcard/Movies") else set()


def export_video(name, shots=None):
    """Exports the open project at 720p, copies the video out and checks its length."""
    before = exported()
    if not tap("Export"):
        return
    if shots:
        shot(shots[0])
    tap("720p")
    tap("Export video", wait=4)
    if shots:
        shot(shots[1], 0)
    done = wait_for("Saved to your gallery", 240)
    if shots:
        shot(shots[2])
    files = sorted(exported() - before)
    print("RESULT exported files:", files, flush=True)
    if not (done and files):
        problem("RESULT: export failed:", name)
        return
    path = os.path.join(OUT, name + ".mp4")
    adb("pull", f"/sdcard/Movies/NovaCut/{files[-1]}", path)
    # Three clips of 1.6 s: a slow device must not stretch the video.
    with open(path, "rb") as f:
        data = f.read()
    i = data.rfind(b"mvhd") + 4
    wide = data[i] == 1
    scale = int.from_bytes(data[i + 20:i + 24] if wide else data[i + 12:i + 16], "big")
    length = int.from_bytes(data[i + 24:i + 32] if wide else data[i + 16:i + 20], "big") / scale
    print("RESULT exported length:", round(length, 2), "s", flush=True)
    if not 4.5 <= length <= 5.1:
        problem("RESULT: the exported video should be about 4.8 s long:", name)


# Popups about other apps on a slow emulator would cover the screen. Problems in NovaCut
# itself are still caught: the system log is checked at the end.
adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
adb("shell", "am", "broadcast", "-a", "android.intent.action.CLOSE_SYSTEM_DIALOGS")
adb("logcat", "-c")
start("en")
if find("isn't responding"):
    tap("Wait")
shot("01-home")
# Test media made on the device itself: a short screen recording and two pictures.
rec = subprocess.Popen(["adb", "shell", "screenrecord", "--time-limit", "6", "/sdcard/Download/a-video.mp4"])
for _ in range(3):
    swipe(540, 1500, 540, 900)
    swipe(540, 900, 540, 1500)
rec.wait()
adb("shell", "screencap", "-p", "/sdcard/Download/b-photo.png")
if tap("Settings"):
    shot("02-settings")
    adb("shell", "screencap", "-p", "/sdcard/Download/c-photo.png")
    back()
for f in ("a-video.mp4", "b-photo.png", "c-photo.png"):
    adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", f"file:///sdcard/Download/{f}")

# --- Magic Edit, start to finish
tap("Energetic", wait=3)
if tap("Video title"):
    adb("shell", "input", "text", "My%strip")
    back()  # hide the keyboard
shot("03-magic")
tap("Choose photos and videos", wait=4)
wait_for("a-video", 60)  # a slow device lists the files late
shot("04-picker")
if tap("a-video", hold=900) and tap("b-photo") and tap("c-photo"):
    tap("Select", wait=2)
time.sleep(14)
shot("05-magic-result", 0)
shot("06-magic-paused")
export_video("exported", ("07-export", "08-exporting", "09-exported"))
back()
# The same video with its first clip played backwards, which reads the file in another way.
# First clip on the timeline: the video lane is 89 dp below the playback buttons.
undo = find("Undo")
if undo:
    # Magic Edit played to the end: drag the ruler back to the start, where the clip begins mid-screen.
    for _ in range(2):
        swipe(150, undo[1] + 103, 1000, undo[1] + 103)
    adb("shell", "input", "tap", "650", str(undo[1] + 234))
    time.sleep(1.5)
    shot("09a-first-clip", 0)
    swipe(950, 2200, 100, 2200)  # Effects is further along the tool bar
    reversed_clip = tap("Effects") and tap("Reverse")
    shot("09b-reversed")
    back()  # to the clip's tools
    back()  # nothing selected
    if reversed_clip:
        export_video("exported-reversed")
        back()
back()
shot("10-home-with-project", 3)

# --- Editor screens on the demo project
tap("Demo reel", wait=5)
shot("11-editor")
swipe(950, 2200, 100, 2200)
if tap("Format"):
    shot("12-format")
    back()
if tap("More"):
    shot("13-more")
    back()
swipe(100, 2200, 950, 2200)
if tap("Text"):
    shot("14-text")
    back()
# First clip on the timeline: the video lane is 89 dp below the playback buttons.
play = find("Undo")
if play:
    adb("shell", "input", "tap", "690", str(play[1] + 234))
time.sleep(1.5)
shot("15-clip-tools")
for i, panel in enumerate(("Filter", "Adjust", "Speed")):
    if tap(panel):
        shot(f"16-{panel.lower()}")
        back()
back()
back()
shot("17-home-gallery", 3)
if tap("Settings") and tap("Light Mode", wait=3):
    back()
    shot("18-home-light")
    tap("Demo reel", wait=5)
    shot("19-editor-light")
    if tap("Export"):
        shot("20-export-light")

# --- Hebrew, right to left
start("he")
shot("21-home-he")
if tap("\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4", wait=5):  # Demo reel
    shot("22-editor-he")
    if tap("\u05E7\u05E1\u05DD"):  # Magic
        shot("23-magic-he")
        back()
    if tap("\u05D9\u05D9\u05E6\u05D5\u05D0"):  # Export
        shot("24-export-he")
        back()
    back()
    shot("25-home-gallery-he", 3)
log = adb("logcat", "-d")
for line in re.findall(r"NovaCutExporter: (Rendered .*|OpenGL .*)", log):
    print("RESULT export:", line, flush=True)
with open(os.path.join(OUT, "logcat.txt"), "w") as f:
    f.write(log)
if re.search(r"FATAL EXCEPTION[^\n]*\n[^\n]*Process: " + re.escape(PKG), log):
    problem("RESULT: the app crashed")
if "ANR in " + PKG in log:
    problem("RESULT: the app stopped responding")
print("RESULT problems:", len(problems), problems, flush=True)
sys.exit(1 if problems else 0)
