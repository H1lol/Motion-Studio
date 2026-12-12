#!/usr/bin/env python3
"""Renders the Motion Studio launcher icon and adaptive-icon foreground.

The mark is the app logo: a lavender rounded-square ring around bold "MS" on a
near-black navy tile. Everything is generated from the bundled Inter Bold face
so the icon and the in-app mark stay identical.

Run from anywhere; paths are resolved against the android/ directory:

    python3 tools/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ANDROID = Path(__file__).resolve().parent.parent
RES = ANDROID / "app/src/main/res"
FONT_PATH = RES / "font/inter_bold.ttf"

BG = (23, 10, 45, 255)  # #170A2D
MARK = (185, 168, 247, 255)  # #B9A8F7

# Supersampling factor: everything is drawn oversized, then downsampled, so the
# ring and the letterforms stay smooth at 48px as well as at 432px.
SS = 4

DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

# Geometry of the mark, as fractions of the icon's edge.
RING_INSET = 0.160
RING_STROKE = 0.0235
RING_RADIUS = 0.110
# Adaptive icons show the central 72dp of a 108dp canvas; the logo's tile is
# laid out inside that visible region.
VISIBLE_RATIO = 72 / 108

TEXT_WIDTH = 0.485
TEXT_WEIGHT = 0.008


def fit_font(draw, text, max_size, target_width):
    """Largest font size whose rendered text is no wider than target_width."""
    size = max_size
    while size > 8:
        font = ImageFont.truetype(str(FONT_PATH), size)
        left, _, right, _ = draw.textbbox((0, 0), text, font=font)
        if right - left <= target_width:
            return font
        size -= 1
    return ImageFont.truetype(str(FONT_PATH), 8)


def draw_mark(img, edge, tile_frac=1.0):
    """Draws the ring and the centred "MS" onto img, whose edge is `edge` px.

    The mark is laid out on a virtual tile of edge * tile_frac centred in the
    canvas, so an adaptive foreground can live inside the 72dp visible region
    of its 108dp canvas while keeping the logo's own proportions.
    """
    draw = ImageDraw.Draw(img)
    tile = edge * tile_frac
    inset = (edge - tile) / 2 + tile * RING_INSET

    draw.rounded_rectangle(
        [inset, inset, edge - inset, edge - inset],
        radius=tile * RING_RADIUS,
        outline=MARK,
        width=max(1, round(tile * RING_STROKE)),
    )

    text = "MS"
    # Inter Bold with an outward stroke reads as the logo's heavier cut.
    weight = max(1, round(tile * TEXT_WEIGHT))
    font = fit_font(draw, text, int(tile * 0.9), tile * TEXT_WIDTH - 2 * weight)
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font, stroke_width=weight)
    draw.text(
        ((edge - (right - left)) / 2 - left, (edge - (bottom - top)) / 2 - top),
        text,
        font=font,
        fill=MARK,
        stroke_width=weight,
        stroke_fill=MARK,
    )


def legacy_icon(size):
    """Full icon used below API 26 and by launchers that ignore adaptive icons."""
    edge = size * SS
    img = Image.new("RGBA", (edge, edge), BG)
    draw_mark(img, edge)
    return img.resize((size, size), Image.LANCZOS)


def adaptive_foreground(size=432):
    """Ring plus letters only; the launcher supplies the background and mask.

    The mark stays inside the 66% safe zone so no launcher shape crops it.
    """
    edge = size * SS
    img = Image.new("RGBA", (edge, edge), (0, 0, 0, 0))
    draw_mark(img, edge, tile_frac=VISIBLE_RATIO)
    return img.resize((size, size), Image.LANCZOS)


def main():
    for density, size in DENSITIES.items():
        out = RES / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)
        icon = legacy_icon(size)
        icon.save(out / "ic_launcher.png")
        icon.save(out / "ic_launcher_round.png")

    nodpi = RES / "drawable-nodpi"
    nodpi.mkdir(parents=True, exist_ok=True)
    adaptive_foreground().save(nodpi / "ic_launcher_foreground.png")

    preview = ANDROID.parents[2] / "artifacts" / "motionstudio-icon.png"
    if preview.parent.exists():
        legacy_icon(512).save(preview)

    print(f"icons written under {RES} and {preview}")


if __name__ == "__main__":
    main()
