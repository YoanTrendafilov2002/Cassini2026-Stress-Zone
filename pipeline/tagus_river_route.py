"""Extract the mapped Tagus main stem for the replay map (standard library only)."""

import argparse
import hashlib
import json
import math
import urllib.request
from pathlib import Path


RELATION_ID = 2127463
OSM_URL = f"https://www.openstreetmap.org/relation/{RELATION_ID}"
API_URL = f"https://api.openstreetmap.org/api/0.6/relation/{RELATION_ID}/full.json"
TOLERANCE_METRES = 10
METRES_PER_DEGREE = 111195.08
LONGITUDE_SCALE = METRES_PER_DEGREE * math.cos(math.radians(39.6))
DATA_DIR = Path(__file__).resolve().parents[1] / "site" / "data" / "tagus"


def main_stem(elements):
    relation = next(
        element for element in elements
        if element["type"] == "relation" and element["id"] == RELATION_ID
    )
    points = {
        node["id"]: (node["lon"], node["lat"])
        for node in elements if node["type"] == "node"
    }
    ways = {way["id"]: way["nodes"] for way in elements if way["type"] == "way"}
    chain = []
    for member in relation["members"]:
        if member["type"] != "way" or member["role"] != "main_stream":
            continue
        path = ways[member["ref"]]
        if chain and path[0] != chain[-1]:
            raise ValueError(f"Main-stem way {member['ref']} does not join its upstream way")
        chain.extend(path[1:] if chain else path)
    return relation, [points[node_id] for node_id in chain]


def project(point, start, end):
    dx = (end[0] - start[0]) * LONGITUDE_SCALE
    dy = (end[1] - start[1]) * METRES_PER_DEGREE
    px = (point[0] - start[0]) * LONGITUDE_SCALE
    py = (point[1] - start[1]) * METRES_PER_DEGREE
    norm_squared = dx * dx + dy * dy
    fraction = max(0, min(1, (dx * px + dy * py) / norm_squared)) if norm_squared else 0
    distance = math.hypot(px - fraction * dx, py - fraction * dy)
    return fraction, distance


def snap(point, path):
    projections = [project(point, start, end) for start, end in zip(path, path[1:])]
    index = min(range(len(projections)), key=lambda candidate: projections[candidate][1])
    fraction, distance = projections[index]
    start, end = path[index:index + 2]
    snapped = tuple(a + (b - a) * fraction for a, b in zip(start, end))
    return index, fraction, snapped, distance


def simplify(path):
    keep = {0, len(path) - 1}
    pending = [(0, len(path) - 1)]
    while pending:
        start, end = pending.pop()
        if end <= start + 1:
            continue
        distance, index = max(
            (project(path[index], path[start], path[end])[1], index)
            for index in range(start + 1, end)
        )
        if distance > TOLERANCE_METRES:
            keep.add(index)
            pending.extend([(start, index), (index, end)])
    return [[round(axis, 7) for axis in path[index]] for index in sorted(keep)]


def extract(archive, snapshot):
    elements = json.loads(snapshot)["elements"]
    relation, path = main_stem(elements)
    # The HTTP response includes an API server identifier that varies per request.
    canonical = json.dumps(sorted(elements, key=lambda item: (item["type"], item["id"])),
                           sort_keys=True, separators=(",", ":")).encode("utf-8")
    positions = {asset["id"]: snap((asset["lon"], asset["lat"]), path) for asset in archive["assets"]}
    features = []
    for connection in archive["connections"]:
        upstream, downstream = connection["from"], connection["to"]
        start_index, start_fraction, start, _ = positions[upstream]
        end_index, end_fraction, end, _ = positions[downstream]
        if (start_index, start_fraction) >= (end_index, end_fraction):
            raise ValueError(f"The reach {upstream} to {downstream} does not run downstream")
        # Preserve both snapped endpoints so consecutive reaches share a point.
        vertices = [start, *path[start_index + 1:end_index + 1], end]
        features.append({
            "type": "Feature",
            "properties": {"from": upstream, "to": downstream},
            "geometry": {"type": "LineString", "coordinates": simplify(vertices)},
        })
    return {
        "type": "FeatureCollection",
        "name": "Tagus main stem from Alcántara to Almourol",
        "source": {
            "title": "OpenStreetMap Tagus River waterway relation",
            "attribution": "© OpenStreetMap contributors",
            "url": OSM_URL,
            "license": "ODbL 1.0",
            "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/",
            "relationId": RELATION_ID,
            "relationVersion": relation["version"],
            "relationTimestamp": relation["timestamp"],
            "sourceElementsSha256": hashlib.sha256(canonical).hexdigest(),
            "simplificationToleranceMetres": TOLERANCE_METRES,
        },
        "snapDistanceMetres": {site: round(position[3], 1) for site, position in positions.items()},
        "features": features,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, help="Use a saved OpenStreetMap full relation JSON")
    args = parser.parse_args()
    if args.snapshot:
        snapshot = args.snapshot.read_bytes()
    else:
        request = urllib.request.Request(API_URL, headers={"User-Agent": "Cassini Tagus route extraction"})
        with urllib.request.urlopen(request, timeout=40) as response:
            snapshot = response.read()
    archive = json.loads((DATA_DIR / "archive.json").read_text(encoding="utf-8"))
    route = extract(archive, snapshot)
    serialized = json.dumps(route, ensure_ascii=False, separators=(",", ":")) + "\n"
    (DATA_DIR / "river-route.geojson").write_bytes(serialized.encode("utf-8"))


if __name__ == "__main__":
    main()
