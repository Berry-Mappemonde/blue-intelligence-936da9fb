# Recorded Open-Meteo sargassum forcing fields

| File                           | Query point (lat, lon) | Fetched (UTC)       | First hour (UTC) |
| ------------------------------ | ---------------------- | ------------------- | ---------------- |
| sargassum-demo-road-town.json  | 18.426, -64.623        | 2026-12-10 04:31:48 | 2026-12-10 00:00 |
| sargassum-demo-port-zante.json | 17.293, -62.725        | 2026-12-10 04:31:48 | 2026-12-10 00:00 |

- Data: Open-Meteo (https://open-meteo.com), licence CC BY 4.0 (https://open-meteo.com/en/license). Currents: Open-Meteo Marine, MeteoFrance SMOC (Copernicus Marine Service, doi:10.48670/moi-00016). Wind: Open-Meteo Forecast, 10 m. The panel keeps the Open-Meteo credit visible.
- Request: the same as the live relay (src/lib/sargassum-relay.server.ts). An 11×11 grid at 0.3° (121 points, ±1.5°) around the query point; Marine `hourly=ocean_current_velocity,ocean_current_direction&cell_selection=sea`, Forecast `hourly=wind_speed_10m,wind_direction_10m`; both `forecast_days=8&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601` (192 hourly steps). The exact URLs are in each file's `source.marineUrl` / `source.windUrl`.
- Changes: hourly speed + direction were converted to east/north components in m/s (`parseOpenMeteoVectors`: currents "to", wind "from") and duplicate nodes collapsed (`dedupeForcingNodes`). Nothing is filled in.
- Use: served only when the live Open-Meteo read fails (rate limit, timeout, outage) and no stored field may be served, and only until 48 h after the field's first hour. The panel labels it as the recorded field with its fetch time, and arrival days count from its first hour.
- Re-record (from the repo root, needs network access to Open-Meteo): `npx tsx scripts/record-sargassum-fields.ts`. It writes nothing if either read is not live.
