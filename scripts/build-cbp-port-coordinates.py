#!/usr/bin/env python3
"""Rebuild the 19 CFR 101.3 coordinate fixture and the pr-usvi port snapshot.

The port names and limits come from the committed eCFR HTML. Coordinates are
copied from NOAA CO-OPS or from the first point of a USGS GNIS query. Nothing
in this script invents a coordinate. A Marine Regions MRGID and a licence
string are not in those sources, so Puerto Rico and U.S. Virgin Islands
features record them as "unavailable". The pr-usvi places-v1 file is also
copied into the recorded place-snapshot fixture.

Bundled place snapshots other than pr-usvi are not written. In particular
public/data/places-v1/ny-floodnet/port.json is left untouched. Its sixteen
CBP ports record mrgid and licence as the literal "unavailable"; this script
must not invent Marine Regions ids or rewrite that file. The world port
snapshot is rebuilt by scripts/build-world-port-snapshot.ts, which has its
own one-file allowlist and does not write ny-floodnet. When a feature is
merged into pr-usvi, an existing mrgid or licence other than "unavailable"
is kept.
"""

from __future__ import annotations

import ast
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML_PATH = ROOT / "src/lib/fixtures/ecfr-19-cfr-101-3.html"
FIXTURE_PATH = ROOT / "src/lib/fixtures/cbp-port-coordinates.json"
RECORDED_SNAPSHOT = ROOT / "src/lib/fixtures/ports-pr-usvi-snapshot.json"
PR_USVI_PORT_SNAPSHOT = ROOT / "public/data/places-v1/pr-usvi/port.json"
RETRIEVED = "2026-12-06"
ECFR_URL = "https://www.ecfr.gov/current/title-19/chapter-I/part-101/section-101.3"
ECFR_RENDERER = "https://www.ecfr.gov/api/renderer/v1/content/enhanced/2026-12-01/title-19?section=101.3"
NOAA_LIST = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions"
GNIS_LAYER = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/3/query"
USER_AGENT = "Blue-Intelligence/1.0 (scientific geocode; AGU2026)"

# (b)(1) ports whose published NOAA tide-prediction station name is the port.
NOAA_STATIONS = {
    ("Puerto Rico", "Aguadilla"): "9759412",
    ("Puerto Rico", "Fajardo"): "9753216",
    ("Puerto Rico", "Guanica"): "9758627",
    ("Puerto Rico", "Mayaguez"): "9759394",
    ("Puerto Rico", "Ponce"): "9757487",
    ("Puerto Rico", "San Juan"): "9755371",
    ("Virgin Islands, U.S.", "Charlotte Amalie, St. Thomas"): "9751639",
    ("Virgin Islands, U.S.", "Christiansted, St. Croix"): "9751364",
    ("Virgin Islands, U.S.", "Coral Bay, St. John"): "9751373",
    ("Virgin Islands, U.S.", "Cruz Bay, St. John"): "9751472",
    ("Virgin Islands, U.S.", "Frederiksted, St. Croix"): "9751584",
    ("New York", "Albany"): "8518995",
    ("New York", "New York"): "8518750",
    ("New York", "New York/Newark"): "8530884",
}

# (b)(1) ports with no NOAA station of the same name. gaz_id is the populated place.
GNIS_PLACES = {
    ("Puerto Rico", "Humacao"): 1611101,
    ("Puerto Rico", "Jobos"): 1611738,
    ("New York", "Alexandria Bay"): 942309,
    ("New York", "Buffalo-Niagara Falls"): 973345,
    ("New York", "Cape Vincent"): 945801,
    ("New York", "Champlain-Rouses Point"): 946361,
    ("New York", "Clayton"): 946809,
    ("New York", "Massena"): 976634,
    ("New York", "Ogdensburg"): 976759,
    ("New York", "Oswego"): 959525,
    ("New York", "Rochester"): 962684,
    ("New York", "Sodus Point"): 965624,
    ("New York", "Syracuse"): 966966,
    ("New York", "Trout River"): 967897,
    ("New York", "Utica"): 968324,
}

ENTRY_STATES = ("Puerto Rico", "Virgin Islands, U.S.", "New York")
PR_USVI_BBOX = (-68.5, 17.0, -62.5, 19.5)
NYC_FLOOD_BBOX = (-74.35, 40.35, -73.55, 41.05)
PORT_COVERAGE_PAD = 0.05
SNAPSHOT_MAX_BYTES = 500_000

BVI_JETTY = "https://gov.vg/news/bvi-ports-authority-announces-temporary-closure-road-town-jetty-building-essential-health-and"
BVI_IMMIGRATION = "https://gov.vg/department-immigration"
BVI_FACILITIES = "https://bviports.org/about/facilities"


def fetch_json(url: str) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def decode(value: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", value, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"')
    text = re.sub(r"&#(\d+);", lambda match: chr(int(match.group(1))), text)
    return re.sub(r"\s+", " ", text).strip()


def table_rows(table: str) -> list[list[str]]:
    rows = []
    for row in re.finditer(r"<tr\b[^>]*>([\s\S]*?)</tr>", table, flags=re.I):
        cells = [decode(cell) for cell in re.findall(r"<t[dh]\b[^>]*>([\s\S]*?)</t[dh]>", row.group(1), flags=re.I)]
        if cells:
            rows.append(cells)
    return rows


def first_table(html: str) -> str:
    match = re.search(r"<table\b[^>]*>([\s\S]*?)</table>", html, flags=re.I)
    if not match:
        raise SystemExit("eCFR slice has no table")
    return match.group(1)


def slice_between(html: str, start: str, end: str) -> str:
    begin = html.find(start)
    if begin < 0:
        raise SystemExit(f"missing {start}")
    finish = html.find(end, begin + len(start))
    return html[begin:] if finish < 0 else html[begin:finish]


def parse_ports(html: str) -> list[dict]:
    if "19 CFR 101.3" not in html or "/on/2026-12-01/title-19/section-101.3" not in html:
        raise SystemExit("eCFR fixture is not the 2026-12-01 text of 19 CFR 101.3")
    ports: list[dict] = []
    state = None
    for cells in table_rows(first_table(slice_between(html, 'id="p-101.3(b)(1)"', 'id="p-101.3(b)(2)"'))):
        if len(cells) == 1:
            if cells[0].startswith("+ Indicates"):
                continue
            state = cells[0]
            continue
        if cells[0] == "Ports of entry":
            continue
        if state is None or not cells[0]:
            continue
        drawback = cells[0].startswith("+ ")
        ports.append({
            "list": "ports-of-entry",
            "state": state,
            "name": cells[0][2:] if drawback else cells[0],
            "drawbackOffice": drawback,
            "limits": cells[1] if len(cells) > 1 else "",
        })
    state = None
    for cells in table_rows(first_table(slice_between(html, 'id="p-101.3(b)(2)"', 'id="p-101.3(c)"'))):
        if len(cells) != 2 or cells[0] == "State":
            continue
        if cells[0]:
            state = cells[0]
        if state is None:
            continue
        name = cells[1][:-1] if cells[1].endswith(".") else cells[1]
        if not name:
            continue
        ports.append({"list": "service-ports", "state": state, "name": name, "drawbackOffice": False, "limits": ""})
    return ports


def gnis(gaz_id: int) -> dict:
    query = urllib.parse.urlencode({
        "where": f"gaz_id={gaz_id}",
        "outFields": "gaz_id,gaz_name,state_alpha,county_name",
        "returnGeometry": "true",
        "outSR": "4326",
        "f": "json",
    })
    url = f"{GNIS_LAYER}?{query}"
    data = fetch_json(url)
    features = data.get("features") or []
    if len(features) != 1:
        raise SystemExit(f"GNIS gaz_id {gaz_id} returned {len(features)} features")
    feature = features[0]
    geometry = feature["geometry"]
    points = geometry.get("points")
    if points:
        lon, lat = points[0]
        count = len(points)
    else:
        lon, lat = geometry["x"], geometry["y"]
        count = 1
    attributes = feature["attributes"]
    if attributes.get("gaz_id") != gaz_id:
        raise SystemExit(f"GNIS returned gaz_id {attributes.get('gaz_id')} for {gaz_id}")
    return {"attributes": attributes, "lon": lon, "lat": lat, "pointCount": count, "query": url}


def slug(value: str) -> str:
    text = value.lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text


def port_id(state: str, name: str) -> str:
    return f"cbp-101-3:{slug(state)}:{slug(name)}"


def note_suffix(state: str, name: str, station: dict | None, place: dict | None) -> str:
    if name == "Coral Bay, St. John" and station is not None:
        return " The station name is Coral Harbor, St. Johns. The CFR port name is Coral Bay, St. John. The station coordinates are used as published."
    if name == "Frederiksted, St. Croix" and station is not None:
        return " NOAA spells the station Fredericksted. The CFR spelling Frederiksted is kept as the port name. The station coordinates are used as published."
    if name == "Cruz Bay, St. John" and station is not None:
        return f" The NOAA station record lists state {station['state']} while the station name is Cruz Bay, St. John. The CFR port is in the U.S. Virgin Islands. The station coordinates are used as published."
    if name == "New York" and station is not None:
        return " This is the 19 CFR 101.3(b)(1) port New York, marked in the CFR as a drawback office. The point is the Battery tide station, not a city centroid."
    if name == "New York/Newark" and station is not None:
        return " 19 CFR 101.3(b)(2) lists the service port New York/Newark under New York and under New Jersey. The plotted point is the NOAA station Port Newark Terminal, whose station record is in New Jersey."
    if name == "Buffalo-Niagara Falls" and place is not None:
        return " The plotted point is the first published point of the Buffalo populated place. It is not a midpoint with Niagara Falls, and it is not a surveyed berth."
    if name == "Champlain-Rouses Point" and place is not None:
        return " The plotted point is the first published point of the Champlain populated place, the first place named in the CFR port. It is not the Rouses Point populated place and not a surveyed berth."
    if name == "Humacao":
        return " NOAA CO-OPS has no tide-prediction station named Humacao. This is the official populated-place point, not a surveyed berth."
    if name == "Jobos" and place is not None:
        return " The populated place is Puerto de Jobos. NOAA station Central Aguirre was not used because that is a different name. The point is not a surveyed berth."
    if place is not None and place["pointCount"] > 1:
        return " The first published geometry point is used. Later points are not averaged."
    return ""


def coordinate_record(port: dict, stations: dict[str, dict], places: dict[int, dict]) -> dict:
    key = (port["state"], port["name"])
    base = (
        "19 CFR 101.3 does not publish coordinates. "
        f"Retrieved {RETRIEVED}. "
    )
    if key in NOAA_STATIONS:
        station = stations[NOAA_STATIONS[key]]
        page = f"https://tidesandcurrents.noaa.gov/stationhome.html?id={station['id']}"
        api = f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{station['id']}.json"
        source = f"NOAA CO-OPS station {station['id']} {station['name']}"
        note = (
            base
            + f"Plotted point is NOAA CO-OPS tide-prediction station {station['id']} {station['name']} ({station['state']}), "
            + f"latitude {station['lat']}, longitude {station['lng']}, copied from {NOAA_LIST}. Station record: {api}."
            + note_suffix(port["state"], port["name"], station, None)
        )
        lat, lon = station["lat"], station["lng"]
        urls = [ECFR_URL, page]
    else:
        place = places[GNIS_PLACES[key]]
        attributes = place["attributes"]
        count = place["pointCount"]
        which = "first published point" if count == 1 else f"first of {count} published points"
        source = f"USGS GNIS populated place {attributes['gaz_id']} {attributes['gaz_name']} ({which})"
        note = (
            base
            + f"Plotted point is the {which} of USGS National Map GNIS populated place {attributes['gaz_id']} {attributes['gaz_name']} "
            + f"({attributes['state_alpha']}, {attributes.get('county_name')}), latitude {place['lat']}, longitude {place['lon']}, "
            + f"from {place['query']}."
            + note_suffix(port["state"], port["name"], None, place)
        )
        lat, lon = place["lat"], place["lon"]
        urls = [ECFR_URL, place["query"]]
    return {
        **port,
        "lat": lat,
        "lon": lon,
        "geocode_source": source,
        "geocode_note": note,
        "source_urls": urls,
    }


def feature_from(port: dict) -> dict:
    properties = {
        "id": port_id(port["state"], port["name"]),
        "name": port["name"],
        "lat": port["lat"],
        "lon": port["lon"],
        "zone_name": port["state"],
        "city": port["name"].split(",")[0].strip(),
        "validated": True,
        "source_urls": port["source_urls"],
        "extracted_at": "2026-12-01T00:00:00Z",
        "source_bbox": [port["lon"], port["lat"], port["lon"], port["lat"]],
        "geocode_source": port["geocode_source"],
        "geocode_note": port["geocode_note"],
        "cbp_list": port["list"],
    }
    # 19 CFR 101.3, NOAA CO-OPS and USGS GNIS do not publish these fields.
    # They are recorded only on the Puerto Rico + USVI features this script writes.
    if port["state"] in ("Puerto Rico", "Virgin Islands, U.S."):
        properties["mrgid"] = "unavailable"
        properties["licence"] = "unavailable"
    if port["limits"]:
        properties["limits"] = port["limits"]
    if port["drawbackOffice"]:
        properties["drawback_office"] = True
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [port["lon"], port["lat"]]}, "properties": properties}


def bvi_urls(name: str, zone: str) -> list[str] | None:
    if zone != "British Virgin Islands":
        return None
    if re.search(r"soper|sopher|west end", name, flags=re.I):
        return [BVI_JETTY, BVI_IMMIGRATION, BVI_FACILITIES]
    if re.search(r"great harbour|dog hole|jost van dyke", name, flags=re.I):
        return [BVI_IMMIGRATION, BVI_FACILITIES]
    if re.search(r"road town", name, flags=re.I):
        return [BVI_JETTY, BVI_FACILITIES]
    return None


def fill_bvi(data: dict) -> int:
    filled = 0
    for feature in data["features"]:
        props = feature["properties"]
        urls = bvi_urls(str(props.get("name") or ""), str(props.get("zone_name") or ""))
        if urls and not props.get("source_urls"):
            props["source_urls"] = urls
            filled += 1
    return filled


def place_snapshot_write_paths() -> tuple[Path, ...]:
    """Bundled places-v1 files this generator may rewrite. ny-floodnet is not included."""
    return (PR_USVI_PORT_SNAPSHOT,)


def bundled_place_snapshot_strings() -> list[str]:
    """places-v1 file paths in executable code. Docstrings are ignored."""
    marker = "public/data/" + "places-v1/"
    tree = ast.parse(Path(__file__).read_text(encoding="utf-8"))
    docstrings: set[int] = set()
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if not isinstance(body, list) or not body:
            continue
        first = body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
            docstrings.add(id(first.value))
    found: list[str] = []
    for node in ast.walk(tree):
        if id(node) in docstrings:
            continue
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and marker in node.value:
            found.append(node.value)
    return found


def refuse_other_place_snapshots(path: Path) -> None:
    places = (ROOT / "public/data/places-v1").resolve()
    resolved = path.resolve()
    try:
        resolved.relative_to(places)
    except ValueError:
        return
    allowed = {item.resolve() for item in place_snapshot_write_paths()}
    if resolved not in allowed:
        raise SystemExit(f"refusing to write place snapshot {path}")


def keep_published_identity(existing: dict | None, incoming: dict) -> dict:
    """Keep an existing mrgid or licence that is not the honest 'unavailable' state."""
    if existing is None:
        return incoming
    merged = json.loads(json.dumps(incoming))
    old = existing.get("properties") or {}
    props = merged.setdefault("properties", {})
    for key in ("mrgid", "licence"):
        if key not in old:
            props.pop(key, None)
        elif old[key] != "unavailable":
            props[key] = old[key]
    return merged


def write_snapshot(path: Path, data: dict) -> None:
    refuse_other_place_snapshots(path)
    encoded = ""
    for _ in range(6):
        data["snapshot"]["bytes"] = len(encoded.encode()) if encoded else 0
        encoded = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
        if data["snapshot"]["bytes"] == len(encoded.encode()):
            break
    else:
        raise SystemExit(f"byte count did not converge for {path}")
    if len(encoded.encode()) > SNAPSHOT_MAX_BYTES:
        raise SystemExit(f"{path} is {len(encoded.encode())} bytes, above {SNAPSHOT_MAX_BYTES}")
    path.write_text(encoded, encoding="utf-8")


def inside(bbox: tuple[float, float, float, float], lon: float, lat: float) -> bool:
    west, south, east, north = bbox
    return south <= lat <= north and west <= lon <= east


def refresh_plotted(html: str) -> list[dict]:
    listed = parse_ports(html)
    by_key = {(port["state"], port["name"], port["list"]): port for port in listed}
    stations = {station["id"]: station for station in fetch_json(NOAA_LIST)["stations"]}
    for station_id in NOAA_STATIONS.values():
        if station_id not in stations:
            raise SystemExit(f"NOAA station {station_id} is not in the tide-prediction list")
    places = {gaz_id: gnis(gaz_id) for gaz_id in GNIS_PLACES.values()}
    plotted = []
    for state in ENTRY_STATES:
        for port in listed:
            if port["list"] != "ports-of-entry" or port["state"] != state:
                continue
            key = (port["state"], port["name"])
            if key not in NOAA_STATIONS and key not in GNIS_PLACES:
                raise SystemExit(f"no official coordinate for {state} / {port['name']}")
            plotted.append(coordinate_record(port, stations, places))
    newark = by_key.get(("New York", "New York/Newark", "service-ports"))
    if newark is None:
        raise SystemExit("New York/Newark is not in the service-port table")
    plotted.append(coordinate_record(newark, stations, places))
    for port in plotted:
        if port["state"] in ("Puerto Rico", "Virgin Islands, U.S.") and not inside(PR_USVI_BBOX, port["lon"], port["lat"]):
            raise SystemExit(f"{port['name']} falls outside the Puerto Rico + USVI preset box")
    kennedy = fetch_json(
        GNIS_LAYER + "?" + urllib.parse.urlencode({
            "where": "gaz_name LIKE 'Kennedy%' AND state_alpha='NY'",
            "outFields": "gaz_id,gaz_name,county_name",
            "returnGeometry": "false",
            "f": "json",
        })
    )
    kennedy_names = [f"{item['attributes']['gaz_name']} ({item['attributes'].get('county_name')}, gaz_id {item['attributes']['gaz_id']})" for item in kennedy.get("features") or []]
    fixture = {
        "ecfr": {"url": ECFR_URL, "versionDate": "2026-12-01", "rendererUrl": ECFR_RENDERER, "citation": "19 CFR 101.3"},
        "retrieved": RETRIEVED,
        "noaaListUrl": NOAA_LIST,
        "gnisLayerUrl": GNIS_LAYER,
        "ports": plotted,
        "unplotted": [{
            "list": "service-ports",
            "state": "New York",
            "name": "JFK",
            "reason": "19 CFR 101.3(b)(2) lists JFK as a New York service port and publishes no coordinates. "
                      "NOAA CO-OPS has no tide-prediction station named JFK. "
                      "A USGS GNIS populated-place query for Kennedy in New York returned "
                      + "; ".join(kennedy_names)
                      + ". Those places are not the airport, so JFK is listed by the parser and is not plotted.",
        }],
    }
    FIXTURE_PATH.write_text(json.dumps(fixture, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return plotted


def main() -> None:
    html = HTML_PATH.read_text(encoding="utf-8")
    try:
        plotted = refresh_plotted(html)
        print("coordinates refreshed from NOAA CO-OPS and USGS GNIS")
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"live coordinate sources unavailable ({exc.__class__.__name__}: {exc}); using the committed coordinate fixture")
        plotted = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))["ports"]
    features = [feature_from(port) for port in plotted]
    pr_features = [feature for feature in features if feature["properties"]["zone_name"] in ("Puerto Rico", "Virgin Islands, U.S.")]
    update_region(PR_USVI_PORT_SNAPSHOT, pr_features, "pr-usvi")
    print(f"plotted {len(plotted)} ports; wrote pr-usvi snapshot from {len(pr_features)} CBP ports")


def write_recorded_snapshot(data: dict) -> None:
    snap = data["snapshot"]
    recorded = {
        "schema": "blue-intelligence-ports-fixture-v1",
        "retrievedAtUtc": snap["generatedAt"],
        "sourceUrl": snap.get("sourceUrl") or "https://lovable.blueintelligence.online/api/place-snapshot?preset=pr-usvi&type=port",
        "attribution": None,
        "snapshot": {
            "version": snap["version"],
            "generatedAt": snap["generatedAt"],
            "source": snap["source"],
            "preset": snap["preset"],
            "placeType": snap["placeType"],
            "total": snap["total"],
            "returned": snap["returned"],
            "truncated": snap["truncated"],
            "bytes": snap["bytes"],
            "storageScope": snap["storageScope"],
        },
        "note": (
            "Recorded place-snapshot for preset pr-usvi. Features match the bundled places-v1 offline fallback. "
            "The eight published ports keep their source URLs and extracted_at. "
            "mrgid and licence are \"unavailable\" on US CBP ports because 19 CFR 101.3, NOAA CO-OPS and USGS GNIS do not publish those fields. "
            "No coordinate is interpolated."
        ),
        "features": data["features"],
    }
    RECORDED_SNAPSHOT.write_text(json.dumps(recorded, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def update_region(path: Path, features: list[dict], preset: str) -> None:
    if preset != "pr-usvi" or path.resolve() != PR_USVI_PORT_SNAPSHOT.resolve():
        raise SystemExit(f"refusing to write {path} for preset {preset}")
    refuse_other_place_snapshots(path)
    data = json.loads(path.read_text(encoding="utf-8"))
    fill_bvi(data)
    existing = {str(feature["properties"]["id"]): feature for feature in data["features"]}
    incoming = {str(feature["properties"]["id"]): feature for feature in features}
    merged: list[dict] = []
    seen: set[str] = set()
    for feature in data["features"]:
        fid = str(feature["properties"]["id"])
        if fid in incoming:
            merged.append(keep_published_identity(existing.get(fid), incoming[fid]))
            seen.add(fid)
        else:
            merged.append(feature)
    for fid, feature in incoming.items():
        if fid not in seen:
            merged.append(feature)
    merged.sort(key=lambda feature: str(feature["properties"]["id"]))
    data["features"] = merged
    count = len(data["features"])
    data["snapshot"].update({
        "generatedAt": "2026-12-06T18:00:00.000Z",
        "source": "Blue Intelligence published data; US CBP ports of entry from 19 CFR 101.3 (eCFR version 2026-12-01)",
        "preset": preset,
        "placeType": "port",
        "total": count,
        "returned": count,
        "truncated": False,
        "storageScope": "bundled",
    })
    write_snapshot(path, data)
    if preset == "pr-usvi":
        write_recorded_snapshot(data)


if __name__ == "__main__":
    main()
