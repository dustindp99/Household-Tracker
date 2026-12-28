# Usage: python3 scripts/make-icons.py assets   (needs Pillow)
# Draws the "Chimney House" icon (concept A) at the sizes the app needs.
import sys
from PIL import Image, ImageDraw

TEAL = (46, 106, 108, 255)
CREAM = (250, 249, 246, 255)
GLOW = (224, 190, 151, 255)
WHITE = (255, 255, 255, 255)
SS = 4  # supersampling for smooth edges

SEGMENTS = [
    ((18, 50), (50, 24)), ((50, 24), (82, 50)),          # roof
    ((30, 41), (30, 78)), ((70, 41), (70, 78)),          # walls (H legs)
    ((30, 61), (70, 61)),                                # floor beam (H bar)
    ((65, 34), (65, 21)), ((59, 21), (71, 21)),          # chimney (T)
]
STROKE = 6
DOT = ((50, 49), 4.5)

def draw_glyph(img, scale, offset, stroke_color, dot_color):
    d = ImageDraw.Draw(img)
    w = STROKE * scale
    pt = lambda p: (offset[0] + p[0] * scale, offset[1] + p[1] * scale)
    for a, b in SEGMENTS:
        pa, pb = pt(a), pt(b)
        d.line([pa, pb], fill=stroke_color, width=round(w))
        for x, y in (pa, pb):  # round caps and joins
            d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=stroke_color)
    (cx, cy), r = DOT
    x, y = pt((cx, cy))
    d.ellipse([x - r * scale, y - r * scale, x + r * scale, y + r * scale], fill=dot_color)

def render(size, background, glyph_frac, stroke_color, dot_color):
    """glyph_frac: how much of the image the 100-unit design box covers."""
    big = size * SS
    img = Image.new('RGBA', (big, big), background)
    box = big * glyph_frac
    off = (big - box) / 2
    draw_glyph(img, box / 100, (off, off), stroke_color, dot_color)
    return img.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
CLEAR = (0, 0, 0, 0)
# Full icon: the design's tile, full bleed (stores and launchers round the corners).
render(1024, TEAL, 1.0, CREAM, GLOW).convert('RGB').save(f'{out}/icon.png')
# Adaptive icon: only the middle two thirds is always visible, so the glyph is drawn at 2/3 size.
render(1024, CLEAR, 2 / 3, CREAM, GLOW).save(f'{out}/android-icon-foreground.png')
Image.new('RGB', (1024, 1024), TEAL[:3]).save(f'{out}/android-icon-background.png')
render(1024, CLEAR, 2 / 3, WHITE, WHITE).save(f'{out}/android-icon-monochrome.png')
# Splash screen: the house on the teal splash background. Android 12+ crops it to a circle, so 2/3 size.
render(1024, CLEAR, 2 / 3, CREAM, GLOW).save(f'{out}/splash-icon.png')
# Status-bar notification icon: white on transparent, filling most of the square.
render(96, CLEAR, 1.15, WHITE, WHITE).save(f'{out}/notification-icon.png')
render(48, TEAL, 1.0, CREAM, GLOW).save(f'{out}/favicon.png')
print('done')
