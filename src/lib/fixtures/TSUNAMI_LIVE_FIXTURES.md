# Live tsunami-product fixtures (recorded verbatim 2026-12-03 ~23:10 UTC)

| File | Recorded from |
|---|---|
| tsunami-gov-PAAQAtom.xml / PAAQCAP.xml | https://www.tsunami.gov/events/xml/PAAQAtom.xml, PAAQCAP.xml (NTWC; latest = Tsunami Information, 2026-12-03 20:11:49 UTC, "NO tsunami danger") |
| tsunami-gov-PHEBAtom.xml / PHEBCAP.xml | https://www.tsunami.gov/events/xml/PHEBAtom.xml, PHEBCAP.xml (PTWC) |
| nws-alerts-active-tsunami-empty.json | https://api.weather.gov/alerts/active?event=Tsunami%20Warning,Tsunami%20Advisory,Tsunami%20Watch (0 active) |
| nws-alerts-tsunami-warning-2026-11-29.json | https://api.weather.gov/alerts?event=Tsunami%20Warning&limit=3 — REAL historical (expired) warnings, Aleutians 2026-11-29; use only to test rendering of a warning, label as historical in tests |
| ndbc-activestations-dart.xml | https://www.ndbc.noaa.gov/activestations.xml filtered to type="dart" lines (header/footer kept) |
| ndbc-41421.dart / ndbc-42407.dart | https://www.ndbc.noaa.gov/data/realtime2/<id>.dart |
| ndbc-41424-404.txt | same URL for 41424 -> HTTP 404 (station listed by NDBC elsewhere but no realtime2 file) |
| neamthm18-{marseille,lisbon}.json, neamthm18-sanjuan-empty.json | https://services.tsunamidata.org/NEAMTHM18/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=NEAMTHM18:neamthm18&outputFormat=application/json&bbox=<lon-0.5>,<lat-0.5>,<lon+0.5>,<lat+0.5> |

NDBC .dart columns: YY MM DD hh mm ss T HEIGHT(m). T = measurement type: 1 = 15-min (standard), 2 = 1-min (event), 3 = 15-s (event). Standard-mode data arrive in batches, hours late.
NEAMTHM18 fields p{M}e_{EE}{stat}: Maximum Inundation Height (m) for a probability of exceedance M x 10^-EE IN 50 YEARS (not annual); stat = avg | p02 | p16 | p50 | p84 | p98. -9.9 = no value. Source: tsumaps-neam.eu web-services page; doi:10.13127/tsunami/neamthm18; CC BY 4.0.
