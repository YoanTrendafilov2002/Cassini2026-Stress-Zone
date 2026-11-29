"""Bundle terrain and long-term water occurrence for the Tagus map."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
import math
from pathlib import Path
import time
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
OCCURRENCE = "https://storage.googleapis.com/global-surface-water/tiles2021/occurrence"
PATCHES = {
    "corridor": {"output": "terrain", "bounds": (-8.74, 39.18, -6.79, 39.79), "zoom": 11, "mesh_stride": 6},
    "abrantes-almourol": {
        "output": "terrain-abrantes-almourol", "bounds": (-8.46, 39.44, -8.17, 39.50), "zoom": 13, "mesh_stride": 5,
    },
    "santarem": {"output": "terrain-santarem", "bounds": (-8.73, 39.19, -8.65, 39.28), "zoom": 13, "mesh_stride": 4},
}


def tile_at(lon, lat, zoom):
    size = 2 ** zoom
    return (lon + 180) * size / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * size / 2


def coordinates_at(x, y, zoom):
    size = 2 ** zoom
    return x / size * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / size))))


def fetch_tile(base, kind, zoom, x, y, cache):
    path = cache / kind / str(zoom) / str(x) / f"{y}.png"
    metadata_path = path.with_suffix(".source.txt")
    if path.is_file() and metadata_path.is_file():
        return path.read_bytes(), metadata_path.read_text(encoding="utf-8")
    url = f"{base}/{zoom}/{x}/{y}.png"
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "tanDAM prototype terrain preparation (research use)"})
            with urlopen(request, timeout=18) as response:
                image = response.read()
                source = response.headers.get("x-amz-meta-x-imagery-sources", "")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(image)
            metadata_path.write_text(source, encoding="utf-8")
            return image, source
        except OSError:
            if attempt == 2:
                raise
            time.sleep(1 + attempt)


def get_tile(key, cache):
    zoom, x, y = key
    height_png, source = fetch_tile(TERRARIUM, "elevation", zoom, x, y, cache)
    water_png, _ = fetch_tile(OCCURRENCE, "water", zoom, x, y, cache)
    with Image.open(BytesIO(height_png)) as image:
        colors = np.asarray(image.convert("RGB"), dtype=np.float32)
    height = colors[..., 0] * 256 + colors[..., 1] + colors[..., 2] / 256 - 32768
    with Image.open(BytesIO(water_png)) as image:
        colors = np.asarray(image.convert("RGBA"), dtype=np.float32)
    denominator = colors[..., 0] + colors[..., 2]
    valid = (colors[..., 3] > 0) & (denominator > 0)
    water = np.divide(colors[..., 2], denominator, out=np.zeros_like(height), where=valid)
    return x, y, height, water, source


def shaded_relief(height, water, metre_per_pixel):
    # A short, separable smoothing pass limits terracing in the source mosaic.
    smoothed = np.pad(height, ((0, 0), (1, 1)), mode="edge")
    smoothed = (smoothed[:, :-2] + smoothed[:, 1:-1] * 2 + smoothed[:, 2:]) / 4
    smoothed = np.pad(smoothed, ((1, 1), (0, 0)), mode="edge")
    smoothed = (smoothed[:-2] + smoothed[1:-1] * 2 + smoothed[2:]) / 4
    dy, dx = np.gradient(smoothed * 1.55, metre_per_pixel)
    slope = np.hypot(dx, dy)
    normal = np.sqrt(1 + slope * slope)
    shade = np.zeros_like(height)
    ambient = 0
    for azimuth, altitude, weight in [(315, 40, .6), (270, 45, .2), (0, 45, .2)]:
        azimuth, altitude = math.radians(azimuth), math.radians(altitude)
        sunlight = math.sin(altitude)
        light = sunlight + math.cos(altitude) * (dy * math.cos(azimuth) - dx * math.sin(azimuth))
        shade += np.clip(light / normal, 0, 1) * weight
        ambient += sunlight * weight
    value = np.clip(.19 + (shade - ambient) * 1.15 + .07 * np.sqrt(np.clip(slope / .3, 0, 1))
                    + .10 * np.clip(height / 2500, 0, 1), .07, .88)
    value[(height <= .5) & (water > .6)] = .03
    return Image.fromarray((255 * np.stack([.96 * value, .98 * value, value], axis=-1)).astype(np.uint8))


def build_patch(region, cache):
    west, south, east, north = region["bounds"]
    zoom = region["zoom"]
    x0, y0 = map(math.floor, tile_at(west, north, zoom))
    x1, y1 = map(math.ceil, tile_at(east, south, zoom))
    nx, ny = x1 - x0, y1 - y0
    height = np.empty((ny * 256, nx * 256), dtype=np.float32)
    water = np.empty_like(height)
    sources = set()
    keys = [(zoom, x, y) for x in range(x0, x1) for y in range(y0, y1)]
    with ThreadPoolExecutor(max_workers=12) as executor:
        for x, y, elevations, occurrence, source in executor.map(lambda key: get_tile(key, cache), keys):
            row, col = (y - y0) * 256, (x - x0) * 256
            height[row:row + 256, col:col + 256] = elevations
            water[row:row + 256, col:col + 256] = occurrence
            if source:
                sources.update(source.split(","))

    tile_west, tile_north = coordinates_at(x0, y0, zoom)
    tile_east, tile_south = coordinates_at(x1, y1, zoom)
    metre_per_pixel = 156543.034 * math.cos(math.radians((tile_north + tile_south) / 2)) / (2 ** zoom)
    stride = region["mesh_stride"]
    mesh_width, mesh_height = nx * 256 // stride + 1, ny * 256 // stride + 1
    mesh = Image.fromarray(height).resize((mesh_width, mesh_height), Image.Resampling.BILINEAR)
    encoded = np.clip(np.rint(np.asarray(mesh)) + 1000, 0, 65535).astype(np.uint16)
    rgb = np.stack([(encoded >> 8).astype(np.uint8), (encoded & 255).astype(np.uint8), np.zeros_like(encoded, dtype=np.uint8)], axis=-1)
    out = ROOT / "site" / "data" / "tagus" / region["output"]
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb).save(out / "height.png", optimize=True)
    shaded_relief(height, water, metre_per_pixel).save(out / "terrain.jpg", quality=81, optimize=True)
    Image.fromarray(np.rint(water * 255).astype(np.uint8)).save(out / "water.png", optimize=True)
    metadata = {
        "tiles": [x0, y0, nx, ny, zoom],
        "bounds": [tile_west, tile_south, tile_east, tile_north],
        "rasterPixels": [nx * 256, ny * 256],
        "meshPixels": [mesh_width, mesh_height],
        "gridSpacingMetres": round(metre_per_pixel, 1),
        "meshSpacingMetres": round(metre_per_pixel * stride, 1),
        "heightEncoding": "Elevation metres = R × 256 + G − 1000",
        "elevation": {
            "name": "Mapzen Terrain Tiles (Terrarium)", "url": "https://registry.opendata.aws/terrain-tiles/",
            "attribution": "Mapzen Terrain Tiles, produced using Copernicus EU-DEM data funded by the European Union",
            "termsUrl": "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
            "tileSourceMetadata": sorted(sources),
        },
        "water": {
            "name": "JRC Global Surface Water Occurrence 1984–2021",
            "attribution": "Source: EC JRC/Google",
            "url": "https://global-surface-water.appspot.com/download",
        },
    }
    (out / "patch.json").write_bytes((json.dumps(metadata, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    print(f"{region['output']}: {len(keys)} DEM and water tile pairs, {height.shape[1]}x{height.shape[0]} raster, "
          f"{mesh_width}x{mesh_height} mesh, elevation {height.min():.1f} to {height.max():.1f} m")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("patch", choices=PATCHES)
    parser.add_argument("--cache", type=Path, required=True, help="Directory for reusable source tiles")
    args = parser.parse_args()
    build_patch(PATCHES[args.patch], args.cache)


if __name__ == "__main__":
    main()
