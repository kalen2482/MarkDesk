from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "public"

BACKGROUND = "#f4f8ff"
BRAND_BLUE = "#3d72d9"
SOURCE_SIZE = 256
CORNER_RADIUS = 54
MARK_POINTS = [
    (57, 185),
    (57, 72),
    (84, 72),
    (128, 136),
    (172, 72),
    (199, 72),
    (199, 185),
    (170, 185),
    (170, 121),
    (139, 166),
    (119, 166),
    (88, 121),
    (88, 185),
]


def render_logo(width: int, height: int, output: Path) -> None:
    supersampling = 4
    canvas_width = width * supersampling
    canvas_height = height * supersampling
    image = Image.new("RGBA", (canvas_width, canvas_height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    unit = min(canvas_width, canvas_height) / SOURCE_SIZE
    left = (canvas_width - SOURCE_SIZE * unit) / 2
    top = (canvas_height - SOURCE_SIZE * unit) / 2

    # Wide tiles use the same brand background across the full tile. Square
    # assets remain an exact rasterization of the canonical SVG composition.
    radius = round(CORNER_RADIUS * unit)
    draw.rounded_rectangle(
        (0, 0, canvas_width, canvas_height),
        radius=radius,
        fill=BACKGROUND,
    )
    mark = [(left + x * unit, top + y * unit) for x, y in MARK_POINTS]
    draw.polygon(mark, fill=BRAND_BLUE)

    image = image.resize((width, height), Image.Resampling.LANCZOS)
    image.save(output, format="PNG", optimize=True)


def main() -> None:
    scale_assets = {
        "Square44x44Logo": (44, 44),
        "Square71x71Logo": (71, 71),
        "Square150x150Logo": (150, 150),
        "Square310x310Logo": (310, 310),
        "Wide310x150Logo": (310, 150),
        "StoreLogo": (50, 50),
    }
    scales = (100, 125, 150, 200, 250, 300, 400)

    for name, (base_width, base_height) in scale_assets.items():
        render_logo(
            base_width,
            base_height,
            OUTPUT_DIR / f"{name}.png",
        )
        for scale in scales:
            width = round(base_width * scale / 100)
            height = round(base_height * scale / 100)
            render_logo(
                width,
                height,
                OUTPUT_DIR / f"{name}.scale-{scale}.png",
            )

    for target_size in (16, 24, 32, 48, 256):
        render_logo(
            target_size,
            target_size,
            OUTPUT_DIR / f"Square44x44Logo.targetsize-{target_size}.png",
        )


if __name__ == "__main__":
    main()
