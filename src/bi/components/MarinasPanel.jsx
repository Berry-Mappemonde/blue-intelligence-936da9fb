import Legend from "./Legend";
import { Anchor, ExternalLink, LoaderCircle, MapPin, Search } from "lucide-react";
import { useId, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { PlaceSnapshotNotice } from "./PlaceShell";
import { byNamedFirst } from "./marinasShared";
import { marinaSubsetLine } from "../i18n/marina-subset";
import { anchorageCount, anchorageText } from "../i18n/anchorages";
import { listCount } from "../lib/listCount";
import { sourceErrorText } from "../lib/sourceErrorText";

const LIST_CAP = 250;
const DEDUP_DISTANCE_KM = 0.5; // 500 meters

/**
 * Haversine distance in km between two lat/lon points.
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Normalize a marina name for comparison: lowercase, trim, collapse whitespace,
 * remove punctuation that doesn't affect identity.
 */
function normalizeName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[‘’'`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?()[\]{}]/g, "");
}

/**
 * Score a marina feature by richness of data (Google Place, website, etc.).
 * Higher score = more detailed.
 */
function marinaRichness(p) {
  let score = 0;
  if (p.has_google_place) score += 10;
  if (p.website) score += 5;
  if (p.email) score += 3;
  if (p.phone) score += 2;
  if (p.opening_hours) score += 1;
  return score;
}

/**
 * Deduplicate marinas with same normalized name within DEDUP_DISTANCE_KM.
 * Keeps the richest entry per group. Returns deduplicated array.
 */
function deduplicateMarinas(features) {
  if (!features.length) return features;
  const groups = new Map();
  for (const f of features) {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [0, 0];
    const norm = normalizeName(p.name);
    if (!norm) {
      // Unnamed marinas: group by coordinate rounding (~100m)
      const key = `unnamed:${lat.toFixed(3)},${lon.toFixed(3)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ feature: f, lat, lon, richness: marinaRichness(p) });
      continue;
    }
    // Named marinas: find existing group with same name within distance
    let matched = false;
    for (const [key, group] of groups) {
      if (key.startsWith("unnamed:")) continue;
      const [groupNorm] = key.split("|");
      if (groupNorm !== norm) continue;
      // Check distance to first entry in group
      const [first] = group;
      if (haversineKm(lat, lon, first.lat, first.lon) <= DEDUP_DISTANCE_KM) {
        group.push({ feature: f, lat, lon, richness: marinaRichness(p) });
        matched = true;
        break;
      }
    }
    if (!matched) {
      const key = `${norm}|${lat.toFixed(4)},${lon.toFixed(4)}`;
      groups.set(key, [{ feature: f, lat, lon, richness: marinaRichness(p) }]);
    }
  }
  // Pick richest from each group
  const deduplicated = [];
  for (const group of groups.values()) {
    group.sort((a, b) => b.richness - a.richness);
    deduplicated.push(group[0].feature);
  }
  return deduplicated;
}

export default function MarinasPanel({
  t,
  lang = "en",
  marinas,
  liveMarinas,
  onFlyTo,
  onRefresh,
  showAnchorages,
  onToggleAnchorages,
  anchoragesStatus,
  anchoragesCount = 0,
  anchoragesErrorCode = null,
  onRetryAnchorages,
  query = "",
  onQuery,
  isLoading = false,
  error = false,
}) {
  const rawFeatures = useMemo(() => marinas?.features || [], [marinas]);
  // Deduplicate before sorting to avoid showing near-duplicates like 't Sas twice
  const features = useMemo(() => deduplicateMarinas(rawFeatures), [rawFeatures]);
  // Named marinas first (A–Z), unnamed OpenStreetMap entries after them.
  const sorted = useMemo(() => {
    const live = new Set(liveMarinas?.features);
    const rows = [...features].sort(byNamedFirst);
    if (rows.length <= LIST_CAP) return rows;
    return [...rows.filter((f) => live.has(f)), ...rows.filter((f) => !live.has(f))];
  }, [features, liveMarinas]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    const serverMatches = new Set(q.length >= 2 ? liveMarinas?.features : []);
    return sorted.filter((f) => {
      const p = f.properties || {};
      return (
        serverMatches.has(f) ||
        (p.name || "").toLowerCase().includes(q) ||
        String(p.osm_id ?? p.id ?? "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [sorted, query, liveMarinas]);

  const visible = filtered.slice(0, LIST_CAP);
  const truncated = filtered.length > LIST_CAP;
  // Use rawFeatures.length for the loaded count to preserve source total (deduplication is display-only)
  const total = Math.max(rawFeatures.length, marinas?.snapshot?.total ?? marinas?.total ?? 0);
  const fmtN = (n) => (typeof t.num === "function" ? t.num(n) : String(n));
  const anchoragesCopy = anchorageText(lang);
  const anchoragesKnown = anchoragesStatus != null;
  const anchoragesReady = anchoragesStatus === "ready";
  const anchoragesLocked = anchoragesKnown && !anchoragesReady;
  const showAnchorageLegend = !anchoragesKnown || anchoragesReady;
  const anchorageNoteId = useId();
  const anchorageErrorId = useId();
  const anchorageNote =
    anchoragesStatus === "empty"
      ? anchoragesCopy.empty
      : anchoragesStatus === "outside"
        ? anchoragesCopy.emptyArea
        : "";

  return (
    <aside
      className="w-[360px] max-w-full shrink-0 flex flex-col border-r border-m-line bg-m-shell min-h-0 font-ui text-[13px] leading-[18px] text-m-fg"
      data-testid="marinas-panel"
    >
      <div className="px-4 pt-4 pb-3 border-b border-m-line shrink-0 max-h-[65%] overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h2 className="text-[15px] leading-5 font-medium text-m-fg">{t("modeMarinas")}</h2>
          {!isLoading && !error && (
            <span
              className="ml-auto shrink-0 text-right text-[12px] leading-4 text-m-fg3 m-num"
              data-testid="marinas-count"
            >
              {/* A search only covers the loaded marinas (plus a capped live query),
                  so a filtered count is out of what is loaded, not the source total. */}
              {listCount(t, {
                matched: filtered.length,
                total: query.trim() ? features.length : total,
                noun: t("marinasCount"),
                filtering: Boolean(query.trim()),
              })}
            </span>
          )}
        </div>
        <PlaceSnapshotNotice snapshot={marinas?.snapshot} lang={lang} onRetry={onRefresh} />
        <div className="relative mb-3">
          <Search
            size={14}
            strokeWidth={1.75}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-m-fg3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            data-testid="marinas-search-input"
            type="text"
            name="marinas-search"
            value={query}
            onChange={(e) => onQuery?.(e.target.value)}
            placeholder={t("marinasSearch")}
            aria-label={t("marinasSearch")}
            className="m-field !pl-8"
          />
        </div>

        {onToggleAnchorages && (
          <div data-testid="anchorages-layer">
            <div className="flex items-start gap-2">
              <label className="flex flex-1 items-start gap-2 min-h-7 text-m-fg2">
                <input
                  type="checkbox"
                  data-testid="anchorages-checkbox"
                  checked={anchoragesReady ? !!showAnchorages : false}
                  disabled={anchoragesLocked}
                  aria-describedby={
                    anchorageNote
                      ? anchorageNoteId
                      : anchoragesStatus === "error"
                        ? anchorageErrorId
                        : undefined
                  }
                  onChange={(event) => {
                    if (anchoragesLocked) return;
                    onToggleAnchorages(event.target.checked);
                  }}
                  className="mt-0.5 accent-m-accent"
                />
                <span>{anchoragesCopy.label}</span>
              </label>
              {anchoragesReady && (
                <span
                  className="shrink-0 text-[12px] leading-4 text-m-fg3 m-num"
                  data-testid="anchorages-count"
                >
                  {anchorageCount(lang, anchoragesCount)}
                </span>
              )}
            </div>
            {anchorageNote && (
              <p
                id={anchorageNoteId}
                data-testid="anchorages-note"
                className="mt-1 text-[12px] leading-4 text-m-fg3"
              >
                {anchorageNote}
              </p>
            )}
            {anchoragesStatus === "loading" && (
              <div
                role="status"
                data-testid="anchorages-loading"
                className="mt-1 flex items-center gap-2 text-[12px] leading-4 text-m-fg3"
              >
                <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                {anchoragesCopy.loading}
              </div>
            )}
            {anchoragesStatus === "error" && (
              <div
                id={anchorageErrorId}
                data-testid="anchorages-error"
                className="mt-1 text-[12px] leading-4 text-m-fg2"
              >
                <span>{sourceErrorText(anchoragesErrorCode, lang)}</span>{" "}
                <Button
                  variant="ghost"
                  onClick={onRetryAnchorages}
                  className="text-m-fg min-h-11"
                  data-testid="anchorages-retry"
                >
                  {anchoragesCopy.retry}
                </Button>
              </div>
            )}
          </div>
        )}

        <Legend t={t} className="m-details mt-3 text-[12px] leading-4" testId="marinas-legend">
          <div className="m-details-body mt-1.5 space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0 opacity-70"
                style={{ background: "#ff4a4a" }}
              />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendMarinaWorld")}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: "#ff4a4a" }} />
              <span className="text-[12px] leading-4 text-m-fg2">
                {t("legendMarinaGooglePlace")}
              </span>
            </div>
            {showAnchorageLegend && (
              <div className="flex items-center gap-2" data-testid="legend-anchorage">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: "#2dd4bf" }}
                />
                <span className="text-[12px] leading-4 text-m-fg2">{anchoragesCopy.legend}</span>
              </div>
            )}
          </div>
        </Legend>
      </div>

      <div className="px-4 py-2 text-xs text-m-fg2 empty:hidden" aria-live="polite">
        {isLoading ? (
          <div role="status" className="flex items-center gap-2">
            <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            {t("marinaLoading")}
          </div>
        ) : error ? (
          <>
            <span>{t("marinaError")}</span>
            <Button variant="ghost" onClick={onRefresh} className="text-m-fg min-h-11">
              {t("retry")}
            </Button>
          </>
        ) : truncated ? null : (
          <span data-testid="marinas-subset">
            {marinaSubsetLine(t("marinaSubset"), lang, {
              shown: visible.length,
              matched: filtered.length,
              total,
              format: fmtN,
            })}
          </span>
        )}
      </div>
      <div
        className="flex-1 min-h-0 overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]"
        data-testid="marinas-list"
      >
        {!isLoading && !error && features.length === 0 && (
          <div className="p-6 text-center text-[13px] leading-[18px] text-m-fg3">
            <Anchor
              size={24}
              strokeWidth={1.75}
              className="mx-auto mb-3 text-m-fg4"
              aria-hidden="true"
            />
            {t("marinasEmpty")}
          </div>
        )}
        {truncated && (
          <p
            className="px-4 py-2 text-[12px] leading-4 text-m-fg3 m-num"
            data-testid="marinas-list-truncated"
          >
            {t("marinasListTruncated")
              .replace("{shown}", fmtN(LIST_CAP))
              .replace("{total}", fmtN(filtered.length))}
          </p>
        )}
        {visible.map((f) => {
          const p = f.properties || {};
          const [lon, lat] = f.geometry?.coordinates ?? [];
          return (
            <button
              key={p.id || p.osm_id}
              type="button"
              data-testid={`marina-row-${p.id}`}
              onClick={() => onFlyTo?.(p.id, lat, lon, f)}
              className="w-full text-left px-4 py-2.5 border-b border-m-line-soft hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-m-accent"
            >
              <div className="flex items-start gap-2">
                <MapPin size={14} className="text-alert mt-0.5 shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] leading-[18px] font-medium text-m-fg truncate">
                    {p.name || t("marinasUnnamed")}
                  </div>
                  <div className="text-[12px] leading-4 tabular-nums text-m-fg3 mt-0.5 truncate">
                    {`${Number(lat).toFixed(3)}, ${Number(lon).toFixed(3)}`}
                    {!String(p.name ?? "").trim() && p.osm_id ? ` · ${p.osm_id}` : ""}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="text-[12px] leading-4 text-m-fg3">
                      {t("marinasSourceOSM")}
                    </span>
                    {p.has_google_place && (
                      <span className="text-[12px] leading-4 text-m-fg2">
                        {t("marinasGooglePlace")}
                      </span>
                    )}
                    {p.website && (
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
          );
        })}
      </div>

      <div className="shrink-0 px-4 py-2 border-t border-m-line">
        <p className="text-[11px] leading-4 text-m-fg3">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="hover:text-white"
          >
            {t("marinasOdbL")}
          </a>
        </p>
      </div>
    </aside>
  );
}
