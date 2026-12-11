import Legend from "./Legend";
import { ExternalLink, FlaskConical, MapPin, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  formatScienceArea,
  scienceHasBox,
  scienceWideArea,
  toBridgedPlace,
} from "../../lib/bi-bridges";
import { mapLayersHelp } from "../i18n/mapLayersHelp";
import { listCount } from "../lib/listCount";
import { containsPoint } from "../../lib/places";

const EMODNET_LAYERS = [
  ["bathymetry", "Bathymetry", "Bathymétrie"],
  ["substrate", "Seabed", "Fonds marins"],
  ["cables", "Subsea cables", "Câbles sous-marins"],
];

const LIST_CAP = 250;

/** Map bounds ("w,s,e,n" or an array) as numbers, or null when unknown. */
function parseViewport(viewport) {
  const parts =
    typeof viewport === "string"
      ? viewport.split(",").map((part) => (part.trim() ? Number(part) : NaN))
      : viewport;
  if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [w, , e] = parts;
  // At world zoom every record is in view: no need to filter.
  if (e - w >= 300) return null;
  return parts;
}

// A wide-area record matches a view its box overlaps, unless the box is so
// large (Azur Buoy: [7.83, -90, 180, 90]) that it says nothing about this view.
const VIEW_MATCH_MAX_SPAN_DEG = 45;

/** A coordinate, with "" and null as missing (Number("") would be 0). */
const coord = (value) => (value == null || value === "" ? NaN : Number(value));

/**
 * True when a record belongs to the map view: its wide-area box overlaps the
 * view, or its point (or any point of a cruise track) is inside it.
 */
function inViewport(feature, bbox) {
  const p = feature.properties || {};
  const geometry = feature.geometry || {};
  const isTrack = geometry.type === "LineString" || geometry.type === "MultiLineString";
  const area = !isTrack && p.kind !== "argo_float" ? scienceWideArea(p) : null;
  if (area) {
    const tooBig =
      Math.abs(area.north - area.south) >= VIEW_MATCH_MAX_SPAN_DEG ||
      Math.abs(area.east - area.west) >= VIEW_MATCH_MAX_SPAN_DEG;
    if (tooBig) return false;
    const [w, s, e, n] = bbox;
    return !(area.east < w || area.west > e || area.north < s || area.south > n);
  }
  const points =
    geometry.type === "LineString"
      ? geometry.coordinates || []
      : geometry.type === "MultiLineString"
        ? (geometry.coordinates || []).flat()
        : [
            [
              Number.isFinite(coord(p.lon)) ? p.lon : geometry.coordinates?.[0],
              Number.isFinite(coord(p.lat)) ? p.lat : geometry.coordinates?.[1],
            ],
          ];
  return points.some((point) => {
    const lon = coord(point?.[0]);
    const lat = coord(point?.[1]);
    return Number.isFinite(lon) && Number.isFinite(lat) && containsPoint(bbox, lon, lat);
  });
}
const COLOR = "#a78bfa";

const SOURCE_FILTERS = [
  { id: "all", labelKey: "scienceAllSources" },
  { id: "sextant", label: "Sextant" },
  { id: "odatis", label: "ODATIS" },
  { id: "edmed", label: "EDMED" },
  { id: "argo", label: "Argo" },
  { id: "csr", label: "CSR" },
  { id: "sentinel-pilot", labelKey: "scienceFilterSentinel" },
];

/**
 * SciencePanel — Science-mode side list: ocean datasets
 * (Sextant/ODATIS/EDMED) + Argo floats + CSR tracks, filtered by source.
 */
export default function SciencePanel({
  t,
  lang,
  science,
  onFlyTo,
  onRefresh,
  onOpenPlaceAt,
  scienceWms,
  onToggleWms,
  viewport = null,
  sourceFilter = "all",
  onSourceFilter,
  loading = false,
  error = false,
}) {
  const [query, setQuery] = useState("");
  // The list follows the map view; a search still looks everywhere.
  const [followMap, setFollowMap] = useState(true);
  const viewBbox = useMemo(() => parseViewport(viewport), [viewport]);
  const byView = followMap && Boolean(viewBbox) && !query.trim();
  const [pilot, setPilot] = useState(null);
  const setSourceFilter = onSourceFilter || (() => {});
  const upstream = useMemo(() => science?.features || [], [science]);
  const needsPilot =
    sourceFilter === "sentinel-pilot" &&
    !loading &&
    !upstream.some((feature) => feature.properties?.source === "sentinel-pilot");

  useEffect(() => {
    if (!needsPilot || pilot !== null) return;
    const controller = new AbortController();
    fetch("/data/satellite-pilot-v1.json", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Satellite pilot unavailable");
        return response.json();
      })
      .then(({ items }) =>
        items.map((item) => ({
          id: item.id,
          properties: {
            ...item,
            name: item.title,
            provider: item.agency,
            date: item.observedAtUtc,
            pilot: true,
          },
          geometry: { type: "Point", coordinates: [item.lon, item.lat] },
        })),
      )
      .then((items) => {
        if (!controller.signal.aborted) setPilot(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPilot([]);
      });
    return () => controller.abort();
  }, [needsPilot, pilot]);

  const features = useMemo(
    () => (needsPilot && pilot?.length ? [...upstream, ...pilot] : upstream),
    [needsPilot, pilot, upstream],
  );
  // The Satellite pilot file is fetched when that filter is picked: until it
  // answers, say "loading", not "0 of N".
  const pilotLoading = needsPilot && pilot === null;
  const unavailable = error && !loading && features.length === 0 && !(needsPilot && pilot === null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return features.filter((f) => {
      const p = f.properties || {};
      if (sourceFilter !== "all" && p.source !== sourceFilter) return false;
      if (!q) return !byView || inViewport(f, viewBbox);
      return (
        (p.name || "").toLowerCase().includes(q) ||
        (p.provider || "").toLowerCase().includes(q) ||
        (p.doi || "").toLowerCase().includes(q) ||
        String(p.wmo || "")
          .toLowerCase()
          .includes(q) ||
        String(p.ship || "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [features, query, sourceFilter, byView, viewBbox]);

  const visible = filtered.slice(0, LIST_CAP);
  const fmtN = (n) => (typeof t.num === "function" ? t.num(n) : String(n));
  const truncated = filtered.length > LIST_CAP;
  const argoCount = features.filter((f) => f.properties?.kind === "argo_float").length;
  const cruiseCount = features.filter((f) => f.properties?.kind === "cruise").length;
  const datasetCount = features.length - argoCount - cruiseCount;

  return (
    <aside
      className="w-[360px] max-w-full shrink-0 flex flex-col border-r border-m-line bg-m-shell min-h-0 font-ui text-[13px] leading-[18px] text-m-fg"
      data-testid="science-panel"
    >
      <div className="px-4 pt-4 pb-3 border-b border-m-line shrink-0 max-h-[65%] overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h2 className="text-[15px] leading-5 font-medium text-m-fg">{t("modeScience")}</h2>
          {!(loading && features.length === 0) && !pilotLoading && !unavailable && (
            <span
              className="ml-auto shrink-0 text-right text-[12px] leading-4 text-m-fg3 m-num"
              data-testid="science-count"
            >
              {listCount(t, {
                matched: filtered.length,
                total: features.length,
                noun: t("scienceCount"),
                filtering: sourceFilter !== "all" || Boolean(query.trim()) || byView,
              })}
            </span>
          )}
        </div>
        <p className="text-[12px] leading-4 text-m-fg3 mb-3">{t("scienceSubtitle")}</p>
        <div className="relative mb-2">
          <Search
            size={14}
            strokeWidth={1.75}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-m-fg3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            data-testid="science-search-input"
            type="text"
            name="science-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("scienceSearch")}
            aria-label={t("scienceSearch")}
            className="m-field !pl-8"
          />
        </div>
        <div className="flex flex-wrap gap-1 mb-2" data-testid="science-source-filter">
          {SOURCE_FILTERS.map((s) => (
            <button
              key={s.id}
              type="button"
              data-testid={`science-filter-${s.id}`}
              onClick={() => setSourceFilter(s.id)}
              aria-pressed={sourceFilter === s.id}
              className={`min-h-7 px-2 text-[12px] leading-4 border rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${
                sourceFilter === s.id
                  ? "border-m-line-strong bg-m-selected text-m-fg"
                  : "border-m-line text-m-fg2 hover:text-m-fg hover:bg-m-raised"
              }`}
            >
              {s.labelKey ? t(s.labelKey) : s.label}
            </button>
          ))}
        </div>
        {viewBbox && (
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <button
              type="button"
              data-testid="science-follow-map"
              onClick={() => setFollowMap((on) => !on)}
              aria-pressed={followMap}
              className={`min-h-7 px-2 text-[12px] leading-4 border rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${
                followMap
                  ? "border-m-line-strong bg-m-selected text-m-fg"
                  : "border-m-line text-m-fg2 hover:text-m-fg hover:bg-m-raised"
              }`}
            >
              {t("scienceFollowMap")}
            </button>
            {followMap && query.trim() && (
              <span className="text-[11px] leading-4 text-m-fg3">
                {t("scienceSearchEverywhere")}
              </span>
            )}
          </div>
        )}
        {onToggleWms && (
          <>
            <div role="group" aria-label="EMODnet" className="flex flex-wrap gap-1">
              {EMODNET_LAYERS.map(([id, en, fr]) => (
                <button
                  key={id}
                  type="button"
                  className="nav-tab border border-m-line rounded-md"
                  aria-pressed={Boolean(scienceWms?.[id])}
                  onClick={() => onToggleWms(id, !scienceWms?.[id])}
                >
                  {lang === "fr" ? fr : en}
                </button>
              ))}
            </div>
            <p
              data-testid="science-wms-not-filter"
              className="mt-1 text-[12px] leading-4 text-m-fg3"
            >
              {mapLayersHelp(lang).scienceLayersNote}
            </p>
          </>
        )}
        <Legend t={t} className="m-details mt-3 text-[12px] leading-4" testId="science-legend">
          <div className="m-details-body mt-1.5 space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLOR }} />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendScienceDataset")}</span>
              <span className="ml-auto shrink-0 text-right text-m-fg3 m-num">{datasetCount}</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full shrink-0 border-2"
                style={{ borderColor: COLOR, background: "rgba(167,139,250,0.2)" }}
              />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendScienceArgo")}</span>
              <span className="ml-auto shrink-0 text-right text-m-fg3 m-num">{argoCount}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-0.5 shrink-0" style={{ background: COLOR }} />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendScienceCruise")}</span>
              <span className="ml-auto shrink-0 text-right text-m-fg3 m-num">{cruiseCount}</span>
            </div>
          </div>
        </Legend>
      </div>

      <div
        className="flex-1 min-h-0 overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]"
        data-testid="science-list"
      >
        {unavailable && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid="science-error"
          >
            <p>{t("scienceError")}</p>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="mt-3 min-h-7 px-2 text-[12px] leading-4 border border-m-line rounded-md text-m-fg2 hover:text-m-fg hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
              >
                {t("retry")}
              </button>
            )}
          </div>
        )}
        {(features.length === 0 || pilotLoading) && !unavailable && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid={loading || pilotLoading ? "science-loading" : "science-empty"}
            role={loading || pilotLoading ? "status" : undefined}
          >
            <FlaskConical
              size={24}
              strokeWidth={1.75}
              className="mx-auto mb-3 text-m-fg4"
              aria-hidden="true"
            />
            {t(loading || pilotLoading ? "scienceLoading" : "scienceEmpty")}
          </div>
        )}
        {features.length > 0 && filtered.length === 0 && !pilotLoading && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid="science-filter-empty"
          >
            <p>
              {t(
                query.trim()
                  ? "scienceNoMatch"
                  : byView
                    ? "scienceNoneInView"
                    : "scienceSourceEmpty",
              )}
            </p>
            {byView && (
              <button
                type="button"
                data-testid="science-show-everywhere"
                onClick={() => setFollowMap(false)}
                className="mt-3 min-h-7 px-2 text-[12px] leading-4 border border-m-line rounded-md text-m-fg2 hover:text-m-fg hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
              >
                {t("scienceShowEverywhere")}
              </button>
            )}
            {sourceFilter !== "all" && (
              <button
                type="button"
                data-testid="science-filter-empty-show-all"
                onClick={() => setSourceFilter("all")}
                className="mt-3 min-h-7 px-2 text-[12px] leading-4 border border-m-line rounded-md text-m-fg2 hover:text-m-fg hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
              >
                {t("scienceShowAllSources")}
              </button>
            )}
          </div>
        )}
        {truncated && (
          <p
            className="px-4 py-2 text-[12px] leading-4 text-m-fg3 m-num"
            data-testid="science-list-truncated"
          >
            {t("marinasListTruncated")
              .replace("{shown}", fmtN(LIST_CAP))
              .replace("{total}", fmtN(filtered.length))}
          </p>
        )}
        {visible.map((f) => {
          const p = f.properties || {};
          const isArgo = p.kind === "argo_float";
          const isCruise = p.kind === "cruise";
          const [pointLon, pointLat] =
            f.geometry?.type === "Point" ? (f.geometry.coordinates ?? []) : [];
          const rawLat = p.lat ?? pointLat;
          const rawLon = p.lon ?? pointLon;
          const lat = rawLat == null || rawLat === "" ? NaN : Number(rawLat);
          const lon = rawLon == null || rawLon === "" ? NaN : Number(rawLon);
          // A record for a wide area has only the centre of its box as a point.
          const area = !isArgo && !isCruise ? scienceWideArea(p) : null;
          // Any box with extent: lat/lon is its centre, so it is approximate.
          const boxCentre = !isArgo && !isCruise && scienceHasBox(p);
          const place = toBridgedPlace({
            kind: "science",
            id: p.id ?? f.id,
            name: p.name,
            lat,
            lon,
            source: p.provider || p.source,
            areaCentre: boxCentre,
          });
          const sub = isArgo
            ? [
                p.wmo ? `WMO ${p.wmo}` : null,
                p.profile_date ? String(p.profile_date).slice(0, 10) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : isCruise
              ? [p.ship, [p.start, p.end].filter(Boolean).join(" → ")].filter(Boolean).join(" · ")
              : p.provider ||
                (p.date
                  ? String(p.date).slice(0, 10)
                  : area
                    ? `${lang === "fr" ? "Zone" : "Area"} ${formatScienceArea(area, lang)}`
                    : place
                      ? `${boxCentre ? "≈ " : ""}${lat.toFixed(2)}, ${lon.toFixed(2)}`
                      : "");
          return (
            <div key={p.id ?? f.id} className="border-b border-m-line-soft">
              <button
                type="button"
                data-testid={`science-row-${p.id}`}
                onClick={() => onFlyTo?.(p.id, lat, lon, area)}
                disabled={!place}
                className="w-full text-left px-4 py-2.5 hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-m-accent"
                title={t("scienceFlyTo")}
              >
                <div className="flex items-start gap-2">
                  <MapPin size={13} className="text-m-fg3 mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] leading-[18px] font-medium text-m-fg truncate">
                      {p.name || t(isCruise ? "scienceUnnamedCruise" : "scienceUnnamed")}
                    </div>
                    <div className="text-[12px] leading-4 text-m-fg3 m-num mt-0.5 truncate">
                      {p.pilot
                        ? [sub, p.mission, p.date?.slice(0, 10)].filter(Boolean).join(" · ")
                        : sub}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-[12px] leading-4 text-m-fg3">
                        {isArgo
                          ? t("scienceArgoFloat")
                          : isCruise
                            ? t("scienceCruise")
                            : p.source || t("scienceDataset")}
                      </span>
                      {p.doi && <span className="text-[12px] leading-4 text-m-fg3">DOI</span>}
                      {p.url && !p.pilot && (
                        <ExternalLink
                          size={14}
                          strokeWidth={1.75}
                          className="text-m-fg3 ml-auto shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </button>
              {p.pilot && (
                <a
                  className="m-link ml-4 mb-2 text-xs"
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {lang === "fr" ? "Catalogue de l’agence" : "Agency catalogue"}
                </a>
              )}
              {place && onOpenPlaceAt && !area && (
                <button
                  type="button"
                  className="m-link ml-4 mb-2 min-h-7 text-xs"
                  onClick={() => onOpenPlaceAt(place)}
                >
                  {lang === "fr" ? "Ouvrir la fiche côtière ici" : "Open coastal card here"}
                </button>
              )}
              {area && (
                <p
                  className="ml-4 mb-2 text-[11px] leading-4 text-m-fg3"
                  data-testid={`science-wide-area-${p.id}`}
                >
                  {lang === "fr"
                    ? `Zone étendue (${formatScienceArea(area, "fr")}) : pas de point unique pour une fiche côtière.`
                    : `Wide area (${formatScienceArea(area)}): no single point for a coastal card.`}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="shrink-0 px-4 py-2 border-t border-m-line">
        <p className="text-[11px] leading-4 text-m-fg3">
          {needsPilot && pilot?.length > 0
            ? lang === "fr"
              ? "Catalogue pilote statique · références de scènes à vérifier auprès des agences"
              : "Static pilot catalogue · verify scene references with the agencies"
            : t("scienceAttribution")}
        </p>
      </div>
    </aside>
  );
}
