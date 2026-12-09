import Legend from "./Legend";
import { Anchor, ExternalLink, LoaderCircle, MapPin, Search } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { PlaceSnapshotNotice } from "./PlaceShell";
import { byNamedFirst } from "./marinasShared";
import { marinaSubsetLine } from "../i18n/marina-subset";
import { listCount } from "../lib/listCount";

const LIST_CAP = 250;
export default function MarinasPanel({
  t,
  lang = "en",
  marinas,
  liveMarinas,
  onFlyTo,
  onRefresh,
  showAnchorages,
  onToggleAnchorages,
  query = "",
  onQuery,
  isLoading = false,
  error = false,
}) {
  const features = useMemo(() => marinas?.features || [], [marinas]);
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
  const total = Math.max(features.length, marinas?.snapshot?.total ?? marinas?.total ?? 0);
  const fmtN = (n) => (typeof t.num === "function" ? t.num(n) : String(n));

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
          <label className="flex items-center gap-2 min-h-7 text-m-fg2">
            <input
              type="checkbox"
              checked={showAnchorages}
              onChange={(event) => onToggleAnchorages(event.target.checked)}
              className="accent-m-accent"
            />
            {lang === "fr" ? "Mouillages" : "Anchorages"}
          </label>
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
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: "#2dd4bf" }}
              />
              <span className="text-[12px] leading-4 text-m-fg2">{t("legendAnchorage")}</span>
            </div>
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
