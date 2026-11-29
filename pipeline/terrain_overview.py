"""Create the Europe startup texture from the existing hillshade."""

from pathlib import Path

from PIL import Image


def main():
    data = Path(__file__).resolve().parents[1] / "site" / "data"
    width = 2304
    with Image.open(data / "terrain.jpg") as terrain:
        height = round(terrain.height * width / terrain.width)
        overview = terrain.resize((width, height), Image.Resampling.LANCZOS)
        overview.save(data / "terrain-overview.jpg", quality=88, progressive=True, optimize=True, subsampling=0)


if __name__ == "__main__":
    main()
