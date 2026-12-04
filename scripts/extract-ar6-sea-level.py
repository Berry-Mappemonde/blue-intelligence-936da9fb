#!/usr/bin/env python3
"""Extract IPCC AR6 tide-gauge relative sea level summaries (median + 17–83 % quantiles).

Source: IPCC AR6 Sea Level Projections (Zenodo 6382554, DOI 10.5281/zenodo.6382554).
Data access: Google Cloud Storage FACTS tide-gauge workflow wf_1e (medium confidence),
  scenarios ssp245 (SSP2-4.5) and ssp585 (SSP5-8.5), horizons 2050 and 2100.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

import numpy as np
import xarray as xr

ZENODO = "https://doi.org/10.5281/zenodo.6382554"
GCS_BASE = (
    "https://storage.googleapis.com/ar6-lsl-simulations-public-standard/"
    "tide-gauges/full_sample_workflows/wf_1e"
)

# NOAA CO-OPS station id → (AR6 location_list name, AR6 location id, lat, lon)
STATIONS = {
    "9755371": ("SAN_JUAN", 1001, 18.46, -66.11),
    "9751639": ("CHARLOTTE_AMALIE", 1393, 18.34, -64.92),
    "9759110": ("MAGUEYES_ISLAND", 759, 17.97, -67.05),
    "8518750": ("NEW_YORK", 12, 40.70, -74.01),
    "8519483": ("BERGEN_POINT", 1637, 40.64, -74.14),
    "8510560": ("MONTAUK", 519, 41.05, -71.96),
    "8724580": ("KEY_WEST", 188, 24.55, -81.81),
    "8723214": ("VIRGINIA_KEY", 1858, 25.73, -80.16),
}

SCENARIOS = {
    "SSP2-4.5": "ssp245",
    "SSP5-8.5": "ssp585",
}
HORIZONS = (2050, 2100)


def pct(samples_mm: np.ndarray) -> dict[str, float | None]:
    if samples_mm.size == 0 or not np.isfinite(samples_mm).any():
        return {"medianM": None, "p17M": None, "p83M": None}
    s = samples_mm.astype(float)
    return {
        "medianM": round(float(np.median(s)) / 1000.0, 4),
        "p17M": round(float(np.percentile(s, 17)) / 1000.0, 4),
        "p83M": round(float(np.percentile(s, 83)) / 1000.0, 4),
    }


def main() -> int:
    out_path = "src/data/ar6-sea-level.json"
    extracted = []
    unavailable = []

    for scenario_label, scenario_id in SCENARIOS.items():
        url = f"{GCS_BASE}/{scenario_id}/total-workflow.zarr"
        ds = xr.open_dataset(url, engine="zarr", chunks="auto")
        for noaa_id, (ar6_name, ar6_loc, lat, lon) in STATIONS.items():
            try:
                series = ds.sel(locations=ar6_loc)["sea_level_change"].sel(years=list(HORIZONS)).compute().values
            except Exception as exc:  # noqa: BLE001
                unavailable.append({"noaaId": noaa_id, "scenario": scenario_label, "reason": str(exc)})
                continue
            for i, year in enumerate(HORIZONS):
                stats = pct(series[:, i])
                extracted.append({
                    "noaaStationId": noaa_id,
                    "name": ar6_name,
                    "ar6LocationId": ar6_loc,
                    "lat": lat,
                    "lon": lon,
                    "scenario": scenario_label,
                    "year": year,
                    "kind": "computed",
                    "unit": "m",
                    "relativeSeaLevelChange": stats,
                    "source": {
                        "dataset": "IPCC AR6 Sea Level Projections",
                        "doi": "10.5281/zenodo.6382554",
                        "url": ZENODO,
                        "workflow": "wf_1e (medium confidence)",
                        "variable": "sea_level_change (mm ASL change vs 1995–2014 baseline in FACTS archive)",
                    },
                    "formula": "median / p17 / p83 of 20,000 Monte Carlo samples at the tide-gauge location, converted mm→m",
                })

    payload = {
        "schema": "blue-intelligence-ar6-sea-level-v1",
        "retrievedAtUtc": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "zenodoDoi": "10.5281/zenodo.6382554",
        "zenodoRecord": "6382554",
        "stationsRequested": list(STATIONS.keys()),
        "projections": extracted,
        "unavailable": unavailable,
        "notes": {
            "8518750": "NOAA The Battery (8518750) mapped to AR6 NEW_YORK location id 12 (PSMSL co-location).",
        },
    }
    blob = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    with open(out_path, "wb") as fh:
        fh.write(blob)
    print("rows", len(extracted), "bytes", len(blob), "sha256", hashlib.sha256(blob).hexdigest())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())