"""Package the saved February 2026 Tagus sources as static replay data.

Run from any directory: python tools/build_tagus_archive.py --source-dir PATH
PATH is the research work directory containing cedillo/, downstream/,
upstream-pt/, upstream-sources/ and satellite/. No network access is needed.
"""

import argparse
import base64
import csv
import json
from datetime import datetime
from pathlib import Path


REPO = Path(__file__).resolve().parents[1]
START = "2026-02-01T00:00:00Z"
END = "2026-02-08T23:00:00Z"
DEFAULT_TIME = "2026-02-05T14:00:00Z"
BELVER_PUBLIC_BY = "2026-02-05T18:40:12Z"
CHT_REPORT = "https://www.chtajo.es/documents/d/guest/informe_episodio_febrero2026-pdf"
APA_VOLUMES = "https://apambiente.pt/destaque2/esclarecimento-apa-sobre-os-caudais-do-rio-tejo"
ALMOUROL_ERDDAP = (
    "https://erddap.colabatlantic.com/erddap/tabledap/RS_PT_Tagus_Almourol.csv?"
    "time,station_name,WLEV,WLEV_QC,RVFL,RVFL_QC&"
    "time%3E=2026-02-01T00%3A00%3A00Z&time%3C2026-02-09T00%3A00%3A00Z"
)
CEMS = "https://mapping.emergency.copernicus.eu/activations/EMSR864/"
SENTINEL_TERMS = "https://ewds.climate.copernicus.eu/licences/ec-sentinel"
GFM_TERMS = "https://global-flood.emergency.copernicus.eu/terms-of-service"
CEMS_TERMS = "https://mapping.emergency.copernicus.eu/terms-and-conditions/"

# WGS84 map positions. Spanish positions are from the SAIH station coordinates.
# The Portuguese gauge points are transformed from APA's national catalogue.
# Portuguese dam points are from EDP's Tejo-Mondego environmental declaration.
ASSETS = [
    {"id": "alcantara", "name": "Alcántara", "kind": "dam", "country": "ES",
     "operator": "Iberdrola", "lat": 39.72597, "lon": -6.87972, "stationId": "E_45"},
    {"id": "cedillo", "name": "Cedillo", "kind": "dam", "country": "ES",
     "operator": "Iberdrola", "lat": 39.66519, "lon": -7.54045, "stationId": "E_47"},
    {"id": "fratel", "name": "Fratel", "kind": "dam", "country": "PT",
     "operator": "EDP", "lat": 39.54417, "lon": -7.80694},
    {"id": "belver", "name": "Belver", "kind": "dam", "country": "PT",
     "operator": "EDP", "lat": 39.48056, "lon": -7.99840},
    {"id": "tramagal", "name": "Tramagal", "kind": "gauge", "country": "PT",
     "operator": "APA", "lat": 39.45159, "lon": -8.22488, "stationId": "17H/02H"},
    {"id": "almourol", "name": "Almourol", "kind": "gauge", "country": "PT",
     "operator": "APA", "lat": 39.46159, "lon": -8.37510, "stationId": "17G/02H"},
]

CONNECTIONS = [
    {"from": "alcantara", "to": "cedillo", "label": "Tagus main stem"},
    {"from": "cedillo", "to": "fratel", "label": "Spain to Portugal"},
    {"from": "fratel", "to": "belver", "label": "Portuguese cascade"},
    {"from": "belver", "to": "tramagal", "label": "Tagus below Belver"},
    {"from": "tramagal", "to": "almourol", "label": "Tagus below the Zêzere confluence"},
]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def read_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def within_window(time):
    return START[:10] <= time[:10] <= END[:10]


def source(name, url, note, **metadata):
    return {"name": name, "url": url, "note": note, **metadata}


def series(id, name, asset_id, quantity, unit, kind, precision, source_id, note, points):
    return {
        "id": id, "name": name, "assetId": asset_id, "quantity": quantity, "unit": unit,
        "kind": kind, "precision": precision, "sourceId": source_id, "note": note,
        "points": points,
    }


def point(time, value, available_at=None, **metadata):
    return {"time": time, "value": float(value), "availableAt": available_at, **metadata}


def build_series(work, sources):
    sources["apa-volumes"] = source(
        "APA · daily Tagus flow volumes", APA_VOLUMES,
        "Tables 1–3, published 2 October 2026. Original daily cutoff and historical public availability are unverified.",
    )
    sources["almourol-erddap"] = source(
        "CoLAB +ATLANTIC ERDDAP · Almourol", ALMOUROL_ERDDAP,
        "Archived hourly stage and discharge. Preserve each quality code and the original UTC time. "
        "The time that the observations became publicly available during the event is unverified. "
        "The dataset requires a citation and asks for prior contact for commercial reuse.",
        termsUrl="https://erddap.colabatlantic.com/erddap/info/RS_PT_Tagus_Almourol/index.html",
        attribution="APA / SNIRH, archived by +ATLANTIC CoLAB.",
    )
    sources["belver-infoagua"] = source(
        "APA InfoÁgua · archived Belver page",
        "https://web.archive.org/web/20260205184012id_/https://infoagua.apambiente.pt/pt/cheias/cheia-detalhe/1627743544",
        "Public by the 5 February 2026 18:40:12 UTC archive capture. Earlier per-record posting times are unverified.",
    )
    sources["fratel-spot"] = source(
        "Notícias do Sorraia · VOST spot readings",
        "https://noticiasdosorraia.sapo.pt/albufeiras-de-belver-e-fratel-estao-a-descarregar-mais-de-7-mil-metros-cubicos-por-segundo/",
        "Contemporaneous article citing VOST. One reported Fratel reading, with the publication time used as the public evidence boundary.",
    )
    daily_cht = read_rows(work / "upstream-sources/native_cht_daily_2026-01-25_to_02-08.csv")
    daily_apa = read_rows(work / "cedillo/apa_tagus_daily_2026-02-01_to_08.csv")
    almourol = [
        row for row in read_rows(work / "downstream/almourol_20260201-08_erddap.csv")
        if row["time"].endswith("Z")
    ]
    belver = read_rows(work / "upstream-pt/belver_hourly_20260203_19_20260205_18_utc.csv")
    reports = read_json(work / "upstream-reports.json")
    fratel_report = next(row for row in reports if row["id"] == "belver-spot")

    records = []
    for dam, code, title in [("alcantara", "E_45", "Alcántara"), ("cedillo", "E_47", "Cedillo")]:
        rows = [row for row in daily_cht if row["station_code"] == code and within_window(row["date_source"])]
        source_id = f"cht-saih-{dam}"
        sources[source_id] = source(
            f"CHT SAIH · {title} {code}", rows[0]["source_url"],
            "Native daily mean total river outflow. Date and units from the provider. Exact day cutoff and original posting time are unverified.",
        )
        records.append(series(
            f"{dam}-outflow-daily", f"{title} daily mean total outflow", dam, "outflow",
            "m³/s", "observed", "day", source_id,
            "Retrospective daily data at provider calendar-date precision.",
            [point(row["date_source"], row["value"]) for row in rows],
        ))

    chart_name = "approximate_timestamp_chart_clock_timezone_unspecified"
    cedillo_chart = read_rows(work / "cedillo/cedillo_cht_hydrograph_digitized_hourly_2026-02-01_to_08.csv")
    alcantara_chart = [
        row for row in read_rows(work / "upstream-sources/cht_upstream_digitized_hourly_2026-01-25_to_02-08.csv")
        if row["station_code"] == "E_45" and within_window(row[chart_name])
    ]
    for dam, title, page, column, rows in [
        ("alcantara", "Alcántara", 179, "approximate_discharge_m3_s", alcantara_chart),
        ("cedillo", "Cedillo", 181, "approximate_cedillo_outflow_m3_s", cedillo_chart),
    ]:
        source_id = f"cht-chart-{dam}"
        sources[source_id] = source(
            f"CHT event report · {title} hydrograph", f"{CHT_REPORT}#page={page}",
            "Published 16 April 2026. Approximate hourly values digitized from the validated chart. "
            "Original chart clock is unspecified. The vertical trace range is digitizing spread.",
        )
        records.append(series(
            f"{dam}-outflow-chart", f"{title} chart-derived outflow", dam, "outflow",
            "m³/s", "digitized", "archive-clock", source_id,
            "Retrospective relative-time series. Clock offset and original posting times are unverified.",
            [point(row[chart_name], row[column], quality=row["trace_quality"],
                   low=float(row["trace_low_m3_s"]), high=float(row["trace_high_m3_s"])) for row in rows],
        ))

    for reservoir, asset_id, quantity in [
        ("Cedillo", "cedillo", "release_volume"),
        ("Belver", "belver", "release_volume"),
        ("Almourol", "almourol", "flow_volume"),
    ]:
        rows = [row for row in daily_apa if row["station"].casefold() == reservoir.casefold()]
        label = "river flow" if asset_id == "almourol" else "released"
        records.append(series(
            f"{asset_id}-volume-daily", f"{reservoir} daily {label} volume", asset_id, quantity,
            "hm³", "observed", "day", "apa-volumes",
            "Date-only observations published in October. Units are integrated daily volume.",
            [point(row["observation_date_source"], row["volume_hm3"]) for row in rows],
        ))

    for quantity, label, unit, column in [
        ("stage", "stage", "m", "WLEV"),
        ("flow", "discharge", "m³/s", "RVFL"),
    ]:
        records.append(series(
            f"almourol-{quantity}-hourly", f"Almourol hourly {label}", "almourol", quantity,
            unit, "observed", "hour", "almourol-erddap",
            "Retrospective UTC samples. Historical issue times and the interpretation of the raw quality code are unverified."
            + (" Gauge datum is unspecified in this archive." if quantity == "stage" else ""),
            [point(row["time"], row[column], quality=int(float(row[f"{column}_QC"]))) for row in almourol
             if row[column].strip().casefold() not in {"", "nan"}],
        ))

    for quantity, label, unit, column in [
        ("outflow", "outflow", "m³/s", "belver_outflow_m3_s"),
        ("inflow", "inflow", "m³/s", "belver_inflow_m3_s"),
        ("elevation", "reservoir elevation", "m", "belver_reservoir_elevation_m"),
    ]:
        records.append(series(
            f"belver-{quantity}-hourly", f"Belver hourly {label}", "belver", quantity,
            unit, "observed", "hour", "belver-infoagua",
            "Individual posting times are unverified. The 5 February archive capture bounds public availability.",
            [point(row["time_utc"], row[column], row["proven_public_by_utc"]) for row in belver],
        ))

    records.append(series(
        "fratel-outflow-spot", "Fratel reported outflow", "fratel", "outflow",
        "m³/s", "context", "hour", "fratel-spot",
        "Single VOST reading cited in contemporaneous reporting. Use as a spot reading with known public evidence.",
        [point(fratel_report["observed"], 6292.2, fratel_report["time"])],
    ))
    return records


def build_events(work, sources):
    original = read_json(work / "replay-events.json")
    upstream = read_json(work / "upstream-reports.json")
    by_label = {row["label"]: row for row in original}
    by_id = {row["id"]: row for row in upstream}

    # The issue, measurement, and corroborating publication clocks stay distinct.
    specifications = [
        ("broad-warning", by_label["Broad flood-risk SMS"], None, ["almourol"]),
        ("early-impacts", by_label["Local flooding already reported"], None, ["tramagal", "almourol"]),
        ("town-warning", by_label["Official warning names downstream towns"], "issue", ["tramagal", "almourol"]),
        ("ems-activation", by_label["Copernicus rapid mapping activated"], "issue", ["almourol"]),
        ("cedillo-bulletin", by_label["Cedillo reported at 1,500 m³/s"], None, ["cedillo"]),
        ("internal-update", by_label["District says it learned upstream discharges had doubled"], None, ["fratel", "belver", "almourol"]),
        ("red-escalation", by_label["Red alert and response coordination"], None, ["tramagal", "almourol"]),
        ("cedillo-surge-bulletin", by_label["Cedillo reported at 5,500 m³/s and rising"], None, ["cedillo"]),
        ("red-public", by_label["Red alert publicly reported by 12:14"], "issue", ["tramagal", "almourol"]),
        ("abrantes-evacuation", by_label["Abrantes evacuation call reported"], "issue", ["tramagal"]),
        ("santarem-evacuation", by_label["Santarém evacuation order reported"], "issue", ["almourol"]),
        ("flood-notice", by_label["Official flood notice issued"], "issue", ["tramagal", "almourol"]),
        ("riverside-sms", by_label["Tagus riverside SMS confirmed"], None, ["tramagal", "almourol"]),
        ("belver-capture", by_label["Belver hourly page captured in public archive"], "issue", ["belver"]),
        ("ems-sentinel-delivery", by_label["Salvaterra Sentinel-1 mapping update delivered"], "issue", ["almourol"]),
        ("tributaries-public", by_id["tributaries-public"], "issue", ["cedillo"]),
        ("cedillo-plan", by_id["cedillo-plan"], "issue", ["cedillo", "fratel"]),
        ("cedillo-elevated", by_id["cedillo-elevated"], "issue", ["cedillo"]),
        ("cedillo-surge", by_id["cedillo-surge"], "issue", ["cedillo"]),
        ("fratel-belver-spot", by_id["belver-spot"], "issue", ["fratel", "belver"]),
    ]
    events = []
    for event_id, row, timing, assets in specifications:
        source_id = {"belver-capture": "belver-infoagua", "fratel-belver-spot": "fratel-spot"}.get(
            event_id, f"event-{event_id}",
        )
        if source_id not in sources:
            sources[source_id] = source(row["label"], row["source"], row["detail"])
        when = row.get("observed", row["time"])
        events.append({
            "id": event_id, "title": row["label"], "time": when,
            "availableAt": row["time"] if timing == "issue" else None,
            "assetIds": assets, "kind": row["kind"], "sourceId": source_id, "note": row["detail"],
        })

    sources["cht-communications"] = source(
        "CHT event report · Annex III", f"{CHT_REPORT}#page=222",
        "Published 16 April 2026. The original log records outgoing messages to APA. "
        "It omits time zone, message contents, receipt times and acknowledgement.",
    )
    clocks = [
        row["send_timestamp_report_clock_timezone_unspecified"]
        for row in read_rows(work / "cedillo/cht_apa_email_send_times_annex_iii.csv")
        if within_window(row["send_timestamp_report_clock_timezone_unspecified"])
    ]
    events.append({
        "id": "cht-apa-communications", "title": "Cross-border messages to APA",
        "time": clocks[0], "availableAt": None, "assetIds": ["cedillo", "fratel", "belver"],
        "kind": "operator", "precision": "archive-clock", "sourceId": "cht-communications",
        "note": f"{len(clocks)} outgoing messages in the replay window. The first was logged at 21:09 "
                "on 2 February on the original report clock. Delivery and contents are unverified.",
        "sendTimes": clocks,
    })
    return sorted(events, key=lambda event: event["time"])


def image_record(frame_id, frame, bounds, sensor, name, source_id, note, available_at, time_proxy_at):
    return {
        "id": frame_id, "sensor": sensor, "name": name, "acquiredFrom": frame["observed_from"],
        "acquiredTo": frame["observed_to"], "availableAt": available_at, "timeProxyAt": time_proxy_at,
        "coverage": frame["coverage"], "area": frame["area"], "bounds": bounds,
        "image": f"data/tagus/{frame_id}.png", "sourceId": source_id, "note": note,
        "sourceAssets": frame["assets"], "tiles": frame.get("tiles", []),
    }


def build_imagery(work, sources):
    satellite = read_json(work / "satellite/frames.json")
    if satellite["errors"]:
        raise ValueError("The saved GFM extraction contains errors")
    bounds = satellite["bounds"]
    sources["gfm"] = source(
        "Copernicus Emergency Management Service · Global Flood Monitoring",
        "https://extwiki.eodc.eu/GFM/PUM/Products",
        "Sentinel‑1-derived observed flood class, clipped and reprojected to the lower Tagus. "
        "EODC created is the catalogue creation timestamp for the last tile in each mosaic. "
        "Original public delivery time is unverified.",
        termsUrl=GFM_TERMS, attribution="Contains modified Copernicus Emergency Management Service information (2026).",
    )
    sources["emsr864"] = source(
        "Copernicus Rapid Mapping · EMSR864 AOI03", CEMS,
        "Published delineation derived from ICEYE. The CEMS product delivery timestamp is available. "
        "This local derivative covers only the intersection of the mapped AOI and its source footprint.",
        termsUrl=CEMS_TERMS, attribution="© European Union, Copernicus Emergency Management Service, 2026, EMSR864.",
    )
    imagery = []
    images = {}
    for frame in satellite["frames"]:
        frame_id = f"gfm-{frame['name'].lower().replace(' ', '-')}"
        imagery.append(image_record(
            frame_id, frame, bounds, "Sentinel-1", f"Sentinel‑1 GFM {frame['name']}", "gfm",
            "Blue marks detected floodwater. Gray marks the background class. Dark areas have no displayed result. "
            "Coverage is the fraction of this grid with a GFM tile value. Flood area is approximate and local to these bounds.",
            None, frame["available"],
        ))
        images[frame_id] = frame["image"]

    cems = read_json(work / "satellite/cems-frame.json")
    frame_id = "emsr864-aoi03-iceye"
    imagery.append(image_record(
        frame_id, cems, bounds, "ICEYE", "ICEYE · Copernicus Rapid Mapping", "emsr864",
        "Partial footprint of the Salvaterra de Magos delineation. Blue marks mapped floodwater, "
        "gray is inside mapped coverage and dark is outside. Area is clipped to the replay bounds.",
        cems["available"], None,
    ))
    images[frame_id] = cems["image"]

    for item in read_json(work / "satellite/sentinel2-gap-catalog.json")["features"]:
        property_data = item["properties"]
        source_id = f"earthsearch-{item['id'].lower()}"
        item_url = next(link["href"] for link in item["links"] if link["rel"] == "self")
        sources[source_id] = source(
            f"Earth Search · {item['id']}", item_url,
            "Sentinel‑2 L2A catalogue metadata; the cloud percentage applies to the whole tile. "
            "The catalogue created timestamp is a proxy for product metadata timing.",
            termsUrl=SENTINEL_TERMS, attribution="Contains Copernicus Sentinel data (2026).",
        )
        cloud = round(property_data["eo:cloud_cover"], 1)
        sensing_time = property_data["datetime"]
        imagery.append({
            "id": item["id"].lower(), "name": f"Sentinel‑2 {item['id'].split('_')[1]} · cloud context",
            "sensor": "Sentinel-2", "acquiredFrom": sensing_time, "acquiredTo": sensing_time,
            "availableAt": None, "timeProxyAt": property_data.get("created"), "coverage": None, "area": None,
            "bounds": item["bbox"], "image": None, "sourceId": source_id, "cloudCover": cloud,
            "granuleId": item["id"], "note": f"{cloud:g}% cloud across the tile. Catalogue context only. "
                                               "A flood mask and local valid coverage are unverified.",
        })
    return sorted(imagery, key=lambda frame: frame["acquiredFrom"]), images


def check_archive(archive, images):
    asset_ids = {asset["id"] for asset in archive["assets"]}
    known_sources = set(archive["sources"])
    assert all(edge["from"] in asset_ids and edge["to"] in asset_ids for edge in archive["connections"])
    assert len({row["id"] for row in archive["series"]}) == len(archive["series"])
    for row in archive["series"]:
        assert row["assetId"] in asset_ids and row["sourceId"] in known_sources and row["points"]
        times = [point["time"] for point in row["points"]]
        assert times == sorted(set(times))
        if row["precision"] == "archive-clock":
            assert all(datetime.fromisoformat(time).tzinfo is None for time in times)
        if row["precision"] == "day":
            assert all(len(time) == 10 for time in times)
        for point in row["points"]:
            known = point.get("availableAt")
            if known:
                assert datetime.fromisoformat(point["time"]) <= datetime.fromisoformat(known)
            if row["sourceId"] == "belver-infoagua":
                assert known == BELVER_PUBLIC_BY
    for row in archive["events"]:
        assert set(row["assetIds"]) <= asset_ids and row["sourceId"] in known_sources
        if row["availableAt"]:
            assert datetime.fromisoformat(row["time"]) <= datetime.fromisoformat(row["availableAt"])
    assert len(images) == 8
    for frame in archive["imagery"]:
        assert frame["sourceId"] in known_sources
        assert bool(frame["image"]) == (frame["id"] in images)
        sensing_end = datetime.fromisoformat(frame["acquiredTo"])
        assert datetime.fromisoformat(frame["acquiredFrom"]) <= sensing_end
        for timestamp in (frame["availableAt"], frame["timeProxyAt"]):
            if timestamp:
                assert sensing_end <= datetime.fromisoformat(timestamp)
        if frame["sourceId"] == "gfm":
            assert frame["timeProxyAt"] and frame["availableAt"] is None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, required=True, help="Path to the saved research work directory")
    parser.add_argument("--output-dir", type=Path, default=REPO / "site/data/tagus")
    args = parser.parse_args()
    work = args.source_dir
    source_catalog = {
        "route": source(
            "APA · Tagus basin and flood control stations",
            "https://sniambgeoviewer.apambiente.pt/GeoDocs/geoportaldocs/Planos/PGRH5-Tejo/RB/pgrhtejo_p2.pdf",
            "Tagus main-stem cascade and flood sections. Zêzere joins between Tramagal and Almourol.",
        ),
        "operator-es": source(
            "Iberdrola · Tagus portfolio", "https://www.iberdrolaespana.com/conocenos/lineas-negocios/energia-hidroelectrica/cuenca-tajo",
            "Alcántara and Cedillo operator.",
        ),
        "operator-pt": source(
            "APA EMAS · EDP Tejo-Mondego", "https://emas.apambiente.pt/content/edp_tejo_mondego",
            "Fratel and Belver operator.",
            coordinatesUrl="https://www.edp.com/sites/default/files/declaracao_ambiental_2016_tejomondego.pdf",
        ),
    }
    series_data = build_series(work, source_catalog)
    events = build_events(work, source_catalog)
    imagery, images = build_imagery(work, source_catalog)
    archive = {
        "schemaVersion": 1, "start": START, "end": END, "defaultTime": DEFAULT_TIME,
        "assets": ASSETS, "connections": CONNECTIONS, "series": series_data, "events": events,
        "imagery": imagery, "sources": source_catalog,
    }
    check_archive(archive, images)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for frame_id, encoded in images.items():
        png = base64.b64decode(encoded, validate=True)
        if not png.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"Invalid PNG signature for {frame_id}")
        (args.output_dir / f"{frame_id}.png").write_bytes(png)
    (args.output_dir / "archive.json").write_text(
        json.dumps(archive, ensure_ascii=False, allow_nan=False, indent=2) + "\n",
        encoding="utf-8", newline="\n",
    )
    print(f"{len(series_data)} series, {len(events)} events, {len(imagery)} imagery entries, {len(images)} PNGs")


if __name__ == "__main__":
    main()
