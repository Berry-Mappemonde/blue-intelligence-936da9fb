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
- Climatology caching is process-local with request coalescing in this draft; durable Cloud caching remains a release gate because draft work cannot enable Cloud or change schema.
- Marina reads return a projected viewport/search snapshot of at most 250 features; cold source reads still download the full collection because the upstream offers no bounding query.
- Page identity uses src/lib/site-config.ts; regenerate existing static sitemap/robots with scripts/generate-site-files.ts when changing the production origin.
- /api/depth is relayed GET-only with lat/lon kept at 4 decimals (never 0.25° rounding, which would sample the wrong seabed) and a 30-day cache; depth shows only when upstream returns on_land=false.
