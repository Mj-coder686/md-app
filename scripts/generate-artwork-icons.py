"""Regenerate Qingyue launcher artwork from the user-supplied illustration.

Run with Python + Pillow:
    python scripts/generate-artwork-icons.py [optional-preview.png]
"""
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "qingyue-icon-source.jpg"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
PUBLIC = ROOT / "public"

DENSITIES = {
    "ldpi": 36,
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}


def circle_mask(size: int) -> Image.Image:
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * scale - 1, size * scale - 1), fill=255)
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    source = Image.open(SOURCE).convert("RGB")
    # The original is 1440×1467; crop only 13–14 pixels from top/bottom, never stretch it.
    square = ImageOps.fit(source, (1024, 1024), Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    square.save(ROOT / "assets" / "qingyue-artwork-icon.png", optimize=True)
    background = source.getpixel((source.width - 1, 0))

    for size in (64, 192, 512):
        square.resize((size, size), Image.Resampling.LANCZOS).save(
            PUBLIC / f"icon-{size}.png", optimize=True
        )

    for density, size in DENSITIES.items():
        folder = RES / f"mipmap-{density}"
        legacy = square.resize((size, size), Image.Resampling.LANCZOS)
        legacy.save(folder / "ic_launcher.png", optimize=True)

        rounded = legacy.convert("RGBA")
        rounded.putalpha(circle_mask(size))
        rounded.save(folder / "ic_launcher_round.png", optimize=True)

        Image.new("RGB", (size, size), background).save(
            folder / "ic_launcher_background.png", optimize=True
        )

        # Standard adaptive canvas is 108dp: 108px at mdpi and 432px at xxxhdpi.
        # Fill the adaptive canvas edge-to-edge. The launcher's own mask then produces
        # exactly the same circular crop as the legacy round icon, without blue seams.
        canvas_size = round(size * 2.25)
        foreground = square.resize((canvas_size, canvas_size), Image.Resampling.LANCZOS).convert("RGBA")
        foreground.save(folder / "ic_launcher_foreground.png", optimize=True)

    if len(sys.argv) > 1:
        preview = Image.new("RGB", (672, 224), "#f2f2f7")
        legacy = Image.open(RES / "mipmap-xxxhdpi" / "ic_launcher.png").convert("RGBA")
        rounded = Image.open(RES / "mipmap-xxxhdpi" / "ic_launcher_round.png").convert("RGBA")
        foreground = Image.open(RES / "mipmap-xxxhdpi" / "ic_launcher_foreground.png").convert("RGBA")
        adaptive = Image.new("RGBA", foreground.size, (*background, 255))
        adaptive.alpha_composite(foreground)
        adaptive = adaptive.resize((192, 192), Image.Resampling.LANCZOS)
        adaptive.putalpha(circle_mask(192))
        for index, icon in enumerate((legacy, rounded, adaptive)):
            preview.paste(icon, (16 + index * 224, 16), icon)
        preview.save(sys.argv[1], optimize=True)

    print(f"Generated Qingyue artwork icons; background=#{background[0]:02X}{background[1]:02X}{background[2]:02X}")


if __name__ == "__main__":
    main()
