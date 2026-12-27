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
DP = 2.625  # pixels in a dp on the Pixel 6 that CI uses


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


def described():
    """Android's description of the screen. A busy emulator sometimes gives an empty one: then ask again."""
    for _ in range(5):
        adb("shell", "rm", "-f", "/sdcard/ui.xml")
        adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
        parts = re.findall(r"<node [^>]*>", adb("shell", "cat", "/sdcard/ui.xml"))
        if len(parts) > 3:
            return parts
        time.sleep(1.5)
    return parts


def nodes():
    out = []
    for n in described():
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', n))
        b = list(map(int, re.findall(r"\d+", a.get("bounds", ""))))
        if len(b) == 4 and b[2] > b[0] and b[3] > b[1]:
            out.append((a.get("text", ""), a.get("content-desc", ""), (b[0] + b[2]) // 2, (b[1] + b[3]) // 2))
    return out


def find(text, partly=True):
    t, ns = text.lower(), nodes()
    for exact in (True, False)[:1 + partly]:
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


def look(text):
    """Like find, for the exact name, with more tries: a busy emulator can fail to describe the screen."""
    for _ in range(4):
        pos = find(text, partly=False)
        if pos:
            return pos
        time.sleep(1.5)
    return None


def dock(name):
    """Taps a button of the bar at the bottom. The panel it opens can have the same name as its title."""
    for _ in range(6):
        at = [(y, x) for txt, desc, x, y in nodes() if name.lower() in (txt.lower(), desc.lower())]
        if at and max(at)[0] > BOTTOM:
            adb("shell", "input", "tap", str(max(at)[1]), str(max(at)[0]))
            time.sleep(1.5)
            return True
        time.sleep(2)
    problem("NOT FOUND in the bar at the bottom:", name)
    return False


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


# In the editor the picture stays in view. The playback buttons, the timeline, the panel of what is
# selected and the library scroll below it, between these two heights.
TOP, BOTTOM = 1450, 2000


def scroll_to(text):
    """Scrolls down until a button with this name is on the screen, and taps it."""
    for _ in range(8):
        if find(text, partly=False):
            return tap(text)
        swipe(540, BOTTOM, 540, BOTTOM - 350)
    problem("NOT FOUND by scrolling:", text)
    return False


def scroll_up():
    """Back to the playback buttons and the timeline. How far that is depends on the open panels."""
    for _ in range(15):
        if find("Split", partly=False):
            break
        swipe(540, TOP, 540, BOTTOM)
    for _ in range(2):  # the button can be in sight while the timeline below it isn't yet
        swipe(540, TOP, 540, BOTTOM)


def on_timeline(ms, lane):
    """Taps the timeline at a time. The lanes are at a fixed distance below the Split button."""
    scroll_up()
    split = look("Split")
    if not split:
        problem("NOT FOUND: the timeline")
        return False
    x, y = (76 + ms * 0.064) * DP, split[1] + (27 + {"video": 59, "text": 109, "shapes": 146}[lane]) * DP
    adb("shell", "input", "tap", str(round(x)), str(round(y)))
    time.sleep(1.5)
    return True


def tab(name):
    """Opens a tab of the selected clip. The last ones are further along the row."""
    if not look(name):
        for _ in range(8):
            if find("Trim", partly=False):
                break
            swipe(540, BOTTOM, 540, BOTTOM - 350)
        trim = find("Trim", partly=False)
        if trim:
            swipe(950, trim[1], 150, trim[1])
    return scroll_to(name)


def launch():
    """Opens the app. Android may still be cleaning up after "pm clear" and then stops it again: that is not a crash."""
    for attempt in range(4):
        adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
        time.sleep(6)
        if adb("shell", "pidof", PKG).strip() and any(f'package="{PKG}"' in n for n in described()):
            return
        print("the app is not on the screen yet, attempt", attempt + 1, flush=True)
    problem("RESULT: the app did not open")


def start(lang):
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "pm", "clear", PKG)
    time.sleep(3)
    # The app follows the phone's language on first launch; Android 13+ can set it per app.
    adb("shell", "cmd", "locale", "set-app-locales", PKG, "--locales", lang)
    launch()


def exported():
    return set(adb("shell", "ls", "/sdcard/Movies/NovaCut").split()) if "NovaCut" in adb("shell", "ls", "/sdcard/Movies") else set()


def project_length():
    """The length of the open project in seconds, as the time under the picture says it."""
    times = [re.fullmatch(r"(\d+):(\d+\.\d)", txt) for txt, _, _, _ in nodes()]
    return max([int(t[1]) * 60 + float(t[2]) for t in times if t], default=0)


def export_video(name, shots=None):
    """Exports the open project at 720p, copies the video out and checks its length."""
    before, wanted = exported(), project_length()
    if not wanted:  # scrolled out of sight
        scroll_up()
        wanted = project_length()
    if not tap("Export Video"):  # the orange button at the top
        return
    if shots:
        shot(shots[0])
    tap("720p")
    tap("Export video", wait=4)
    if shots:
        shot(shots[1], 0)
    done = wait_for("Video exported", 240)
    if shots:
        shot(shots[2])
    files = sorted(exported() - before)
    print("RESULT exported files:", files, flush=True)
    if not (done and files):
        problem("RESULT: export failed:", name)
        return
    path = os.path.join(OUT, name + ".mp4")
    adb("pull", f"/sdcard/Movies/NovaCut/{files[-1]}", path)
    # A slow device must not stretch the video.
    with open(path, "rb") as f:
        data = f.read()
    i = data.rfind(b"mvhd") + 4
    wide = data[i] == 1
    scale = int.from_bytes(data[i + 20:i + 24] if wide else data[i + 12:i + 16], "big")
    length = int.from_bytes(data[i + 24:i + 32] if wide else data[i + 16:i + 20], "big") / scale
    print("RESULT exported length:", round(length, 2), "s, the project is", wanted, "s", flush=True)
    if not wanted or abs(length - wanted) > 0.3:
        problem(f"RESULT: the exported video should be about {wanted} s long:", name)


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
tap("New Project", wait=5)
shot("03-new-project")
dock("Media")
shot("04-media")
if tap("Magic Edit"):
    shot("05-magic")
    tap("Choose photos and videos", wait=4)
    wait_for("a-video", 60)  # a slow device lists the files late
    shot("06-picker")
    if tap("a-video", hold=900) and tap("b-photo") and tap("c-photo"):
        tap("Select", wait=10)
    shot("06-magic-with-files", 0)
    if not look("Energetic"):  # a style further down
        swipe(540, 1800, 540, 1300)
    tap("Energetic", wait=4)
    end = time.time() + 90
    while find("Finding the best moments") and time.time() < end:
        time.sleep(2)
    shot("07-magic-result", 0)
    scroll_up()
    shot("08-magic-timeline", 0)
    export_video("exported", ("09-export", "10-exporting", "11-exported"))
    back()
    # The same video with its first clip played backwards, which reads the file in another way.
    # Magic Edit leaves that clip selected.
    reversed_clip = tab("Effects") and scroll_to("Reverse Playback")
    shot("12-reversed")
    if reversed_clip:
        export_video("exported-reversed")
        back()
back()
shot("13-home-with-project", 3)

# --- Editor screens on one of the two demo projects, which are there when the app is opened for the first time
start("en")
tap("Launch campaign", wait=5)
shot("14-editor")
if tap("Aspect ratio: 9:16"):
    shot("15-format")
    back()
for part in ("Audio", "Text", "Stickers", "Filters", "Brand"):
    if dock(part):
        shot(f"16-{part.lower()}")
if on_timeline(1000, "text"):
    if not find("NOVACUT PRO v96", partly=False):
        swipe(540, BOTTOM, 540, BOTTOM - 350)
    if not find("NOVACUT PRO v96", partly=False):
        problem("NOT FOUND: the panel of the text that was tapped")
    shot("17-text-tools")
if on_timeline(1000, "video"):
    for name in ("Filter", "Color", "Speed"):
        if tab(name):
            shot(f"18-{name.lower()}")
back()
shot("19-home-gallery", 3)
if tap("Settings") and tap("Light", wait=4):
    back()
    shot("20-home-light")
    tap("Launch campaign", wait=5)
    shot("21-editor-light")
    if tap("Export Video"):
        shot("22-export-light")

# --- Hebrew, right to left
start("he")
shot("23-home-he")
if tap("\u05E7\u05DE\u05E4\u05D9\u05D9\u05DF \u05D4\u05E9\u05E7\u05D4", wait=5):  # Launch campaign
    shot("24-editor-he")
    if dock("\u05DE\u05D3\u05D9\u05D4") and tap("\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD"):  # Media, Magic Edit
        shot("25-magic-he")
        back()
    if tap("\u05D9\u05D9\u05E6\u05D5\u05D0"):  # Export
        shot("26-export-he")
        back()
    back()
    shot("27-home-gallery-he", 3)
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
