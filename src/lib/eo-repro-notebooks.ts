import { SENTINEL2_COASTAL_EVALSCRIPT } from "./eo-coastal";

export interface ReproNotebookParams {
  placeName: string;
  lat: number;
  lon: number;
  generatedAtUtc: string;
}

function makeNotebook(cells: Array<{ cell_type: "markdown" | "code"; source: string[] }>): string {
  const doc = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
      language_info: { name: "python", version: "3.11" },
    },
    cells: cells.map((c, idx) =>
      c.cell_type === "markdown"
        ? { id: `cell-${idx}`, cell_type: "markdown", metadata: {}, source: c.source }
        : {
            id: `cell-${idx}`,
            cell_type: "code",
            execution_count: null,
            metadata: {},
            outputs: [],
            source: c.source,
          },
    ),
  };
  return JSON.stringify(doc, null, 2) + "\n";
}

export function buildCopernicusCdseNotebookJson(p: ReproNotebookParams): string {
  const lat = Number(p.lat.toFixed(5));
  const lon = Number(p.lon.toFixed(5));
  return makeNotebook([
    {
      cell_type: "markdown",
      source: [
        `# Blue Intelligence — Landfall Ledger | Copernicus CDSE Coastal Reproducibility\n`,
        `**Place:** ${p.placeName} (\`${lat}\`, \`${lon}\`)  \n`,
        `**Generated UTC:** \`${p.generatedAtUtc}\`  \n`,
        `Run directly on **Copernicus Data Space Ecosystem JupyterLab** (\`https://jupyterhub.dataspace.copernicus.eu/\`, *Geo Science* / *openEO* kernel). Zero invented data; Not for navigation.\n`,
      ],
    },
    {
      cell_type: "code",
      source: [
        `import json, urllib.request\n`,
        `LAT, LON = ${lat}, ${lon}\n`,
        `BBOX = [round(LON - 0.02, 5), round(LAT - 0.02, 5), round(LON + 0.02, 5), round(LAT + 0.02, 5)]\n`,
        `print("Target coastal water bbox:", BBOX)\n`,
      ],
    },
    {
      cell_type: "code",
      source: [
        `# 1. Query public CDSE STAC catalogue for Sentinel-2 L2A & Sentinel-1 GRD passes (zero credentials needed)\n`,
        `req = urllib.request.Request(\n`,
        `    "https://stac.dataspace.copernicus.eu/v1/search",\n`,
        `    data=json.dumps({"bbox": BBOX, "collections": ["sentinel-2-l2a", "sentinel-1-grd"], "limit": 5}).encode(),\n`,
        `    headers={"Content-Type": "application/json"}\n`,
        `)\n`,
        `with urllib.request.urlopen(req, timeout=15) as resp:\n`,
        `    scenes = json.loads(resp.read().decode()).get("features", [])\n`,
        `for s in scenes:\n`,
        `    print(s.get("id"), s.get("properties", {}).get("datetime"), "cloud:", s.get("properties", {}).get("eo:cloud_cover"))\n`,
      ],
    },
    {
      cell_type: "code",
      source: [
        `# 2. Optional Sentinel Hub Statistical API query. Run interactively inside CDSE JupyterLab.\n`,
        `# Create a CDSE Sentinel Hub OAuth client, then enter its credentials when prompted.\n`,
        `from datetime import datetime, timedelta\n`,
        `from getpass import getpass\n`,
        `from urllib.parse import urlencode\n`,
        `class NoRedirect(urllib.request.HTTPRedirectHandler):\n`,
        `    def redirect_request(self, req, fp, code, msg, headers, newurl):\n`,
        `        return None\n`,
        `opener = urllib.request.build_opener(NoRedirect())\n`,
        `scene = next((s for s in scenes if s.get("collection") == "sentinel-2-l2a"), None)\n`,
        `if scene is None:\n`,
        `    print("No Sentinel-2 L2A scene in the search results.")\n`,
        `else:\n`,
        `    auth_url = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"\n`,
        `    form = urlencode(dict(grant_type="client_credentials", client_id=getpass("CDSE OAuth client ID: "), client_secret=getpass("CDSE OAuth secret: "))).encode()\n`,
        `    with opener.open(urllib.request.Request(auth_url, data=form), timeout=15) as resp:\n`,
        `        token = json.load(resp)["access_token"]\n`,
        `    del form\n`,
        `    observed = datetime.fromisoformat(scene["properties"]["datetime"])\n`,
        `    date = lambda offset: (observed + timedelta(seconds=offset)).isoformat()\n`,
        `    evalscript = ${JSON.stringify(SENTINEL2_COASTAL_EVALSCRIPT)}\n`,
        `    indices = {"ndti": 50, "ndci": 50, "fai": 90}\n`,
        `    payload = dict(input=dict(bounds=dict(bbox=BBOX), data=[dict(type="sentinel-2-l2a")]),\n`,
        `                   aggregation=dict(timeRange={"from": date(-1), "to": date(1)}, aggregationInterval=dict(of="P1D", lastIntervalBehavior="SHORTEN"), width=400, height=400, evalscript=evalscript),\n`,
        `                   calculations={key: dict(statistics=dict(default=dict(percentiles=dict(k=[k])))) for key, k in indices.items()})\n`,
        `    try:\n`,
        `        req = urllib.request.Request("https://sh.dataspace.copernicus.eu/api/v1/statistics", data=json.dumps(payload).encode(), headers={"Authorization": "{} {}".format("Bearer", token), "Content-Type": "application/json"})\n`,
        `        with opener.open(req, timeout=15) as resp:\n`,
        `            intervals = json.load(resp).get("data", [])\n`,
        `    finally:\n`,
        `        del token, req\n`,
        `    if not intervals:\n`,
        `        print("Optical statistics unavailable.")\n`,
        `    else:\n`,
        `        bands = {key: intervals[0]["outputs"][key]["bands"]["B0"]["stats"] for key in indices}\n`,
        `        stats = bands["ndti"]\n`,
        `        count = stats["sampleCount"]\n`,
        `        fraction = (count - stats["noDataCount"]) / count if count else 0\n`,
        `        print(dict(valid_water_fraction=fraction, reason="cloud_cover" if fraction < 0.2 else None,\n`,
        `                   **{key: bands[key].get("percentiles", {}).get(f"{k:.1f}") if fraction >= 0.2 else None for key, k in indices.items()}))\n`,
      ],
    },
  ]);
}

export function buildNasaEarthaccessNotebookJson(p: ReproNotebookParams): string {
  const lat = Number(p.lat.toFixed(5));
  const lon = Number(p.lon.toFixed(5));
  return makeNotebook([
    {
      cell_type: "markdown",
      source: [
        `# Blue Intelligence — Landfall Ledger | NASA Earthdata Cloud (\`earthaccess\`) Reproducibility\n`,
        `**Place:** ${p.placeName} (\`${lat}\`, \`${lon}\`)  \n`,
        `**Generated UTC:** \`${p.generatedAtUtc}\`  \n`,
        `Run on **NASA VEDA / Earthdata Cloud JupyterHub** (\`us-west-2\`) using \`earthaccess.login()\`. Zero embedded credentials; Not for navigation.\n`,
      ],
    },
    {
      cell_type: "code",
      source: [
        `import json, urllib.request\n`,
        `LAT, LON = ${lat}, ${lon}\n`,
        `BBOX = f"{LON-0.25:.3f},{LAT-0.25:.3f},{LON+0.25:.3f},{LAT+0.25:.3f}"\n`,
        `COLLECTIONS = ["SWOT_L2_LR_SSH_2.0", "PACE_OCI_L2_BGC", "OPERA_L3_DISP-S1_V1", "GPM_3IMERGHHL", "ATL24", "TEMPO_NO2_L2"]\n`,
        `q = "&".join(f"short_name[]={c}" for c in COLLECTIONS)\n`,
        `url = f"https://cmr.earthdata.nasa.gov/search/granules.json?bounding_box={BBOX}&page_size=10&sort_key[]=-start_date&{q}"\n`,
        `with urllib.request.urlopen(url, timeout=15) as r:\n`,
        `    entries = json.loads(r.read().decode()).get("feed", {}).get("entry", [])\n`,
        `for e in entries:\n`,
        `    print(e.get("dataset_id"), "|", e.get("title"), "|", e.get("time_start"))\n`,
      ],
    },
    {
      cell_type: "code",
      source: [
        `# Authenticated in-region S3 access on NASA Earthdata Cloud (zero local download):\n`,
        `import earthaccess\n`,
        `earthaccess.login()\n`,
        `granules = earthaccess.search_data(short_name="SWOT_L2_LR_SSH_2.0", bounding_box=(LON-0.25, LAT-0.25, LON+0.25, LAT+0.25), count=2)\n`,
        `for granule in granules:\n`,
        `    print(granule["meta"]["concept-id"])\n`,
      ],
    },
  ]);
}
