import { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { ProjectDetails } from "./CertifiedFields";
import { publishedText } from "./certifiedFieldsShared";
import { organizationKey } from "../lib/organizationKey";
import { sourceErrorText } from "../lib/sourceErrorText";

/** Rows rendered at first, and added by each "Show 100 more". */
export const PROJECTS_PAGE = 100;

// Per-project donate buttons were removed; membership happens via the HelloAsso
// CTA in the header (Berry-Mappemonde association).
export default function ProjectList({
  t,
  lang = "en",
  projects,
  funderFilter,
  searchQuery,
  categoryFilter,
  onFlyTo,
  state = { status: "ready" },
  onRetry,
}) {
  const q = (searchQuery || "").toLowerCase();
  const wantedFunder = organizationKey(funderFilter);
  const features = (projects.features || []).filter(
    (f) =>
      (funderFilter === "All" ||
        (wantedFunder !== "" &&
          organizationKey(publishedText(f.properties, "funder", lang)) === wantedFunder)) &&
      (categoryFilter === "All" || f.properties.category_group === categoryFilter) &&
      (!q ||
        `${f.properties.title} ${f.properties.description} ${publishedText(f.properties, "funder", lang) || ""} ${f.properties.location || ""}`
          .toLowerCase()
          .includes(q)),
  );
  // How many rows to render. A new filter, search or dataset starts again at one page.
  const filterKey = `${funderFilter}\u0000${categoryFilter}\u0000${q}`;
  const [shown, setShown] = useState({ filterKey, projects, n: PROJECTS_PAGE });
  const limit =
    shown.filterKey === filterKey && shown.projects === projects ? shown.n : PROJECTS_PAGE;
  const remaining = features.length - limit;
  const fmtN = (n) => (typeof t.num === "function" ? t.num(n) : String(n));
  // After "Show more", keyboard focus moves to the first added row (the button
  // may have just disappeared, which would drop focus to the page).
  const listRef = useRef(null);
  const focusRow = useRef(null);
  useEffect(() => {
    if (focusRow.current == null) return;
    const rows = listRef.current?.querySelectorAll("[data-project-row]");
    rows?.[focusRow.current]?.focus();
    focusRow.current = null;
  }, [limit]);

  return (
    <section className="py-3" data-testid="project-list" aria-busy={state.status === "loading"}>
      <p className="flex items-baseline justify-between gap-3 px-4 mb-2 text-[12px] leading-4 font-medium text-m-fg2">
        {t("projectList")} <span className="text-m-fg3 m-num text-right">{features.length}</span>
      </p>
      {state.status === "loading" && features.length === 0 && (
        <div className="px-4 py-3" role="status" data-testid="projects-loading">
          <p className="flex items-center gap-2 text-[13px] leading-[18px] text-m-fg2">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            {t("projectsLoading")}
          </p>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              aria-hidden="true"
              className="mt-3 h-9 rounded-md bg-m-raised animate-pulse"
            />
          ))}
        </div>
      )}
      {state.status === "error" && (
        <div className="px-4 py-3" role="alert" data-testid="projects-error">
          <p className="text-[13px] leading-[18px] text-m-fg">
            {t("projectsError")} {sourceErrorText(state.error, lang)}
          </p>
          <button
            type="button"
            className="m-btn m-btn-secondary mt-2 h-auto min-h-11 px-4 text-m-fg hover:bg-m-selected hover:text-m-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-m-accent"
            onClick={onRetry}
            data-testid="projects-retry"
          >
            {t("retry")}
          </button>
        </div>
      )}
      {state.status === "ready" && features.length === 0 && (
        <p className="px-4 py-3 text-[13px] leading-[18px] text-m-fg3" data-testid="projects-empty">
          {t("noProjects")}
        </p>
      )}
      {remaining > 0 && (
        <p
          role="status"
          className="px-4 py-2 text-[12px] leading-4 text-m-fg3 m-num"
          data-testid="projects-list-truncated"
        >
          {t("marinasListTruncated")
            .replace("{shown}", fmtN(limit))
            .replace("{total}", fmtN(features.length))}
        </p>
      )}
      <div ref={listRef} className="divide-y divide-m-line-soft">
        {features.slice(0, limit).map((f) => (
          // Row button and external link are siblings (no interactive nesting);
          // same layout as before: title, funder, link icon at the end of line 2.
          // Keyboard order: row, then link.
          <div
            key={f.properties.id}
            className="hover:bg-m-raised"
            data-testid={`project-row-${f.properties.id}`}
          >
            <div className="relative">
              <button
                type="button"
                data-testid={`project-item-${f.properties.id}`}
                data-project-row
                onClick={() => {
                  const [lon, lat] = f.geometry?.coordinates || [];
                  if (onFlyTo && lat != null && lon != null) onFlyTo(f.properties.id, lat, lon);
                }}
                className="w-full text-left pl-4 pr-10 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-m-accent"
              >
                <p className="text-[13px] leading-[18px] font-medium text-m-fg break-words">
                  {f.properties.title}
                </p>
                <span className="block mt-1 text-[12px] leading-4 text-m-fg3 truncate">
                  {publishedText(f.properties, "funder", lang)}
                </span>
              </button>
              {f.properties.url ? (
                <a
                  href={f.properties.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${f.properties.title}: ${t("projectOpenPage")}`}
                  title={t("projectOpenPage")}
                  className="absolute right-4 bottom-[11px] shrink-0 text-m-fg3 hover:text-m-fg rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
                >
                  <ExternalLink size={14} strokeWidth={1.75} />
                </a>
              ) : null}
            </div>
            <ProjectDetails properties={f.properties} lang={lang} />
          </div>
        ))}
      </div>
      {remaining > 0 && (
        <div className="px-4 py-3">
          <button
            type="button"
            className="m-btn m-btn-secondary w-full"
            onClick={() => {
              focusRow.current = limit;
              setShown({ filterKey, projects, n: limit + PROJECTS_PAGE });
            }}
            data-testid="projects-show-more"
          >
            {t("projectsShowMore").replace("{n}", fmtN(Math.min(PROJECTS_PAGE, remaining)))}
          </button>
        </div>
      )}
    </section>
  );
}
