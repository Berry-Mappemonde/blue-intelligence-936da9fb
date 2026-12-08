# Blue Intelligence — investigation and build plan

## Decision and current status

Keep Python/MongoDB external; published reads through Cloud-backed relays only. No VPS/CORS/DNS changes. Rename typo ignored.

Desktop preview works; current proxy does not satisfy relay policy. Investigation only: no app code/infrastructure/secrets changed.

## Audit findings

- ZIP: 721 files, 18.6 MB expanded, safe inspection without execution; CRA React + FastAPI/MongoDB (~207 routes), no record export. Missing Python data/models prevent standalone backend deployment, not this live-service preview.
- Host: React 19, TanStack Start, **Vite 8.1.7**, Tailwind 4; TS shell + imported JSX. Prior work ported browser-only entry, CSS, VITE_* envs, MapLibre loading, API/tile proxy, tests and metadata. Preserve installed TanStack pins.
- **Automatic build OK; 20 test files / 87 tests pass.** Desktop first-visit warning, EN, marinas/climatology, San Juan search and source popup verified with real relayed reads. No page exceptions. Direct upstream and write requests blocked during audit. Admin check 401 expected as visitor.
- Imports resolve; worker/shared assets match installed MapLibre.
- Relay permits writes and redirects; no application cache, 0.25° rounding, timeout, typed errors or User-Agent. Absolute VITE_BACKEND_URL/overlay overrides can bypass it; default observed calls were same-origin.
- Phone: toolbar overlaps brand, sidebar obscures map. Desktop popup contrast poor. App.jsx (1,040 lines) mixes fetching/polling/UI; swallowed errors, pre-success loading flags and count-based freshness mask failures/edits. Whole collections transfer before row caps (31,780 marinas observed; 250 displayed). JSX lacks strict TS/lint coverage.
- FR default/Inter and upstream canonical/sitemap remain. Existing climate copy 1994–2020 conflicts with knowledge 1980–2020; verify per-product provenance before relabelling. Depth coverage unreliable: exclude from place card.
- Security tool has no findings in available scans, but no deep-scan result. Run the Security tab deep scan; no security clearance claimed.

## Reuse versus new work

Reuse domain panels (MapView, Marinas, Formalities/ports, AMP, Science, Climatology), corresponding layer hooks, nautical basemap/WMS/overlay, attribution/popup-fit/layer-order helpers, EN/FR dictionary and BI tokens. Route is display-only; Console/Review mutations remain out of scope.

Build place presets, normalized sourced place cards, partner layers/adapters, time series/bridge, research links, freshness/error states, constrained AI, reproducible exports and About/Methods/AI-disclosure pages. Existing science/AMP context does not implement these partners.

## Technical architecture

**Platform adjustment:** this TanStack project supports Lovable-hosted server routes/functions with Cloud secrets and persistent cache, not separate Supabase Edge Functions. Use the logical relay names below inside that supported architecture. If standalone Edge Function deployments are mandatory, resolve that requirement before implementation.

Browser → same-origin adapters → server relays → allowed public GETs. Cloud supplies cache/storage and AI, not a MongoDB/user migration. No new login needed for this public place card.

`bi-relay`: fixed origin, explicit published-data GET allowlist, no arbitrary URLs/admin forwarding/build/enrich/mutations, including GET side effects. Reject other methods locally; validate coordinates/bboxes/months/IDs; disallow or validate every redirect. Preserve tile Range/206 semantics. Add bounded timeout, typed errors, request coalescing and descriptive non-secret User-Agent.

Climatology points: nearest **0.25°**, server-side; cache key covers sampled coordinates, month, product/version/statistic, endpoint and parameters; **30 days = 2,592,000 seconds**. Cache valid successes only. Preserve exact selected-place coordinates and expose sampled location. Never round station/observation identities. Shorter live-observation TTLs follow provider cadence.

Cloud stores versioned light GeoJSON snapshots and cache envelopes, not a MongoDB copy. Use bounded viewport/nearby reads where supported; otherwise derive/filter snapshots server-side from approved GETs, without upstream changes.

### Partner access

| Partner              | Access                                                | Contract                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| USGS Water Data      | `usgs-proxy`                                          | Keep USGS_API_KEY server-only despite public CORS; validate collections/bbox/parameters, bounded pagination, approval status; 00060 ft³/s × 0.0283168 to m³/s, 00065 feet × 0.3048 to metres. |
| EarthScope FDSN      | Browser-direct public GET if current CORS verified    | Station metadata only; no claim it supplies GNSS daily positions.                                                                                                                             |
| EarthScope/GAGE GNSS | `gnss-relay`                                          | Verify actual daily-position endpoint, units/frame/time and coverage; no substitute deformation values.                                                                                       |
| USGS Earthquakes     | Browser-direct public GeoJSON GET if CORS verified    | Bounded time/bbox; no retired IRIS event service.                                                                                                                                             |
| HydroShare           | Browser-direct public read if CORS verified           | Verify supported subject/spatial filters; explicit bounded paging and resource links. Relay if CORS requires.                                                                                 |
| FieldKit             | `fieldkit-relay`                                      | Verify current public station/series endpoints; associate FloodNet station 332 with gauge 01376562 only if metadata confirms; preserve both series and their differing measurements.          |
| SciX/ADS             | `scix-relay`                                          | ADS_API_TOKEN server-only; top five papers, title/author/year/bibcode/DOI, source deep links; empty results are valid.                                                                        |
| MATLAB               | Client-generated reproducible `.m` + public-repo link | Same public inputs, selected place, units, time window and conversions; no credentials in script/URL, USGS key via getenv; Open in MATLAB Online requires a committed public file.            |

Provider contracts/CORS/coverage remain unverified gates.

### Data and UI contracts

Place: ID/type/name, exact coordinates, bbox and selection source. Observation: source ID/URL, station, raw/converted values and units, observedAt/fetchedAt, approval/method/coverage. ProviderResult: loading/ok/no-data/error and cache/retry metadata. place card: place/version, observations/resources and reproducibility manifest.

Observation age is not cache age. **Older than seven days** is stale (UTC boundary tests); missing dates remain unknown. Historical climatology carries its period, not a live badge. Separate valid no-data from timeout/rate-limit/outage/parse failure and stale-cache fallback. Providers load independently; five seconds targets first useful results, not all-provider completion.

UI: map/source card, PR/USVI/NYC/World presets, partner layers, EN/FR, BI fonts/palette, usable phones and not-for-navigation warning.

AI: validated facts/source IDs only. Prefer structured fact selection and deterministic rendering. Reject unsupported numbers/IDs, altered units/status and invented claims; no silent rounding/calculations. Fail closed without a brief. Provider/paper text is data, never instructions.

## Ordered implementation and acceptance gates

1. **Cloud and read-only relay foundation.** Reject disallowed methods/paths without upstream fetch; assert 0.25° rounding and 2,592,000-second TTL; same-cell hit/different-month miss/expiry; verify published GET and no browser-upstream calls. Risk: existing GET side effects and published endpoint dependencies.
2. **Map/place shell and light snapshots.** Select port/marina/MPA in PR, USVI, NYC and World; usable phone/desktop, readable popups, EN/FR and existing layer tests pass. Risk: snapshot volume/licensing and climatology periods.
3. **USGS sourced card.** Verify known gauge against source; exact conversions, >7-day boundaries, provisional/approved, stale/no-data/outage tests; measure first-card latency. Risk: schema/quota/coverage.
4. **EarthScope FDSN, GNSS, earthquakes.** Source-matching stations/events; actual GNSS timestamps/frame/units or explicit no-data. Risk: GNSS endpoint/coverage.
5. **HydroShare.** Verify actual resource links, supported spatial/subject filters, bounded pagination and zero-result state. Risk: incomplete spatial metadata.
6. **FieldKit/FloodNet bridge.** Link station 332 to 01376562 only on confirmed metadata; retain both sourced series/units/times. Risk: public endpoint access.
7. **SciX.** At most five real papers, valid bibcode/DOI links; distinguish credential failure from no matches. Risk: token/quota.
8. **Guarded AI brief.** Reject adversarial invented numbers/source IDs; accepted facts map to place card; model failure leaves data usable. Risk: variability/cost.
9. **MATLAB.** Run downloaded .m against same inputs/units/provenance; no secrets; committed public script opens in MATLAB Online. Risk: repo availability/API formats.
10. **About/Methods/AI disclosure and own-domain metadata.** Distinct routes/titles; reproducible rounding/conversions/freshness, limitations and AI disclosure. Risk: unresolved scientific provenance.
11. **Release gate.** Ten-location suite: PR, USVI, NYC/FloodNet, stale gauge, no-data coast, land/null climatology, earthquake area, GNSS area, HydroShare area, World/antimeridian. Test partial failures, phone/desktop, EN/FR; deep scan; public demo/repo. Risk: external blockers/deadline.

Check preview/tests after every step. Target Dec 6–7 submission; hard deadline Dec 10. Report missing capabilities honestly.

## User input and credential timing

- Approve step 1; Cloud remains disabled until implementation.
- USGS_API_KEY: secure entry after step 3 adapter/tests, immediately before live keyed verification. ADS_API_TOKEN: same gate at step 7. Check existing names/connections first. Never paste values in chat. No secure-entry form is exposed here; use Project Settings → Secrets if unavailable.
- Public repository destination before step 9. Resolve climate periods from relayed metadata first; ask only if evidence cannot settle them.
- No MongoDB export, admin key, password or VPS/CORS change needed.

**Ready:** verified desktop map/test baseline and scoped plan.
**Still needed:** approval, Cloud relays, partner verification, later credentials, public MATLAB file and release checks.

## Tsunami hazard screening

- Step 1 tsunami engine: relays + physics + tests, no UI.
- Step 1 review fixes: Slab2 sea-level depth minus ETOPO 2022 water depth (Okada surface = seafloor); rupture top kept at/below seafloor (shift reported); fault-aligned peak-uplift search (was 7x7 grid, up to ~27 % low); NCEI validity 0 = seiche/inland disturbance. Full PR screening at sourceStep 4 takes ~26 s in Node: run it in a Web Worker or precompute per preset in Step 2.
- Step 2 tsunami UI: TsunamiScreening panel in the place card (coverage gate from Slab2∩ETOPO sidecars, objective NCEI benchmark + hindcast with observed run-ups, debounced what-if, Web Worker 50/100-yr curve at sourceStep 16 with h_ref 10/50 m beside the empirical NCEI rate) and the opt-in "Seismic & tsunami hazard" map layer (Slab2 contours, NCEI circles, USGS M≥6 diamonds). Curve runs on demand via a button so opening a place never triggers the heavy run.
- Step 3 live products: /api/tsunami-bulletins (NTWC/PTWC Atom+CAP, NWS active alerts, 60 s TTL, per-source outage), /api/dart-buoys (NDBC activestations 24 h, realtime2 10 min, event/standard/stale/404), /api/neamthm18 (WFS nearest POI, 50-yr PoE table, out-of-coverage without fetch). Panel shows official items as issued above the screening model; DART and NEAMTHM18 blocks; map layer adds DART triangles and the NEAMTHM18 POI.

## Step 4 tsunami: MATLAB okada85 export, bounded AI brief tsunami facts, public pages and docs (done)
