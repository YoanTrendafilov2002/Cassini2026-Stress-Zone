"""Extract literal Sentinel-1 story evidence and default area measurements."""

import argparse
import base64
import hashlib
import io
import json
import math
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

import numpy as np
from PIL import Image


DATA_DIR = Path(__file__).resolve().parents[1] / "site" / "data" / "tagus" / "story"
PUBLIC_PREFIX = "data/tagus/story"
LAYER_IDS = {"Reservoir": "reservoir", "Downstream": "downstream"}
PHASE_EPOCH = date(2023, 1, 1)
MINIMUM_CHANGE_STEPS = 6


class PlainText(HTMLParser):
    """Recover human-readable source notes without retaining active markup."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in {"br", "p", "div"}:
            self.parts.append(" ")


def plain_text(markup):
    parser = PlainText()
    parser.feed(markup)
    parser.close()
    return " ".join("".join(parser.parts).split())


def read_story(payload):
    text = payload.decode("utf-8-sig")
    prefix = "const D="
    start = text.index(prefix) + len(prefix)
    story, length = json.JSONDecoder().raw_decode(text[start:])
    if not text[start + length:].lstrip().startswith(";const EV=D.event;"):
        raise ValueError("Unexpected story structure around the literal D object")
    if set(layer["name"] for layer in story["layers"]) != set(LAYER_IDS):
        raise ValueError("Expected the reservoir and downstream story layers")
    return story


def write_raster(encoded, relative_name):
    source_bytes = base64.b64decode(encoded, validate=True)
    with Image.open(io.BytesIO(source_bytes)) as image:
        if image.format != "PNG" or image.mode != "L":
            raise ValueError(f"Expected an 8-bit grayscale PNG for {relative_name}")
        readout = np.array(image)
    path = DATA_DIR / relative_name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(source_bytes)
    return f"{PUBLIC_PREFIX}/{relative_name}", readout


def classify_water(pixels, mask, threshold, zero_db_offset, step_db):
    cutoff = math.floor((-threshold - zero_db_offset) / step_db + 0.5) + 1
    water = ((pixels >= cutoff) & (pixels > 0) & (mask > 0)).ravel()
    width = pixels.shape[1]
    # Match the original story's flattened eight-neighbor cleanup exactly.
    neighbors = np.zeros(water.size - 2 * (width + 1), dtype=np.uint8)
    for delta in (-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1):
        start = width + 1 + delta
        neighbors += water[start:start + neighbors.size]
    cleaned = water.copy()
    cleaned[width + 1:-width - 1] &= neighbors >= 4
    return cleaned.reshape(pixels.shape)


def references(scenes, event):
    dates = [date.fromisoformat(scene["d"]) for scene in scenes]
    phases = [(day - PHASE_EPOCH).days % 12 for day in dates]
    for index, day in enumerate(dates):
        earlier = [position for position, previous in enumerate(dates) if previous < min(day, event)]
        same_phase = [position for position in earlier if phases[position] == phases[index]]
        candidates = same_phase or earlier
        yield candidates[-1] if candidates else None


def extract_layer(layer, event, zero_db_offset, step_db):
    name = layer["name"]
    layer_id = LAYER_IDS[name]
    mask_path, mask = write_raster(layer["mask"], f"{layer_id}/occurrence-mask.png")
    height, width = mask.shape
    mask_pixels = int(np.count_nonzero(mask))
    if not mask_pixels:
        raise ValueError(f"The {name} occurrence mask has no included pixels")
    cell_area = layer["cell"]
    frames = []
    water_maps = []
    scene_meta = []
    for original in layer["scenes"]:
        day = date.fromisoformat(original["d"]).isoformat()
        asset_path, pixels = write_raster(original["png"], f"{layer_id}/{day}.png")
        if pixels.shape != mask.shape:
            raise ValueError(f"Raster dimensions differ from the {name} mask on {day}")
        frames.append(pixels)
        water_maps.append(classify_water(pixels, mask, original["thr"], zero_db_offset, step_db))
        scene_meta.append({**original, "png": asset_path})

    for index, ref in enumerate(references(scene_meta, event)):
        scene = scene_meta[index]
        water = water_maps[index]
        water_area = round(int(np.count_nonzero(water)) * cell_area, 6)
        if ref is None:
            scene["stats"] = {
                "referenceDate": None,
                "waterAreaKm2": water_area,
                "referenceAreaKm2": None,
                "newWaterKm2": None,
                "lostWaterKm2": None,
                "pairedAreaKm2": None,
                "pairedCoveragePercent": None,
            }
            continue
        difference = frames[index].astype(np.int16) - frames[ref]
        both_valid = (frames[index] > 0) & (frames[ref] > 0)
        previous = water_maps[ref]
        new_water = both_valid & water & ~previous & (difference >= MINIMUM_CHANGE_STEPS)
        lost_water = both_valid & ~water & previous & (difference <= -MINIMUM_CHANGE_STEPS)
        paired_pixels = int(np.count_nonzero(both_valid & (mask > 0)))

        def area(classification):
            return round(float(np.count_nonzero(classification)) * cell_area, 6)

        scene["stats"] = {
            "referenceDate": scene_meta[ref]["d"],
            "waterAreaKm2": water_area,
            "referenceAreaKm2": area(previous),
            "newWaterKm2": area(new_water),
            "lostWaterKm2": area(lost_water),
            "pairedAreaKm2": round(paired_pixels * cell_area, 6),
            "pairedCoveragePercent": round(100 * paired_pixels / mask_pixels, 4),
        }
    return {**layer, "id": layer_id, "mask": mask_path, "scenes": scene_meta, "width": width, "height": height,
            "maskAreaKm2": round(mask_pixels * cell_area, 6)}


def extract(attachment):
    payload = attachment.read_bytes()
    story = read_story(payload)
    case = story["case"]
    case["foot"] = plain_text(case["foot"])
    case["flow"] = [[plain_text(label), lon, lat] for label, lon, lat in case["flow"]]
    event = date.fromisoformat(story["event"])
    layers = [extract_layer(layer, event, story["g0"], story["gstep"]) for layer in story["layers"]]
    return {
        "schemaVersion": 1,
        **story,
        "source": {
            "attachment": attachment.name,
            "attachmentSha256": hashlib.sha256(payload).hexdigest(),
            "sensor": "Copernicus Sentinel-1 radar",
            "timePrecision": "day",
            "sceneProductIds": None,
            "publicAvailability": None,
            "minimumChangeDb": MINIMUM_CHANGE_STEPS * story["gstep"],
            "defaultThresholdDb": -17,
            "autoFieldNote": "Saved threshold (thr) drives the original story. The auto field preserves its alternate candidate metadata.",
            "referenceRule": "Earlier same-pass phase inferred from dates, with the latest earlier scene as fallback. Scenes without an earlier reference retain water area only.",
            "scope": "User-supplied retrospective scenes and occurrence masks. Product identifiers, acquisition times, orbit metadata and publication times were unspecified.",
        },
        "layers": layers,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("attachment", type=Path)
    args = parser.parse_args()
    result = extract(args.attachment)
    (DATA_DIR / "manifest.json").write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    print(f"Extracted {sum(len(layer['scenes']) for layer in result['layers'])} scenes and {len(result['layers'])} masks.")


if __name__ == "__main__":
    main()
