# Blue Intelligence

[![Open in MATLAB Online](https://www.mathworks.com/images/responsive/global/open-in-matlab-online.svg)](https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/blue_intelligence_demo.m)
[![Open okada85.m in MATLAB Online](https://www.mathworks.com/images/responsive/global/open-in-matlab-online.svg)](https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/okada85.m)

Blue Intelligence is an open maritime map by Clément Filisetti and [Association Berry-Mappemonde](https://berrymappemonde.org). The Landfall Ledger edition labels each value as measured, computed from a stated formula, user input or unavailable. Not for navigation.

**Live app:** https://lovable.blueintelligence.online

![Blue Intelligence](public/og-blue-intelligence.png)

## Overview

The map opens on the full live project catalogue (4,463 projects; audited count 4463). A place card can be a port of entry, a marina, or a marine protected area, in Puerto Rico and the US Virgin Islands, New York / FloodNet, or the world. The default language is English. French is a toggle on the map and on the public pages.

Each partner panel loads on its own. If one panel fails, the rest of the card stays usable.

Landfall Ledger offers 13 science capabilities (tsunami screening and M1–M12) and five operational views (Captain, Expedition Lead, Shore Watchroom, Story Mode and Port Call). Exports include toolbox-free MATLAB Online scripts, CSV and a FAIR ZIP with provenance, stated licences and uncertainty. Watch Briefing and Story Mode use deterministic templates without a model call.

- [Methods](https://lovable.blueintelligence.online/methods)
- [Data and licences](https://lovable.blueintelligence.online/data-licences)
- [AI disclosure](https://lovable.blueintelligence.online/ai-disclosure)
- [AGU26 showcase description](docs/agu26-submission-description.md)

## Architecture

The browser does not call `blueintelligence.online` or partner APIs. It calls same-origin `/api/...` routes. Those routes are GET-only relays:

- fixed upstream origins and an allowlist
- manual redirect handling (redirects are not followed)
- bounded bodies and query parameters
- coalesced in-flight reads
- a server-side cache of validated successes only

Lovable's edge compresses responses. The relays return identity JSON and do not set `Content-Encoding`. The full project catalogue (`/api/projects`) is that identity JSON for all 4,463 features, with a 60-second cold-read budget on the server and in the browser. A ten-minute durable cache avoids repeating the large upstream read.

Public third-party basemap styles are the only browser-facing map endpoints. `LOVABLE_API_KEY`, `NVIDIA_API_KEY`, `USGS_API_KEY`, `ADS_API_TOKEN` and `SUPABASE_SERVICE_ROLE_KEY` are server environment names. They are not written into the client bundle, the repository, or exported MATLAB scripts.

## Methods and climatology periods

Climatology point reads are rounded to the nearest 0.25 degree. The card still shows the exact selected coordinates beside the sampled cell. Successful climatology and depth responses are cached for 30 days (2,592,000 seconds).

EMODnet depth (`/api/depth`) keeps four decimal degrees. Rounding depth to 0.25 degree would sample a different seabed. Depth is shown only when the relay returns `on_land = false`.

Audited product periods, kept per product rather than replaced by one global label:

| Product          | Period       |
| ---------------- | ------------ |
| Wind             | 1994–2020    |
| Waves            | 1993–2019    |
| Currents         | 1993–2016    |
| IBTrACS cyclones | 1980–present |

USGS discharge (00060) in cubic feet per second is shown in cubic metres per second using × 0.0283168. Gage height (00065) and tidal elevation (62620) in feet are shown in metres using × 0.3048. The raw value and unit stay available. An observation older than 7 days is stale. A missing time is unknown, not fresh.

GNSS vertical velocity is an ordinary least-squares line on the Up component, only when the series spans at least 3 years and 100 epochs. The frame is NAM14 and the analysis centre is cwu. There is no seasonal model and no offsets. The one-sigma value is a white-noise formal uncertainty, so the true uncertainty is larger. FDSN station metadata is not a source of GNSS positions.

## Tsunami hazard screening

A screening indicator, **not an official warning** and not a full PTHA. Official tsunami products are NOAA NTWC / PTWC ([tsunami.gov](https://www.tsunami.gov)), NWS alerts and UNESCO IOC CARIBE-EWS.

- Seafloor uplift: Okada (1985) rectangular dislocation, ν = 0.25, validated against Okada (1985) Table 2 case 2 in the test suite and in `matlab/okada85_check.m`.
- Fault geometry from USGS Slab2 (doi:10.5066/F7PV6JNV), depth below the seafloor (NOAA ETOPO 2022 water depth removed). Rupture size from Wells & Coppersmith (1994) or Blaser et al. (2010), μ = 30 GPa.
- Travel time: shortest path with c = √(gh) on ETOPO 2022 (doi:10.25921/fd45-gt74), 2-arc-minute grid. Green's law to a 10 m or 50 m reference depth plus cylindrical spreading. No inundation, run-up, landslide, volcanic or "tsunami earthquake" sources.
- Hindcasts against the NOAA NCEI Global Historical Tsunami Database (doi:10.7289/V5PN93H7). Puerto Rico / USVI has only one usable post-1900 event (1918 Mona Passage).
- First-order 50/100-year curve: Gutenberg–Richter (Aki–Utsu) on USGS ComCat, Slab2 sources (1 in 16), P = 1 − exp(−λT).
- Live: NTWC/PTWC Atom/CAP and NWS alerts shown as issued, NOAA NDBC DART buoys, and NEAMTHM18 (Basili et al. 2018, INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0) in Europe/Mediterranean only, by probability of exceedance in 50 years.
- `matlab/okada85.m` is a line-by-line base-MATLAB port of the TypeScript engine. The panel exports `<place>-okada85.m`, which recomputes the active scenario in MATLAB Online.

## Data sources and licences

| Source                                       | How it is used                                                                                                               | Licence / credit                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| USGS water and USGS earthquakes              | Read-only relay                                                                                                              | United States government work, public domain                                                                                                                                               |
| Copernicus Marine                            | Climatology products                                                                                                         | Generated using E.U. Copernicus Marine Service Information                                                                                                                                 |
| IBTrACS v04r01, NOAA NCEI                    | Cyclone tracks                                                                                                               | NOAA NCEI                                                                                                                                                                                  |
| EarthScope                                   | FDSN station metadata and GNSS web services                                                                                  | EarthScope attribution. Rates are computed in Blue Intelligence                                                                                                                            |
| CUAHSI HydroShare                            | At most 3 pages of 50, then a local coverage filter                                                                          | Authors, dates and links kept. A DOI is shown only when the resource is published. Upstream spatial search is disabled, so a resource without coverage is labeled a regional keyword match |
| FieldKit / FloodNet                          | New York community sensors. Station 332 links to USGS `01376562` only when that station's metadata confirms the tidal source | CARE: collective benefit, authority to control, responsibility, ethics. Observations stay attributed to FloodNet and New York communities                                                  |
| SciX / NASA ADS                              | At most the papers the relay returns for the place                                                                           | Optional server secret `ADS_API_TOKEN`. Paper titles are untrusted text                                                                                                                    |
| EMODnet bathymetry                           | `/api/depth`, shown when `on_land` is false                                                                                  | Reliable mainly in Europe. Not for navigation                                                                                                                                              |
| USGS Slab2                                   | Tsunami fault geometry                                                                                                       | doi:10.5066/F7PV6JNV, public domain                                                                                                                                                        |
| NOAA ETOPO 2022                              | Water depth and travel time                                                                                                  | doi:10.25921/fd45-gt74, public domain                                                                                                                                                      |
| NOAA NCEI Global Historical Tsunami Database | Tsunami hindcasts and record                                                                                                 | doi:10.7289/V5PN93H7, public domain                                                                                                                                                        |
| NOAA NTWC / PTWC, NWS API, NDBC DART         | Official bulletins (as issued) and buoys                                                                                     | Public domain                                                                                                                                                                              |
| NEAMTHM18                                    | Europe/Mediterranean tsunami hazard                                                                                          | Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0                                                                                                       |

The project source is [MIT](LICENSE). Cite it with [CITATION.cff](CITATION.cff).

## AI disclosure

The primary model is `google/gemini-3.8-flash` on the Lovable AI Gateway. The identifier is pinned. The application never sends the name `latest`.

Calls go to the Lovable AI Gateway at `https://ai.gateway.lovable.dev/v1/chat/completions`. The server reads `LOVABLE_API_KEY` from the environment. If that key is missing, or the gateway returns HTTP 402 or 429, a server error, a timeout, or a network error, and `NVIDIA_API_KEY` is set, the server calls NVIDIA NIM (Nemotron) at `https://integrate.api.nvidia.com/v1/chat/completions`. The NVIDIA model is `NVIDIA_NIM_MODEL` when set, otherwise `nvidia/llama-3.3-nemotron-super-49b-v1.5`. The same fail-closed grounding validator, including one repair retry, checks that draft. Keys stay on the server. They are not in the browser, this repository, or the MATLAB script. If neither key is set, nothing is called and no cached brief is served.

The response names the provider and the model that produced the brief. The place card shows that model.

The model receives a validated ledger of structured facts. A server-side validator rejects an invented number, an altered unit, an altered status, an unknown source id, or an instruction-shaped payload. Rejection returns no brief. Accepted sentences are rendered from the ledger. The rest of the place card stays usable. The brief is not peer-reviewed and it is not for navigation.

Opening the map, loading place data, and downloading MATLAB do not call a model provider.

No AI is used in the tsunami physics: Okada, travel time, Green's law and probabilities are deterministic TypeScript checked by independent numeric tests. Tsunami facts enter the brief ledger like any other fact; a brief with warning or evacuation wording is rejected, and every tsunami brief ends with "Screening indicator only, not an official warning."

## Limitations

- Not a nautical chart. Depths, marks and climatology can be wrong or incomplete.
- EMODnet depth is hidden on land and is reliable mainly in Europe.
- FloodNet coverage in this app is the New York community network.
- HydroShare results can be regional keyword matches when a resource has no spatial coverage. The page limit can make a result incomplete.
- GNSS uncertainty shown on the card is a white-noise formal uncertainty.
- A partner panel can be empty, stale, or unavailable without implying that the other panels failed.
- The optional AI brief can still be wrong if the ledger is incomplete. English labels are stronger than the French template around them.
- The full catalogue depends on the published upstream collection. The audited count is 4,463 projects.

## Local development

Requires Node.js and npm.

```sh
npm install
npm run dev
npm test
npm run build
```

`.npmrc` sets `legacy-peer-deps` so `npm install` succeeds. `@tanstack/zod-adapter` still declares a Zod 3 peer, and this app uses Zod 4.

`npm test` runs the Vitest suite, including the ten-location release gate and the repository hygiene audit. `npm run build` writes the production client. When `dist/client` exists, the same audit scans that bundle for secrets and partner-API calls.

The reproducible MATLAB script is `matlab/blue_intelligence_demo.m`. It reads the cached relay on `https://lovable.blueintelligence.online` and takes `USGS_API_KEY` only from `getenv`, never from a URL. Each relay read waits up to 30 seconds and retries once after HTTP 502, 503, or 504. The script prints the climatology, depth, and SciX values returned by that read, each with its source and units, and prints `unavailable` when a field is absent. It draws the twelve monthly wave-height medians and most-likely wind speeds from the same relay, with the source in the legend and “Not for navigation” on the figure. `Script snapshot: 2026-12-02T00:00:00.000Z` on the sample file is the time that file was written. It is not a relay observation time, and running the script does not change it.

## Licence and citation

- [MIT LICENSE](LICENSE)
- [CITATION.cff](CITATION.cff)

## Tsunami hazard screening module

The place card includes a tsunami screening panel (Puerto Rico / USVI regional coverage): Okada (1985) seafloor uplift from USGS Slab2 geometry, ETOPO 2022 travel times, Green's law and cylindrical spreading, an objective NOAA NCEI hindcast, a what-if scenario and a first-order 50/100-year screening curve. Official NOAA NTWC/PTWC and NWS products, NOAA DART buoys and NEAMTHM18 (Europe/Mediterranean) are shown as issued. **Screening indicator only, not an official warning, not for navigation.**

- `matlab/okada85.m` — base-MATLAB port of the engine's `okada85`; `matlab/okada85_check.m` checks it against Okada (1985) Table 2 case 2.
- The panel's "Export MATLAB (okada85.m)" button downloads `<place>-okada85.m` with the active scenario's exact engine numbers and a MATLAB recomputation.

[![Open okada85.m in MATLAB Online](https://www.mathworks.com/images/responsive/global/open-in-matlab-online.svg)](https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/okada85.m)

A longer methods/sources/limits write-up is in [docs/tsunami-hazard-screening.md](docs/tsunami-hazard-screening.md).

Sources: USGS Slab2 (doi:10.5066/F7PV6JNV), NOAA ETOPO 2022 (doi:10.25921/fd45-gt74), NOAA NCEI Global Historical Tsunami Database (doi:10.7289/V5PN93H7), USGS ComCat, tsunami.gov, NWS API, NOAA NDBC DART, NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0.
