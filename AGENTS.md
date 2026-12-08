<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Blue Intelligence migration

- The map app lives in src/bi/ as plain JSX ported from Create React App; it is loaded client-only from src/routes/index.tsx because it reads window/localStorage at import time.
- BI reads use the fixed-origin allowlisted GET relay in src/lib/upstream-proxy.server.ts via same-origin /api and /tiles adapters; browser overrides are forbidden to keep upstream access read-only and server-side.
- public/maplibre/ holds the MapLibre worker copied from node_modules; refresh it when upgrading maplibre-gl.
- Only public third-party basemap settings may use VITE variables; BI backend and overlay environment overrides are removed to prevent browser bypasses.
- Relay storage uses a server-only Cloud adapter over private cache/snapshot tables when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and those tables are healthy (`X-BI-Cache-Scope: cloud`). Missing bindings, missing tables, storage errors, and timeouts fall back to the in-process memory store with an honest scope (`process-local-fallback`, or `process-local-schema-pending` when only the tables are missing). That scope is never `cloud` unless Cloud actually answered, and a healthy upstream is never turned into `UPSTREAM_UNAVAILABLE`.
- Marina reads return a projected viewport/search snapshot of at most 250 features; cold source reads still download the full collection because the upstream offers no bounding query.
- Page identity uses src/lib/site-config.ts; regenerate existing static sitemap/robots with scripts/generate-site-files.ts when changing the production origin.
- /api/depth is relayed GET-only with lat/lon kept at 4 decimals (never 0.25° rounding, which would sample the wrong seabed) and a 30-day cache; depth shows only when upstream returns on_land=false.
- Place identity and preset/section rules live in browser-safe src/lib/places.ts; URL state is validated by TanStack Router, so back/forward and shared links preserve exact selections.
- Light snapshot generation lives inside the existing GET relay and projects source MPA anchors with original bounds; capped World results are labeled partial to avoid implying complete coverage.
- Cloud storage uses narrow server-only REST access for these not-yet-generated table types; additive draft migrations apply on acceptance, and browser roles receive no access to server-owned cache envelopes.
- USGS water uses a dedicated GET-only same-origin server relay and the existing private Cloud store; only the server reads the optional partner key, bounded cursors never follow upstream URLs, and expired responses are labeled when used after an upstream failure.
- Water conversions, freshness, source mapping and selection live in a browser-safe domain module shared by tests and the independently loading place-card section; retain the nearest coastal sites and up to three additional numeric-observation sites so silent coastal stations cannot hide available stream gauges. Preserve raw null/EQUIP observations rather than inventing values.

- Projects load the full live catalogue asynchronously by default; only explicit picker choices use isolated runs, and selection request guards prevent late responses replacing current data. The full catalogue uses the existing durable relay cache with a ten-minute TTL to avoid repeated large upstream reads.
- Partner relays (EarthScope stations, GNSS, USGS quakes) share src/lib/partner-relay.server.ts (GET-only, fixed origin, manual redirect, bounded body, coalescing, Cloud cache of validated successes only, 7-day labeled stale); parsing/OLS live in browser-safe src/lib/geo-seismic.ts so tests recompute against recorded fixtures.
- HydroShare uses the shared partner relay with fixed preset keywords (World: sanitized place name, ±1° box), at most 3 explicit pages of 50 and a local coverage filter, because upstream spatial search is disabled; uncovered resources are labeled regional keyword matches and DOIs are shown only when published.
- GNSS velocity is returned as a server-side summary (never the raw series), only for series ≥3 years and ≥100 epochs, labeled as a white-noise formal uncertainty of a linear fit without seasonal model or offsets.
- Tsunami screening keeps NCEI/USGS access in fixed-origin GET relays and all physics in pure TypeScript; scientific grids and expected checks come only from the committed real assets/fixtures, with missing inputs represented as null rather than invented values.
- Tsunami UI composes tsunami-physics through browser-safe helpers (tsunami-coverage, tsunami-scenario, slab2-contours, tsunami-assets) so the panel never reimplements physics; the 50/100-yr curve runs on demand in src/bi/workers/tsunamiScreening.worker.ts (setTimeout fallback) to keep the UI responsive. Map ↔ panel coupling uses window CustomEvents `bi:tsunami-select` and `bi:tsunami-whatif`.
- Official tsunami products (tsunami.gov, NWS) are relayed and rendered verbatim in their own block, never merged with or rephrased by the screening model; live relays live in src/lib/tsunami-live-relays.server.ts with pure parsers in src/lib/tsunami-live.ts (regex tag extractor, no DOMParser on the server).
- matlab/okada85.m must stay byte-identical to OKADA85_MATLAB in src/lib/okada85-matlab.ts (test-enforced) so the shipped function and generated scripts never drift.
- Tsunami AI-brief facts come only from src/lib/tsunami-ledger.ts (relay JSON + panel engine state via tsunami-export-state.ts) in reserved slots (GENERIC_FACT_CAP + TSUNAMI_FACT_CAP = 32); bulletin text stays untrustedText and warning phrasing fails closed.
