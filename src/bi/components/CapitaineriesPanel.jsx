import Legend from "./Legend";
import {
  ChevronRight,
  Radio,
  ExternalLink,
  MapPin,
  Search,
  Mail,
  Clock,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import { formatCapitainerieSource } from "../lib/capitainerieSource";
import { phoneQueryMatches } from "../lib/phoneMatch";
import { officeHasPhoneOrVhf, officePhone, officeVhf, sortOffices } from "@/lib/office-contact";

const LIST_CAP = 250;
const COLOR = "#38bdf8";
const VIEWPORT_ZOOM_THRESHOLD = 7;

/**
 * Extract a human-readable locality from capitainerie properties.
 * Tries curated `locality`, then OSM address tags, then falls back to rounded coordinates.
 */
function getLocality(p) {
  if (p.locality && typeof p.locality === "string" && p.locality.trim()) {
    return p.locality.trim();
  }
  // OSM address tags
  const city = p["addr:city"] || p["addr:town"] || p["addr:village"] || p["addr:hamlet"];
  const state = p["addr:state"] || p["addr:province"] || p["addr:region"];
  const country = p["addr:country"];
  const parts = [city, state, country].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  return null;
}

/**
 * Check if a feature is within the viewport bounds.
 */
function isInViewport(feature, center, zoom) {
  if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lon)) return false;
  const [lon, lat] = feature.geometry?.coordinates || [0, 0];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  // Rough viewport radius in degrees based on zoom (approximate)
  // At zoom 7, ~1.4° lat/lon per tile; viewport ~3-4 tiles wide
  const radiusDeg = Math.max(0.5, 3 / Math.pow(2, zoom - 7));
  return Math.abs(lat - center.lat) <= radiusDeg && Math.abs(lon - center.lon) <= radiusDeg;
}

export default function CapitaineriesPanel({
  t,
  lang = "en",
  capitaineries,
  onFlyTo,
  onRefresh,
  loading = false,
  error = false,
  mapCenter = null,
  mapZoom = null,
}) {
  const [query, setQuery] = useState("");
  // Named offices first, then unnamed ones with a contact, then the rest, before the 250 cap.
  const baseFeatures = useMemo(
    () => sortOffices(capitaineries?.features || [], lang),
    [capitaineries, lang],
  );

  // When no search query and map is zoomed in (>= 7), prioritize features in viewport
  const features = useMemo(() => {
    const q = query.trim();
    if (q || !mapCenter || typeof mapZoom !== "number" || mapZoom < VIEWPORT_ZOOM_THRESHOLD) {
      return baseFeatures;
    }
    const inViewport = [];
    const outOfViewport = [];
    for (const f of baseFeatures) {
      if (isInViewport(f, mapCenter, mapZoom)) {
        inViewport.push(f);
      } else {
        outOfViewport.push(f);
      }
    }
    // Within each group, the original sortOffices order (named first, then contact, etc.) is preserved
    return [...inViewport, ...outOfViewport];
  }, [baseFeatures, query, mapCenter, mapZoom]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return features;
    return features.filter((f) => {
      const p = f.properties || {};
      const phone = officePhone(p);
      return (
        (p.name || "").toLowerCase().includes(q) ||
        String(p.osm_id || "")
          .toLowerCase()
          .includes(q) ||
        String(phone || "")
          .toLowerCase()
          .includes(q) ||
        String(p.email || "")
          .toLowerCase()
          .includes(q) ||
        phoneQueryMatches(query, phone)
      );
    });
  }, [features, query]);

  const visible = filtered.slice(0, LIST_CAP);
  const truncated = filtered.length > LIST_CAP;
  const failedEmpty = Boolean(error) && !loading && features.length === 0;
  const pendingEmpty = loading && features.length === 0;
  const withContact = features.filter((f) => officeHasPhoneOrVhf(f.properties)).length;
  const withV3 = features.filter(
    (f) =>
      f.properties?.email ||
      f.properties?.opening_hours ||
      f.properties?.has_clearance_desk != null ||
      f.properties?.confidence_level ||
      f.properties?.official_evidence,
  ).length;

  return (
    <aside
      className="w-[360px] max-w-full shrink-0 flex flex-col border-r border-m-line bg-m-shell min-h-0 font-ui text-[13px] leading-[18px] text-m-fg"
      data-testid="capitaineries-panel"
    >
      <div className="px-4 pt-4 pb-3 border-b border-m-line shrink-0 max-h-[65%] overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h2 className="text-[15px] leading-5 font-medium text-m-fg">{t("modeCapitaineries")}</h2>
          {!pendingEmpty && !failedEmpty && (
            <span
              className="ml-auto shrink-0 text-right text-[12px] leading-4 text-m-fg3 m-num"
              data-testid="capitaineries-count"
            >
              {features.length} {t("capitaineriesCount")}
            </span>
          )}
        </div>
        <div className="relative mb-3">
          <Search
            size={14}
            strokeWidth={1.75}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-m-fg3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            data-testid="capitaineries-search-input"
            type="text"
            name="capitaineries-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("capitaineriesSearch")}
            aria-label={t("capitaineriesSearch")}
            className="m-field !pl-8"
          />
        </div>
        <Legend
          t={t}
          className="m-details mt-3 text-[12px] leading-4"
          testId="capitaineries-legend"
        >
          <div className="m-details-body mt-1.5 space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0 opacity-70"
                style={{ background: COLOR }}
              />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendCapitainerie")}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: COLOR }} />
              <span className="text-[12px] leading-4 text-m-fg2">
                {t("legendCapitainerieContact")}
              </span>
              <span className="ml-auto shrink-0 text-right text-m-fg3 m-num">{withContact}</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full shrink-0 opacity-50"
                style={{ background: COLOR }}
              />
              <span className="text-[12px] leading-4 text-m-fg2">
                {t("capitainerieConfidenceLevel")} / {t("capitainerieEmail")} /{" "}
                {t("capitainerieOpeningHours")}
              </span>
              <span className="ml-auto shrink-0 text-right text-m-fg3 m-num">{withV3}</span>
            </div>
          </div>
        </Legend>
      </div>

      <div
        className="flex-1 min-h-0 overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]"
        data-testid="capitaineries-list"
      >
        {failedEmpty && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid="capitaineries-error"
            role="alert"
          >
            <p>{t("capitaineriesError")}</p>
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
        {features.length === 0 && !failedEmpty && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid={loading ? "capitaineries-loading" : "capitaineries-empty"}
            role={loading ? "status" : undefined}
          >
            <Radio
              size={24}
              strokeWidth={1.75}
              className="mx-auto mb-3 text-m-fg4"
              aria-hidden="true"
            />
            {t(loading ? "capitaineriesLoading" : "capitaineriesEmpty")}
          </div>
        )}
        {truncated && (
          <p
            className="px-4 py-2 text-[12px] leading-4 text-m-fg3 m-num"
            data-testid="capitaineries-list-truncated"
          >
            {t("marinasListTruncated")
              .replace("{shown}", String(LIST_CAP))
              .replace("{total}", String(filtered.length))}
          </p>
        )}
        {visible.map((f) => {
          const p = f.properties || {};
          const [lon, lat] = f.geometry?.coordinates || [0, 0];
          const phone = officePhone(p);
          const vhf = officeVhf(p);
          const hasV3 =
            p.email ||
            p.opening_hours ||
            p.has_clearance_desk != null ||
            p.confidence_level ||
            p.official_evidence;
          const locality = getLocality(p);
          const coords = `${Number(lat).toFixed(3)}, ${Number(lon).toFixed(3)}`;
          const subtitle =
            phone || vhf
              ? [phone, vhf ? `VHF ${vhf}` : null].filter(Boolean).join(" · ")
              : locality || coords;
          return (
            <button
              key={p.id || p.osm_id || p.shom_id || p.noaa_id}
              type="button"
              data-testid={`capitainerie-row-${p.id || p.osm_id || coords.replace(/[,.]/g, "-")}`}
              onClick={() => onFlyTo && onFlyTo(p.id, lat, lon)}
              className="w-full text-left px-4 py-2.5 border-b border-m-line-soft hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-m-accent"
              title={t("capitaineriesFlyTo")}
            >
              <div className="flex items-start gap-2">
                <MapPin size={13} className="text-m-fg3 mt-0.5 shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] leading-[18px] font-medium text-m-fg truncate">
                    {p.name || t("capitaineriesUnnamed")}
                  </div>
                  <div className="text-[12px] leading-4 text-m-fg3 m-num mt-0.5 truncate">
                    {subtitle}
                  </div>
                  {hasV3 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] leading-4 text-m-fg3">
                      {p.email && (
                        <span className="flex items-center gap-1" title={t("capitainerieEmail")}>
                          <Mail size={10} className="shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[140px]">{p.email}</span>
                        </span>
                      )}
                      {p.opening_hours && (
                        <span
                          className="flex items-center gap-1"
                          title={t("capitainerieOpeningHours")}
                        >
                          <Clock size={10} className="shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[140px]">{p.opening_hours}</span>
                        </span>
                      )}
                      {p.has_clearance_desk != null && (
                        <span
                          className="flex items-center gap-1"
                          title={t("capitainerieHasClearanceDesk")}
                        >
                          <ShieldCheck size={10} className="shrink-0" aria-hidden="true" />
                          <span>{p.has_clearance_desk ? t("yes") : t("no")}</span>
                        </span>
                      )}
                      {p.confidence_level && (
                        <span
                          className="flex items-center gap-1"
                          title={t("capitainerieConfidenceLevel")}
                        >
                          <span className="px-1.5 py-0.5 text-[10px] font-mono bg-m-line-strong rounded">
                            {p.confidence_level}
                          </span>
                        </span>
                      )}
                      {p.official_evidence && (
                        <span
                          className="flex items-center gap-1"
                          title={t("capitainerieOfficialEvidence")}
                        >
                          <ExternalLink size={10} className="shrink-0" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="text-[12px] leading-4 text-m-fg3">
                      {formatCapitainerieSource(p.source, t)}
                    </span>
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
