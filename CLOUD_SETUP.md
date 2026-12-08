# Step 2 durable storage — accept the draft

Cloud is enabled and healthy. There are currently no public application tables.
This draft stages schema changes for acceptance, without changing the live database. The map continues through a deliberately
labeled `process-local-schema-pending` adapter, not a claim of durable storage.
If `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing, or Cloud returns an error or times out, the adapter uses `process-local-fallback` and still serves the upstream read. Neither label is reported as `cloud`.

Accept this draft to create the staged additive, private application tables:

| Table                     | Columns                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `public.bi_relay_entries` | `cache_key text PRIMARY KEY`, `body jsonb NOT NULL`, `expires_at timestamptz NOT NULL`                        |
| `public.bi_snapshots`     | `id text PRIMARY KEY`, `snapshot_key text NOT NULL`, `body jsonb NOT NULL`, `expires_at timestamptz NOT NULL` |

Grant all table privileges to `service_role` only in the same migration,
then enable RLS on both tables; do not grant browser roles access or add public
write/read policies. Index `bi_snapshots (snapshot_key, expires_at desc)` and
both expiration columns. No user accounts or profile table are needed.
These are server-owned cache envelopes, not user-owned records.

`body` stores `{text, headers, status, expires}`; `expires` is epoch milliseconds.
Snapshot rows are immutable versions, identified by snapshot key and expiry;
reads use the newest version. Climatology and depth retain exactly 2,592,000
seconds. Light place snapshots and their source indexes retain the prior marina
refresh interval of 300 seconds. Existing ordinary relay reads retain 60 seconds.
Expiry is enforced at read time; no schedule or bulk deletion is created here.

After accepting the draft, verify `X-BI-Cache-Scope:
cloud`, a hit across two fresh server instances, exact expiry, and version readback.
The adapter switches automatically when tables exist; no additional secrets are
required. Durable readback has deliberately not been tested against absent tables.

## Snapshot limits and scientific honesty

All snapshots are generated exclusively inside the existing allowlisted GET relay
from published BI data. Each has a source, UTC generation date, schema version,
preset bounds, original/returned counts and a truncation flag. World is a light
subset, not a complete catalogue; unsupported places are explicitly unavailable.
Per-preset coordinates are never rounded. MPA snapshots use exact source anchors
and retain original geometry bounds; their light map representation is a point.
Snapshots are at most 500,000 bytes including the metadata envelope.

No Step 3 provider calls, credentials, live database changes, buckets, schedules or
VPS/CORS/DNS modifications were performed in this draft.

## Earth observation credentials in Lovable Secrets

In the Lovable project, open **Secrets** and add the server-side values for the providers you use.

| Provider                        | Secret names                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------- |
| Copernicus Data Space Ecosystem | `CDSE_CLIENT_ID` and `CDSE_CLIENT_SECRET`, or `CDSE_USERNAME` and `CDSE_PASSWORD` |
| Copernicus Marine               | `CMEMS_USERNAME` and `CMEMS_PASSWORD`                                             |
| NASA Earthdata                  | `EARTHDATA_TOKEN`, or `EARTHDATA_USERNAME` and `EARTHDATA_PASSWORD`               |
| NASA APIs                       | `NASA_API_KEY`                                                                    |
| NASA FIRMS                      | `FIRMS_MAP_KEY`                                                                   |

The CMEMS point relay and the public CMEMS and NASA GIBS map tiles use public endpoints. Keep provider credentials in Lovable Secrets and leave the `VITE_*` namespace for public settings.
