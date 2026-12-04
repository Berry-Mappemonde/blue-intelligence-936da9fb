#!/usr/bin/env python3
"""Extract HURDAT2 Atlantic major hurricanes in Caribbean + US East boxes.

Source: NOAA NHC HURDAT2 Atlantic
https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

SOURCE_URL = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2025-092326.txt"
REQUIRED_NAMES = {
    "MARIA": 2017,
    "IRMA": 2017,
    "SANDY": 2012,
    "HUGO": 1989,
    "GEORGES": 1998,
    "FIONA": 2022,
    "IRENE": 2011,
}
BOXES = [
    {"id": "caribbean-pr-usvi", "name": "Caribbean / Puerto Rico / USVI", "west": -72.0, "east": -58.0, "south": 10.0, "north": 24.0},
    {"id": "us-east-nyc", "name": "US East Coast / NYC", "west": -82.0, "east": -66.0, "south": 30.0, "north": 46.0},
]
MAJOR_MIN_KT = 96  # Cat 3+
# Keep JSON under 250 KiB: required storms keep full tracks; others keep in-box points since 1980.
OTHER_MIN_YEAR = 1980


def parse_lat_lon(lat_s: str, lon_s: str) -> tuple[float, float]:
    mlat = re.match(r"(\d+(?:\.\d+)?)([NS])", lat_s.strip())
    mlon = re.match(r"(\d+(?:\.\d+)?)([EW])", lon_s.strip())
    if not mlat or not mlon:
        raise ValueError(f"{lat_s}/{lon_s}")
    lat = float(mlat.group(1)) * (1 if mlat.group(2) == "N" else -1)
    lon = float(mlon.group(1)) * (1 if mlon.group(2) == "E" else -1)
    return lat, lon


def in_box(lat: float, lon: float, box: dict) -> bool:
    lon_w = -abs(box["west"]) if box["west"] > 0 else box["west"]
    lon_e = -abs(box["east"]) if box["east"] > 0 else box["east"]
    return box["south"] <= lat <= box["north"] and lon_w <= lon <= lon_e


def main() -> int:
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/hurdat2.txt")
    out = Path("src/data/hurdat2-subset.json")
    text = src.read_text(encoding="ascii", errors="replace").splitlines()
    storms: list[dict] = []
    i = 0
    while i < len(text):
        line = text[i].strip()
        if not line:
            i += 1
            continue
        if re.match(r"^[A-Z]{2}\d{6},", line):
            header = line
            parts = [p.strip() for p in header.split(",")]
            sid, name, n = parts[0], parts[1].strip(), int(parts[2])
            i += 1
            track = []
            max_wind = -1
            while i < len(text) and not re.match(r"^[A-Z]{2}\d{6},", text[i].strip()):
                raw = text[i].strip()
                if raw:
                    try:
                        cols = [c.strip() for c in raw.split(",")]
                        if len(cols) < 7:
                            continue
                        date, time_ = cols[0], cols[1]
                        status = cols[3]
                        lat, lon = parse_lat_lon(cols[4], cols[5])
                        wind = int(cols[6]) if cols[6].lstrip("-").isdigit() else -999
                    except (ValueError, IndexError):
                        continue
                    if wind > max_wind:
                        max_wind = wind
                    track.append([date, time_, status, round(lat, 1), round(lon, 1), wind])
                i += 1
            if max_wind >= MAJOR_MIN_KT and track:
                boxes_hit = [b["id"] for b in BOXES if any(in_box(p[3], p[4], b) for p in track)]
                if not boxes_hit:
                    continue
                year = int(sid[-4:])
                required = name.upper() in REQUIRED_NAMES and REQUIRED_NAMES.get(name.upper()) == year
                if required:
                    slim_track = track
                elif year < OTHER_MIN_YEAR:
                    continue
                else:
                    slim_track = [p for p in track if any(in_box(p[3], p[4], b) for b in BOXES)]
                storms.append({
                    "id": sid,
                    "name": name,
                    "year": year,
                    "nEntries": n,
                    "peakWindKt": max_wind,
                    "boxes": boxes_hit,
                    "track": slim_track,
                    "trackScope": "full" if required else "in-box-only",
                })
            continue
        i += 1

    found = {(s["name"].upper(), s["year"]) for s in storms}
    missing = [k for k, y in REQUIRED_NAMES.items() if (k, y) not in found]

    payload = {
        "schema": "blue-intelligence-hurdat2-subset-v1",
        "source": {
            "provider": "NOAA National Hurricane Center",
            "dataset": "HURDAT2 Atlantic",
            "url": SOURCE_URL,
            "retrievedAtUtc": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        },
        "method": {
            "majorThresholdKt": MAJOR_MIN_KT,
            "boxes": BOXES,
            "note": "Storms with peak wind >= 96 kt that have at least one track point inside a box.",
        },
        "requiredStorms": REQUIRED_NAMES,
        "requiredStormsMissing": missing,
        "storms": storms,
    }
    blob = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(blob)
    print("storms", len(storms), "bytes", len(blob), "sha256", hashlib.sha256(blob).hexdigest())
    if missing:
        print("WARNING missing required:", missing)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())