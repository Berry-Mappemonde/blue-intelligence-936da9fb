import { ExternalLink, Loader2 } from "lucide-react";
import { ProjectDetails } from "./CertifiedFields";
import { publishedText } from "./certifiedFieldsShared";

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
  const features = (projects.features || []).filter(
    (f) =>
      (funderFilter === "All" ||
        (publishedText(f.properties, "funder", lang) || "").includes(funderFilter)) &&
      (categoryFilter === "All" || f.properties.category_group === categoryFilter) &&
      (!q ||
        `${f.properties.title} ${f.properties.description} ${publishedText(f.properties, "funder", lang) || ""} ${f.properties.location || ""}`
          .toLowerCase()
          .includes(q)),
  );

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
            {t("projectsError")}{" "}
            <span className="text-m-fg2 m-num">({state.error || "UNKNOWN"})</span>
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
      <div className="divide-y divide-m-line-soft">
        {features.slice(0, 100).map((f) => (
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
    </section>
  );
}
