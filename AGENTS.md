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
- Data comes from the existing Python/MongoDB service (default https://blueintelligence.online, override with BI_UPSTREAM_URL): src/routes/api/$.ts and src/routes/tiles/$.ts proxy same-origin requests through src/lib/upstream-proxy.server.ts, because the upstream sends no CORS headers for other origins.
- public/maplibre/ holds the MapLibre worker copied from node_modules; refresh it when upgrading maplibre-gl.
- CRA env vars were renamed REACT_APP_* -> VITE_* (VITE_BACKEND_URL, VITE_SEAMAP_STYLE_URL, VITE_BI_OVERLAY_URL).
