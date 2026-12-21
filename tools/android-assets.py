"""Generates Android launcher icons and splash screens from app/icons/icon-512.png.

Usage: python3 tools/android-assets.py   (needs Pillow: pip install pillow)
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / 'android/app/src/main/res'
icon = Image.open(ROOT / 'app/icons/icon-512.png').convert('RGBA')
BG = icon.getpixel((2, 2))[:3]          # the icon's own background colour
SPLASH_BG = (6, 8, 13)                   # matches the app's dark theme (#06080D)

densities = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in densities.items():
    folder = RES / f'mipmap-{name}'
    folder.mkdir(parents=True, exist_ok=True)
    size = round(48 * k)
    square = icon.resize((size, size), Image.LANCZOS)
    square.save(folder / 'ic_launcher.png')
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    round_icon = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    round_icon.paste(square, (0, 0), mask)
    round_icon.save(folder / 'ic_launcher_round.png')
    # Adaptive icon foreground: 108dp canvas, artwork inside the 72dp safe zone.
    fg_size = round(108 * k)
    art = icon.resize((round(72 * k), round(72 * k)), Image.LANCZOS)
    fg = Image.new('RGBA', (fg_size, fg_size), (0, 0, 0, 0))
    off = (fg_size - art.width) // 2
    fg.paste(art, (off, off))
    fg.save(folder / 'ic_launcher_foreground.png')

(RES / 'values/ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    f'    <color name="ic_launcher_background">#{BG[0]:02X}{BG[1]:02X}{BG[2]:02X}</color>\n</resources>\n')

for splash in RES.glob('drawable*/splash.png'):
    w, h = Image.open(splash).size
    img = Image.new('RGB', (w, h), SPLASH_BG)
    side = round(min(w, h) * 0.28)
    art = icon.resize((side, side), Image.LANCZOS)
    img.paste(art, ((w - side) // 2, (h - side) // 2), art)
    img.save(splash, optimize=True)
print('Android icons and splash screens written to', RES)
