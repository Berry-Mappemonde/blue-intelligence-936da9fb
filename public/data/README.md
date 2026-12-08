# Static data assets

## Berry-Mappemonde expedition

`expedition-route.geojson` is a snapshot of the [official route](https://blueintelligence.online/api/route)
captured on 2026-12-05. The map and stop list share this fallback when the live relay is unavailable.

## Tsunami hazard screening

Real extracts from public sources. **No synthetic or invented values.** Regenerate with
`scripts/extract-tsunami-assets.py` (Python + netCDF4); checksums are in the JSON sidecars.

| File                                                       | Source                                                                                                                                                                                                                                        | Extract                                                                                                                                                                                      |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slab2/car_slab2_{dep,dip,str,unc}.i16` + `car_slab2.json` | USGS Slab2 (Hayes et al. 2018, Science 362:58, doi:10.1126/science.aat4723), data doi:10.5066/F7PV6JNV, ScienceBase item 5aa1b00ee4b0b1c392e86467, archive `Slab2Distribute_Mar2018.tar.gz`, grids `car_slab2_*_02.24.18.grd`. Public domain. | 0.05° grid cropped to its finite extent (10.10–20.10°N, 70.95–57.45°W, 201×271), int16 LE, value = int / scale, nodata −32768 = outside the Slab2 clipping mask. Depth in km, negative down. |
| `etopo/etopo2022-pr-usvi-2arcmin.i16` + `.json`            | NOAA NCEI ETOPO 2022 v1, 60 arc-second bedrock elevation (doi:10.25921/fd45-gt74), read via NCEI THREDDS OPeNDAP. Public domain.                                                                                                              | 10.008–23.008°N, 71.992–57.992°W, every 2nd sample (exact source values, no interpolation), 391×421, int16 LE metres, positive up; ocean depth h = −z.                                       |

Layout of every `.i16`: row-major, rows south→north (latitude ascending), columns west→east.
Index: `row = round((lat − lat0)/dlat)`, `col = round((lon − lon0)/dlon)`, `value = buf[row*ncols + col]`.

Spot checks (also in `src/lib/fixtures/tsunami-asset-samples.json`):

- ETOPO at (19.808°N, −66.492°) = −8367 m (Puerto Rico Trench); (18.508°N, −66.092°) = −394 m; (15.008°N, −67.992°) = −4570 m.
- Slab2 at (19.00°N, −66.00°): depth −36.9 km, dip 27.09°, strike 91.96°, unc 13.96 km.

## Place snapshots

`places-v1/<preset>/<type>.json` holds successful captures of the published Blue
Intelligence relay. Each file records its source URL and generation time.
The feature records and coverage counts come from the published data.
World marinas stay partial: the relay keeps that snapshot inside 500,000 bytes
and labels it truncated. The marina total is the published collection
`https://blueintelligence.online/api/marinas` after harbour-office names are
removed (`src/lib/marina-catalogue.ts`). World ports are returned in full.

The New York / FloodNet files use the `ny-floodnet` directory and the existing
`nyc` relay key. The empty New York ports file records a successful response
with zero entries. The exact New York protected-area endpoint returned HTTP 502.
The bundled file uses the same snapshot builder and original source anchors,
filtered to the preset from a successful regional ProtectedSeas collection.
[Published regional source](https://lovable.blueintelligence.online/api/amp?bbox=-80%2C35%2C-66%2C47)
