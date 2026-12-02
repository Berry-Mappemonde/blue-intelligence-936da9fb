# Blue Intelligence — investigation and build plan

## Decision and current status

Keep the existing Python service and MongoDB where they are. This app will only read published data through Lovable Cloud-backed relays. No VPS, CORS, upstream DNS, pipeline, or database changes. The stray rename message is ignored.

The desktop preview works; the migration is not complete and the present compatibility proxy does not satisfy the agreed relay policy. No application code, packages, secrets, or infrastructure were changed during this investigation.

## Audit findings

- Original ZIP: 721 files, about 18.6 MB expanded; safe inspection, no source execution, no warnings. CRA React frontend plus Python FastAPI/MongoDB reference backend with roughly 207 routes; no record export or SQL schema.
- Current host: React 19, TanStack Start/Router, Vite 8.1.7, Tailwind 4; TS host with imported JSX. Preserve installed TanStack pins. Python is not deployed here.
- Already ported: `src/bi`, browser-only lazy entry, Leaflet CSS, Tailwind scanning/tokens, `VITE_*` configuration, MapLibre v6 loading, API/tile compatibility proxy, test porting, metadata and public icons.
- Current automatic build log: build OK, 2026-12-02 08:35:05 UTC. Tests: 20 files / 87 checks pass. Desktop first-visit warning, EN switch, marinas, climatology, San Juan search and Club Náutico de San Juan source popup were exercised with real relayed data. No JavaScript page exceptions. Direct browser requests to the upstream and all write requests were blocked during verification. Upstream admin checks returned 401 as a visitor; administrative flows were not exercised.
- No unresolved relative import targets found. Checked-in MapLibre worker/shared files match the installed package byte-for-byte. Missing Python data/models are not map blockers while the external service remains live; they do prevent a self-contained backend deployment.
- `/api/*` and `/tiles/*` currently forward POST/PUT/PATCH/DELETE as well as GET. The relay has no own cache, quarter-degree normalization, descriptive User-Agent, timeout, or typed error handling. It follows redirects. This is a compatibility bridge, not the required read-only relay.
- `VITE_BACKEND_URL` and absolute overlay/style overrides can bypass same-origin relaying. Default browser run did not make upstream-direct requests. Restrict BI URLs to same-origin; public third-party basemaps remain separate.
- Phone preview at 390×844: toolbar overlaps the brand and fixed sidebar leaves only a narrow map strip. Desktop selected marina popup has poor contrast. These are visible defects, not compilation failures.
- `App.jsx` is 1,040 lines and combines UI, polling, storage, fetching and enrichment. Empty catches mask outages; datasets are marked loaded before success; same-count project edits may miss refresh. Whole collections load before list caps: 31,780 marinas observed; the 250-row cap only limits display. Source comments estimate science near 8 MB, not a new byte measurement.
- JSX is outside strict TS/lint coverage; wildcard declarations bridge rather than type its contracts. Existing tests do not cover real relay restrictions, cache policy, partner normalization or place card flows.
- FR defaults and Inter remain in existing UI. Metadata/canonical/sitemap still identify the upstream website, not this separate app. Existing climatology text says 1994–2020; product knowledge says 1980–2020. Verify product-specific provenance before relabelling. A depth popup returned a non-null value during the audit despite knowledge reporting null elsewhere: exclude depth from place card, do not infer reliable coverage.
- Security tool returned no findings in available scans, but no deep-scan result. Run a deep scan in the Security tab before release; this is not a security clearance.

## Reuse versus new work

Reuse `MapView`, `Header`, `MarinasPanel`, `FormalitiesPanel`, `AmpPanel`, `SciencePanel`, `ClimatologyPanel`, layer hooks (`useMarinasLayer`, `usePoeLayer`, `useAmpLayer`, `useClimatologyLayer`, `useScienceWms`, `useRouteLayer`), popup fit/attribution/layer-order helpers, EN/FR dictionary, and BI tokens. The route layer shows an existing route; it is not a new itinerary engine. Keep Console/Review mutations outside this public read-only experience.

Build place presets/selection, normalized sourced place card observations, partner adapters and layers, time-series/gauge bridge, research links, independent error/freshness states, constrained AI brief, reproducible exports, and About/Methods/AI-disclosure pages. Existing science/AMP data is context, not proof these partner integrations exist.

## Technical architecture

**Platform adjustment:** this TanStack project supports Lovable-hosted server routes/functions with Cloud secrets and persistent cache, not separate Supabase Edge Functions. Use the logical relay names below inside that supported architecture. If standalone Edge Function deployments are mandatory, resolve that deployment requirement before implementation; do not silently claim equivalent deployment.

Browser → same-origin typed adapters → Lovable-hosted server relays → allowed public GET endpoints. Cloud supplies cache/storage and AI execution; it does not replace MongoDB or upstream users. No new user-login system is needed for the public place card.

`bi-relay`: fixed upstream origin and explicit published-data allowlist; no arbitrary URL, admin forwarding, mutations, or build/enrich endpoints, including GET endpoints with side effects. Reject other methods locally. Validate coordinates/bboxes/months/IDs; check every redirect destination or disallow redirects. Preserve required tile Range/206 semantics.

Climatology: round point requests to nearest 0.25° on the server; cache key includes rounded coordinates, month, product/version/statistic, endpoint and normalized parameters. TTL = 30 days = 2,592,000 seconds. Preserve exact selected-place coordinates and expose requested versus sampled location. Do not round station identity or scientific observation locations. Cache only valid successful results; coalesce concurrent requests and apply bounded timeouts. Use a descriptive non-secret User-Agent. Confirm that module-cache/storage keys cannot mix private or differently parameterized data.

Light versioned GeoJSON snapshots in Cloud storage replace repeated whole-table science/context transfers. Request bounded viewport/nearby data where the upstream supports it; do not modify the upstream API to add features. If it lacks bounds, build snapshots only through approved read-only GETs and filter server-side.

### Partner access

| Partner | Access | Contract |
|---|---|---|
| USGS Water Data | `usgs-proxy` | Keep USGS_API_KEY server-only despite public CORS; validate collections/bbox/parameters, bounded pagination, approval status; 00060 ft³/s × 0.0283168 to m³/s, 00065 feet × 0.3048 to metres. |
| EarthScope FDSN | Browser-direct public GET if current CORS verified | Station metadata only; no claim it supplies GNSS daily positions. |
| EarthScope/GAGE GNSS | `gnss-relay` | Verify actual daily-position endpoint, units/frame/time and coverage; no substitute deformation values. |
| USGS Earthquakes | Browser-direct public GeoJSON GET if CORS verified | Bounded time/bbox; no retired IRIS event service. |
| HydroShare | Browser-direct public read if CORS verified | Verify supported subject/spatial filters; explicit bounded paging and resource links. Relay if CORS requires. |
| FieldKit | `fieldkit-relay` | Verify current public station/series endpoints; associate FloodNet station 332 with gauge 01376562 only if metadata confirms; preserve both series and their differing measurements. |
| SciX/ADS | `scix-relay` | ADS_API_TOKEN server-only; top five papers, title/author/year/bibcode/DOI, source deep links; empty results are valid. |
| MATLAB | Client-generated reproducible `.m` + public-repo link | Same public inputs, selected place, units, time window and conversions; no credentials in script/URL, USGS key via getenv; Open in MATLAB Online requires a committed public file. |

Provider schemas, live CORS, coverage, and quotas are implementation verification gates, not claims established by this code audit. Shorter observation-cache TTLs must match provider update cadence; never use the climatology TTL for live gauge data.

### Data and UI contracts

`Place`: ID/type/name, exact coordinates, query bbox, selection source. `Observation`: source ID/URL/provider, measurement/station ID, raw value/unit, normalized value/unit, observedAt, fetchedAt, approval status, provenance/method, coverage, dataKind. `ProviderResult`: loading/ok/no-data/error, retryable error code and cache metadata. `place card`: place, version, observations, research resources, attribution, reproducibility manifest. Store cache envelopes and versioned snapshots in Cloud; no upstream database copy.

Separate observation age from fetch/cache age. Mark observations older than seven days stale using UTC and explicit boundary tests. Unknown timestamps stay unknown, never fresh. Historical climatology/research carries period/publication provenance rather than pretending to be live. Distinguish valid no-data from timeout, rate limit, upstream outage, parse failure and stale cached fallback. Each provider loads independently; card remains usable if another fails. Five seconds is a target for the first useful result, not a guaranteed all-provider deadline.

Map + compact source card, EN default/FR toggle, place presets for PR/USVI, NYC/FloodNet and World; separate partner layer controls and source-detail views. Preserve BI palette/fonts, remove unintended Inter use in new UI, make the card/map usable on phones, retain “Not for navigation”.

AI receives only validated observation facts and source IDs. Prefer structured fact selections plus deterministic sentence rendering. Reject unknown source IDs, altered units/status, invented claims and numeric tokens not tied to facts; never silently round values or calculate new ones. Unavailable model output produces no brief, not a fabricated fallback. Paper/station text is data, not instructions.

## Ordered implementation and acceptance gates

| Step | Build | Acceptance / risk |
|---|---|---|
| 1 | Enable Cloud; replace relay compatibility forwarding with read-only adapters, quarter-degree normalization, 30-day cache, timeout/errors; disable upstream mutation controls in place card | Tests assert no upstream fetch for rejected methods/paths; exact rounding/TTL; same-cell cache hit, different-month miss, expiry; browser has no upstream-direct requests; published relay GET verified. Risk: published data dependencies/GET side effects. |
| 2 | Map/place shell, light context snapshots, phone layout, readable popups, EN/FR | Select port/marina/MPA in PR, USVI, NYC and World; source popup and map remain usable on phone/desktop; old layer-order tests pass. Risk: snapshot volume and licensing. |
| 3 | USGS card + provenance/stale handling | Known gauge reads back actual source values; concrete conversion and >7-day boundary tests; approved/provisional, stale, outage and no-data cases; measure first-card latency. Risk: API schema/coverage/quota. |
| 4 | EarthScope stations, GNSS and earthquakes | Known stations/events match source; GNSS timestamp/frame/unit present or explicit no-data. Risk: GNSS endpoint/coverage. |
| 5 | HydroShare resources | Current resource links open; spatial/subject query and pagination verified; zero matches honest. Risk: spatial metadata completeness. |
| 6 | FieldKit/FloodNet bridge | Metadata-confirmed bridge to 01376562; both sourced series retain units/time; absence does not invent a link. Risk: public API access. |
| 7 | SciX research | No more than five real papers, valid bibcode/DOI links; credential failure distinguished from no matches. Risk: token/quota. |
| 8 | Guarded AI brief | Adversarial unsupported numbers/IDs rejected; every accepted fact maps back to place card; outage leaves usable data card. Risk: model variability/cost. |
| 9 | MATLAB export | Download and run `.m`; same inputs/units/provenance; no secret content; public GitHub file opens in MATLAB Online. Risk: repository access/API formats. |
| 10 | About, Methods, AI disclosure; own-domain metadata | Distinct routes and titles; methods reproduce rounding/conversions/freshness; scientific limitations and AI use disclosed. Risk: unresolved climatology periods. |
| 11 | Release gate | Ten-location suite: PR, USVI, NYC/FloodNet, stale gauge, no-data coast, land/null climatology, earthquake area, GNSS area, HydroShare area, World/antimeridian; test partial failures, EN/FR, phone/desktop; deep security scan; public demo and repo. Risk: remaining external blockers/deadline. |

Each step leaves the previous flow working; check the preview and relevant tests before moving on. Aim for Dec 6–7 submission, hard deadline Dec 10; report missing capabilities rather than disguising them as complete.

## User input and credential timing

- Approval to start step 1. Cloud is not enabled during this investigation.
- USGS_API_KEY: request secure entry after step 3's adapter/tests are ready, immediately before keyed live verification. ADS_API_TOKEN: same gate at step 7. Check existing names/connections first; never request either value in ordinary chat. No credential-entry form is exposed in this session; if still unavailable, use Project Settings → Secrets instead of inventing a form.
- Confirm public repository destination before step 9's MATLAB link; infer the existing repository if appropriate, but do not assume its file/branch is public and committed.
- Resolve the climatology provenance mismatch using relayed metadata/source documentation during step 2; ask only if evidence cannot settle it.
- No MongoDB export, admin key, password, or upstream CORS change required.

**Ready:** verified imported desktop map and test baseline, with a scoped build plan.

**Still needed:** approval, Cloud-backed relay implementation, partner verification, later secure credentials, public-repo MATLAB link and release checks.