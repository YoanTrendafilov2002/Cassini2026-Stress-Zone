"""Extract local Tagus footprint meshes from Overture's public release."""

import json
import math
from collections import Counter
from pathlib import Path
from urllib.request import urlopen

import pyarrow as pa
import pyarrow.parquet as pq
from pyarrow.fs import S3FileSystem
from shapely import from_wkb, make_valid, orient_polygons
from shapely.geometry import Polygon


RELEASE = "2026-11-18.0"
CATALOG = f"https://stac.overturemaps.org/{RELEASE}"
OUTPUT = Path(__file__).resolve().parents[1] / "site/data/tagus/detail"
SETTLEMENTS = (
    ("alcantara", "Alcántara", "ES", [-6.889, 39.719], [-6.916, 39.704, -6.862, 39.747]),
    ("cedillo", "Cedillo", "ES", [-7.497, 39.650], [-7.568, 39.638, -7.466, 39.681]),
    ("fratel", "Fratel", "PT", [-7.747, 39.627], [-7.824, 39.530, -7.728, 39.646]),
    ("belver", "Belver", "PT", [-7.958, 39.493], [-8.016, 39.451, -7.921, 39.513]),
    ("abrantes", "Abrantes", "PT", [-8.199, 39.463], [-8.224, 39.438, -8.169, 39.491]),
    ("constancia", "Constância", "PT", [-8.337, 39.478], [-8.352, 39.459, -8.312, 39.497]),
    ("vila-nova-da-barquinha", "Vila Nova da Barquinha", "PT", [-8.435, 39.462], [-8.457, 39.436, -8.393, 39.479]),
    ("santarem", "Santarém", "PT", [-8.681, 39.236], [-8.716, 39.201, -8.652, 39.265]),
)
SOURCE = {
    "name": "Overture Maps Foundation · Buildings",
    "attribution": "© Overture Maps Foundation and OpenStreetMap contributors",
    "release": RELEASE,
    "url": f"{CATALOG}/buildings/building/collection.json",
    "license": "ODbL-1.0",
    "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/",
    "attributionUrl": "https://docs.overturemaps.org/attribution/#buildings",
    "heightMethod": "Published height, floors × 3 m, or a 6 m display extrusion.",
}


def box_tuple(box):
    return box["xmin"], box["ymin"], box["xmax"], box["ymax"]


def overlaps(left, right):
    return left[0] <= right[2] and left[2] >= right[0] and left[1] <= right[3] and left[3] >= right[1]


def contained(box, area):
    return box[0] >= area[0] and box[1] >= area[1] and box[2] <= area[2] and box[3] <= area[3]


def catalog_entries():
    with urlopen(CATALOG + "/collections.parquet", timeout=30) as response:
        catalog = pq.read_table(pa.BufferReader(response.read()), columns=["id", "collection", "assets", "bbox"])
    return [
        item for item in catalog.to_pylist()
        if item["collection"] == "building" and any(overlaps(box_tuple(item["bbox"]), s[4]) for s in SETTLEMENTS)
    ]


def relevant_rows(file):
    indices = {file.metadata.schema.column(i).path: i for i in range(file.metadata.num_columns)}
    for i in range(file.metadata.num_row_groups):
        group = file.metadata.row_group(i)
        bounds = tuple(
            getattr(group.column(indices[f"bbox.{key}"]).statistics, limit)
            for key, limit in [("xmin", "min"), ("ymin", "min"), ("xmax", "max"), ("ymax", "max")]
        )
        if any(overlaps(bounds, s[4]) for s in SETTLEMENTS):
            yield i


def geometry_parts(geometry):
    if not geometry.is_valid:
        geometry = make_valid(geometry)
    if geometry.geom_type == "Polygon":
        yield geometry
    elif geometry.geom_type in ("MultiPolygon", "GeometryCollection"):
        for part in geometry.geoms:
            yield from geometry_parts(part)


def extrusion(height, floors):
    if height and math.isfinite(height) and 1 <= height <= 150:
        return round(height, 1), "source"
    if floors and 0 < floors <= 50:
        return floors * 3, "floors"
    return 6, "default"


def consecutive_unique(coordinates):
    points = []
    for point in coordinates:
        if not points or points[-1] != point:
            points.append(point)
    if len(points) > 1 and points[0] == points[-1]:
        points.pop()
    return points


def valid_ring(points):
    if len(set(points)) < 3:
        return None
    polygon = Polygon(points)
    if polygon.is_valid:
        return points
    # Metre-scale coordinate rounding can collapse a narrow corner onto its neighbour.
    repaired = polygon.buffer(0)
    if repaired.is_empty:
        return None
    if repaired.geom_type == "MultiPolygon":
        repaired = max(repaired.geoms, key=lambda part: part.area)
    repaired = orient_polygons(repaired, exterior_cw=True)
    points = consecutive_unique((round(x), round(y)) for x, y in repaired.exterior.coords[:-1])
    if len(set(points)) < 3 or not Polygon(points).is_valid:
        return None
    return points


def display_ring(polygon, west, south):
    centroid = polygon.centroid
    area = polygon.area * 111_320 ** 2 * math.cos(math.radians(centroid.y))
    if area < 8:
        return None
    polygon = orient_polygons(polygon.simplify(0.00001), exterior_cw=True)
    quantized = ((round((x - west) * 100_000), round((y - south) * 100_000)) for x, y in polygon.exterior.coords[:-1])
    return valid_ring(consecutive_unique(quantized))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    datasets = {key: {"L": bounds[0], "B": bounds[1], "n": [], "p": [], "h": []} for key, _, _, _, bounds in SETTLEMENTS}
    counts = {key: Counter() for key in datasets}
    sources = set()
    storage = S3FileSystem(anonymous=True, region="us-west-2", connect_timeout=8, request_timeout=25)
    for item in catalog_entries():
        uri = item["assets"]["aws"]["alternate"]["s3"]["href"]
        with storage.open_input_file(uri.removeprefix("s3://")) as stream:
            file = pq.ParquetFile(stream, pre_buffer=True)
            groups = list(relevant_rows(file))
            print(f"{item['id']}: {len(groups)} row groups", flush=True)
            for group in groups:
                columns = ["bbox", "height", "num_floors", "geometry", "sources"]
                rows = file.read_row_group(group, columns=columns)
                for box, height, floors, geometry, provenance in zip(*(rows[name].to_pylist() for name in columns)):
                    if not box or not geometry:
                        continue
                    for key, _, _, _, bounds in SETTLEMENTS:
                        if not contained(box_tuple(box), bounds):
                            continue
                        for part in geometry_parts(from_wkb(geometry)):
                            ring = display_ring(part, bounds[0], bounds[1])
                            if ring is None:
                                continue
                            h, method = extrusion(height, floors)
                            datasets[key]["n"].append(len(ring))
                            datasets[key]["p"].extend(value for pair in ring for value in pair)
                            datasets[key]["h"].append(h)
                            counts[key][method] += 1
                            sources.update(source["dataset"] for source in (provenance or []) if source and source.get("dataset"))
    manifest = {"schemaVersion": 1, "source": {**SOURCE, "sourceDatasets": sorted(sources)}, "settlements": []}
    if empty := [key for key, bundle in datasets.items() if not bundle["n"]]:
        raise RuntimeError(f"No building footprints for: {', '.join(empty)}")
    for key, name, country, center, bounds in SETTLEMENTS:
        bundle = datasets[key]
        filename = f"buildings-{key}.json"
        write_json(OUTPUT / filename, bundle)
        manifest["settlements"].append({
            "id": key, "name": name, "country": country, "center": center, "bounds": bounds,
            "buildingPath": f"data/tagus/detail/{filename}", "buildingCount": len(bundle["n"]),
            "sourceHeightCount": counts[key]["source"], "floorHeightCount": counts[key]["floors"],
            "defaultHeightCount": counts[key]["default"],
            "estimatedHeightCount": counts[key]["floors"] + counts[key]["default"],
        })
        print(f"{key}: {len(bundle['n'])} footprints, {counts[key]['source']} with source height", flush=True)
    write_json(OUTPUT / "manifest.json", manifest)


if __name__ == "__main__":
    main()
