"""Extract the Danube main channel from Iron Gate II to the Giurgiu gauge."""

import argparse
import hashlib
import json
import math
import urllib.request
from pathlib import Path


RELATION_ID = 89652
API_URL = f"https://api.openstreetmap.org/api/0.6/relation/{RELATION_ID}/full.json"
OUTPUT = Path(__file__).resolve().parents[1] / "site" / "data" / "ruse" / "release-route.json"
SPILLWAY_WAY = 874045374
END_SECTION_WAY = 13698876
GIURGIU = (25.9645, 43.8693)
RUSE_PORT = (25.949764, 43.852656)
LOCKS = "https://www.viadonau.org/en/economy/the-danube-transport-axis/locks"
PORTS = "https://www.danubecommission.org/dc/en/danube-navigation/danube-ports-map/"
GIURGIU_SOURCE = "https://www.danubehis.org/results/RO42027_HYDRO"
RUSE_SOURCE = "https://www.appd-bg.org/documents/kpetrov/14_Apr_2026_13_48_56_Ruse_2024.pdf"
CHAINAGE_SOURCE = "https://www.danubegis.org/system/files/DanubeGIS_DataUpload_Guidance_v5-1.pdf"


def distance_km(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    haversine = (math.sin((lat2 - lat1) / 2) ** 2
                 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2)
    return 6371.0088 * 2 * math.asin(math.sqrt(min(1, haversine)))


def snap(point, path):
    scale = math.cos(math.radians(point[1]))
    candidates = []
    for i, (a, b) in enumerate(zip(path, path[1:])):
        dx, dy = (b[0] - a[0]) * scale, b[1] - a[1]
        px, py = (point[0] - a[0]) * scale, point[1] - a[1]
        squared_length = dx * dx + dy * dy
        if squared_length == 0:
            continue
        fraction = min(1, max(0, (px * dx + py * dy) / squared_length))
        projected = (round(a[0] + (b[0] - a[0]) * fraction, 7),
                     round(a[1] + (b[1] - a[1]) * fraction, 7))
        candidates.append((distance_km(point, projected), i, projected))
    offset, index, projected = min(candidates)
    if offset > 1:
        raise ValueError(f"Reference {point} is more than one kilometre from the main channel")
    return index, projected, offset


def cumulative_km(path):
    distance = 0
    values = [distance]
    for a, b in zip(path, path[1:]):
        distance += distance_km(a, b)
        values.append(distance)
    return values


def extract(snapshot):
    elements = json.loads(snapshot)["elements"]
    relation = next(item for item in elements if item["type"] == "relation" and item["id"] == RELATION_ID)
    nodes = {item["id"]: (item["lon"], item["lat"]) for item in elements if item["type"] == "node"}
    ways = {item["id"]: item for item in elements if item["type"] == "way"}
    chain = [member["ref"] for member in relation["members"]
             if member["type"] == "way" and member["role"] == "main_stream"]
    start = chain.index(SPILLWAY_WAY)
    end = chain.index(END_SECTION_WAY, start)
    spillway = ways[SPILLWAY_WAY]
    if spillway["tags"].get("usage") != "spillway":
        raise ValueError("Start reference no longer identifies the Iron Gate II spillway")
    used_ways = chain[start + 1:end + 1]
    used_nodes = [spillway["nodes"][-1]]
    for way_id in used_ways:
        way_nodes = ways[way_id]["nodes"]
        if way_nodes[0] != used_nodes[-1]:
            raise ValueError(f"A gap or reverse direction precedes OSM way {way_id}")
        used_nodes.extend(way_nodes[1:])
    path = [nodes[node_id] for node_id in used_nodes]
    end_index, end_point, end_offset = snap(GIURGIU, path)
    ruse_index, ruse_point, ruse_offset = snap(RUSE_PORT, path)
    if ruse_index > end_index:
        raise ValueError("The Ruse reference falls downstream of the Giurgiu endpoint")
    coordinates = [*path[:end_index + 1], end_point]
    distance = cumulative_km(coordinates)
    ruse_distance = distance[ruse_index] + distance_km(coordinates[ruse_index], ruse_point)
    if not 0 < ruse_distance < distance[-1] or abs(distance[-1] - 370) > 370 * .02:
        raise ValueError("Extracted route differs from the official kilometre order or length")

    source_elements = [[way, ways[way]["version"], ways[way]["nodes"]] for way in [SPILLWAY_WAY, *used_ways]]
    source_coordinates = [[node_id, nodes[node_id]] for node_id in used_nodes]
    source_hash = hashlib.sha256(json.dumps([source_elements, source_coordinates], separators=(",", ":")).encode()).hexdigest()
    receptor = {"name": "Giurgiu", "riverKm": 493, "coordinates": end_point,
                "stationCoordinates": GIURGIU, "snapDistanceMetres": round(end_offset * 1000, 1),
                "distanceKm": round(distance[-1], 6), "sourceUrl": GIURGIU_SOURCE}
    return {
        "schemaVersion": 1,
        "name": "Danube main channel from Iron Gate II to Ruse–Giurgiu",
        "crs": "EPSG:4326",
        "distanceKm": round(distance[-1], 6),
        "navigationDistanceKm": 370,
        "coordinates": coordinates,
        "start": {"name": "Iron Gate II", "riverKm": 863, "coordinates": coordinates[0],
                  "distanceKm": 0, "reference": "Main-channel exit of the mapped spillway", "sourceUrl": LOCKS},
        "end": receptor,
        "stations": [{"name": "Ruse", "riverKm": 495.6, "coordinates": ruse_point,
                      "distanceKm": round(ruse_distance, 6), "sourceUrl": RUSE_SOURCE,
                      "reference": "Approximate cross-section projected from the Ruse port reference",
                      "referenceCoordinates": RUSE_PORT, "referenceRiverKm": 495.52, "referenceUrl": PORTS,
                      "snapDistanceMetres": round(ruse_offset * 1000, 1)}, receptor],
        "source": {
            "title": "OpenStreetMap Danube River main-stream relation",
            "url": f"https://www.openstreetmap.org/relation/{RELATION_ID}",
            "apiUrl": API_URL,
            "attribution": "© OpenStreetMap contributors",
            "license": "ODbL 1.0",
            "licenseUrl": "https://www.openstreetmap.org/copyright",
            "chainageUrl": CHAINAGE_SOURCE,
            "relationId": RELATION_ID,
            "relationVersion": relation["version"],
            "relationTimestamp": relation["timestamp"],
            "sourceElementsSha256": source_hash,
            "wayIds": used_ways,
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, help="Use a saved OpenStreetMap full relation JSON")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if args.snapshot:
        snapshot = args.snapshot.read_bytes()
    else:
        request = urllib.request.Request(API_URL, headers={"User-Agent": "tanDAM Danube route extraction"})
        with urllib.request.urlopen(request, timeout=40) as response:
            snapshot = response.read()
    route = extract(snapshot)
    args.output.write_text(json.dumps(route, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(route['coordinates'])} river coordinates, {route['distanceKm']:.3f} km")


if __name__ == "__main__":
    main()
