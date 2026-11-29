#!/usr/bin/env python3
"""Reproduce the Novo Selo–Ruse discharge fit from public EAEMDR tables."""

import argparse
from datetime import date, datetime, timedelta
from hashlib import sha256
import json
from math import exp, expm1, sqrt
from pathlib import Path
import re
from statistics import correlation, fmean
from urllib.request import urlopen

from pypdf import PdfReader


SOURCE = "Executive Agency for Exploration and Maintenance of the Danube River (EAEMDR)"
SOURCE_ROOT = "https://www.appd-bg.org/documents/kpetrov/"
SOURCE_TERMS = "https://www.appd-bg.org/pages-en?id=opendata"
STATIONS = {"novoSelo": 833.6, "ruse": 495.6}
PDFS = {
    2024: {
        "novoSelo": ("14_Apr_2026_13_15_31_Novo_selo_2024.pdf",
                     "9aaabe54c1895199bec2c41f3ac9a0fa65bbd62a6881b105236c293aad5f6330"),
        "ruse": ("14_Apr_2026_13_48_56_Ruse_2024.pdf",
                 "ed61f5b9df6f73132801b15c5d59513db59fa3c5ab7da5ff448cdc7e6f33289a"),
    },
    2025: {
        "novoSelo": ("14_Apr_2026_13_15_13_Novo_selo_2025.pdf",
                     "17262bc27b4227b04677256b0f34a45b663e0a810c535eff253a9bc186fe5592"),
        "ruse": ("14_Apr_2026_13_48_52_Ruse_2025.pdf",
                 "0e9e6bd2ec3b9f53d3d92a33822f0865c9192529579344c2af3d712c7f188a51"),
    },
}
ROWS = re.compile(r"(?m)^[ \t]*(\d{2}\.\d{2}\.\d{4})[ \t]+-?\d+[ \t]+(\d+)(?=[ \t]|$)")
SPIN_UP_DAYS = 11


def read_daily_flows(year, reference, cache):
    name, expected_hash = reference
    path = cache / name
    if not path.exists():
        with urlopen(SOURCE_ROOT + name, timeout=30) as response:
            payload = response.read()
        if sha256(payload).hexdigest() != expected_hash:
            raise ValueError(f"EAEMDR source has changed: {name}")
        path.write_bytes(payload)
    if sha256(path.read_bytes()).hexdigest() != expected_hash:
        raise ValueError(f"Unexpected source file: {path}")
    text = "\n".join(page.extract_text() for page in PdfReader(path).pages)
    pairs = [(datetime.strptime(day, "%d.%m.%Y").date(), int(flow)) for day, flow in ROWS.findall(text)]
    flows = dict(pairs)
    jan_1 = date(year, 1, 1)
    days = [jan_1 + timedelta(days=index) for index in range((date(year + 1, 1, 1) - jan_1).days)]
    if len(pairs) != len(days) or set(flows) != set(days):
        raise ValueError(f"Expected one discharge on each date in {name}")
    return days, [flows[day] for day in days]


def route_flows(flows, lag_days, storage_days):
    # Translating a daily block by a fractional day splits its volume across two blocks.
    whole_days = int(lag_days)
    fraction = lag_days - whole_days
    lagged = []
    for day in range(len(flows)):
        newer = flows[max(0, day - whole_days)]
        older = flows[max(0, day - whole_days - 1)]
        lagged.append((1 - fraction) * newer + fraction * older)
    if storage_days == 0:
        return lagged

    # Exact change in linear storage with constant mean inflow over one day.
    decay = exp(-1 / storage_days)
    fraction_released = -expm1(-1 / storage_days)
    storage = lagged[0] * storage_days
    outflows = []
    for inflow in lagged:
        next_storage = decay * storage + fraction_released * storage_days * inflow
        outflows.append(inflow + (storage - next_storage))
        storage = next_storage
    return outflows


def daily_changes(flows):
    return [flows[index] - flows[index - 1] for index in range(SPIN_UP_DAYS, len(flows))]


def rmse(observed, predicted):
    return sqrt(fmean((estimate - actual) ** 2 for actual, estimate in zip(observed, predicted, strict=True)))


def score(observed, predicted):
    return {
        "dailyChangeRmseCms": round(rmse(observed, predicted), 2),
        "dailyChangePearsonR": round(correlation(observed, predicted), 4),
        "daysCompared": len(observed),
    }


def build(cache):
    evidence = {}
    for year, references in PDFS.items():
        dates, upstream = read_daily_flows(year, references["novoSelo"], cache)
        _, downstream = read_daily_flows(year, references["ruse"], cache)
        evidence[year] = (dates, upstream, downstream)

    _, upstream, downstream = evidence[2024]
    observed_changes = daily_changes(downstream)
    candidates = []
    for lag in range(33):
        for storage in range(25):
            lag_days, storage_days = lag / 8, storage / 8
            routed = route_flows(upstream, lag_days, storage_days)
            error = rmse(observed_changes, daily_changes(routed))
            candidates.append((error, lag_days, storage_days))
    best_error, best_lag, best_storage = min(candidates)
    _, best_pure_lag, _ = min(candidate for candidate in candidates if candidate[2] == 0)
    near_fit = [(lag, storage) for error, lag, storage in candidates if error <= 1.15 * best_error]
    lag_span = [min(lag for lag, _ in near_fit) * 24, max(lag for lag, _ in near_fit) * 24]
    centroid_span = [min(lag + storage for lag, storage in near_fit) * 24,
                     max(lag + storage for lag, storage in near_fit) * 24]

    results = {}
    for year, (_, start, finish) in evidence.items():
        changes = daily_changes(finish)
        results[year] = {
            "lagAndK": score(changes, daily_changes(route_flows(start, best_lag, best_storage))),
            "sameDay": score(changes, daily_changes(start)),
            "fittedPureDelay": score(changes, daily_changes(route_flows(start, best_pure_lag, 0))),
            "threeDayDelay": score(changes, daily_changes(route_flows(start, 3, 0))),
        }

    return {
        "source": SOURCE,
        "terms": SOURCE_TERMS,
        "processing": ("Published daily discharge values extracted from EAEMDR tables and paired by date. "
                       "The project is responsible for the extraction, fit and derived estimates."),
        "units": "m³/s",
        "stationRiverKm": STATIONS,
        "referenceDistanceKm": round(STATIONS["novoSelo"] - STATIONS["ruse"], 1),
        "calibration": {
            "year": 2024,
            "holdoutYear": 2025,
            "warmUpDays": SPIN_UP_DAYS,
            "gridStepHours": 3,
            "maxLagHours": 96,
            "maxKHours": 72,
            "lagHours": best_lag * 24,
            "kHours": best_storage * 24,
            "fittedPureDelayHours": best_pure_lag * 24,
            "sensitivity": {
                "candidateCount": len(near_fit),
                "maxErrorRatio": 1.15,
                "lagHours": lag_span,
                "centroidHours": centroid_span,
            },
            "scores": results,
        },
        "observations": {
            year: {
                "sources": {station: {"url": SOURCE_ROOT + name, "sha256": digest}
                            for station, (name, digest) in PDFS[year].items()},
                "columns": ["date", "novoSelo", "ruse"],
                "rows": [[day.isoformat(), first, second]
                         for day, first, second in zip(dates, upstream, downstream, strict=True)],
            } for year, (dates, upstream, downstream) in evidence.items()
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path, help="Directory for source PDFs downloaded from EAEMDR")
    parser.add_argument("--output", type=Path,
                        default=Path(__file__).resolve().parents[1] / "site/data/ruse/release-calibration.json")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    result = build(args.cache)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(result["calibration"], indent=2))


if __name__ == "__main__":
    main()
