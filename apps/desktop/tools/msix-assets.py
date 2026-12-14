"""Builds the package images in msix/assets from logo drawings named yalniz-<size>.png.

Usage: python -I -X utf8 tools/msix-assets.py <folder of drawings>
The drawings come from the sticker logo's own paths, one file per pixel size, so no image is scaled here.
The small app icon (Square44x44Logo) and the store logo fill their square, like the exe's icon; the medium tile
(Square150x150Logo) keeps the logo at 2/3 of its side, as Windows centres tile art on a plate.
"""
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "msix", "assets")

# name -> [(file suffix, square side, logo side)]
PLAN = {
    "Square44x44Logo": [(f".scale-{s}", round(44 * s / 100), round(44 * s / 100)) for s in (100, 200, 400)]
    + [(f".targetsize-{t}{alt}", t, t) for t in (16, 24, 32, 48, 256) for alt in ("", "_altform-unplated", "_altform-lightunplated")],
    "Square150x150Logo": [(f".scale-{s}", round(150 * s / 100), round(100 * s / 100)) for s in (100, 200, 400)],
    "StoreLogo": [(f".scale-{s}", round(50 * s / 100), round(50 * s / 100)) for s in (100, 200, 400)],
}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    written = 0
    for name, variants in PLAN.items():
        for suffix, side, logo in variants:
            drawing = Image.open(os.path.join(src, f"yalniz-{logo}.png")).convert("RGBA")
            assert drawing.size == (logo, logo), f"yalniz-{logo}.png is {drawing.size}"
            canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
            canvas.paste(drawing, ((side - logo) // 2, (side - logo) // 2))
            canvas.save(os.path.join(OUT, f"{name}{suffix}.png"), optimize=True)
            written += 1
    print(f"msix-assets: {written} images in {os.path.normpath(OUT)}")


if __name__ == "__main__":
    main()
