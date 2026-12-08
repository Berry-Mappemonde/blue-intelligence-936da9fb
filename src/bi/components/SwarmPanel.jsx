import { ChevronRight, Flag, Search } from "lucide-react";
import ProjectList from "./ProjectList";
import Legend from "./Legend";
import OrganizationFilter from "./OrganizationFilter";

// Number of category groups served by /api/categories (fixed taxonomy).
const LEGEND_PLACEHOLDER_ROWS = 9;

/**
 * Projects-mode side strip — same structure as the other four modes:
 * header (icon + title + count) → search → filters → list → action.
 * The clickable legend doubles as the category filter (the redundant
 * dropdown was removed).
 */
export default function SwarmPanel({
  t,
  lang,
  projects,
  funders,
  funderFilter,
  setFunderFilter,
  searchQuery,
  setSearchQuery,
  categories,
  categoryFilter,
  setCategoryFilter,
  onReport,
  onFlyTo,
  projectsState = { status: "ready" },
  onRetryProjects,
  projectsRun = null,
}) {
  const displayed = (projects?.features || []).length;
  const total = Number(funders?.total) || 0;
  const legendCats = (categories || []).filter((c) => c.count > 0);

  return (
    <aside
      className="w-[360px] max-w-full shrink-0 flex flex-col border-r border-m-line bg-m-shell min-h-0 font-ui text-[13px] leading-[18px] text-m-fg"
      data-testid="swarm-panel"
    >
      <div className="flex-1 overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent] min-h-0">
        {/* Header + search */}
        <section
          className="px-4 pt-4 pb-3 border-b border-m-line"
          data-testid="projects-panel-header"
        >
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h2 className="text-[15px] leading-5 font-medium text-m-fg">{t("modeProjects")}</h2>
            <span
              className="shrink-0 text-right text-[12px] leading-4 text-m-fg3 m-num"
              data-testid="projects-count"
            >
              {projectsState.status === "ready" ? `${displayed} ${t("projects")}` : "—"}
            </span>
          </div>
          {projectsState.status === "ready" && projectsRun?.id && (
            <p
              className="-mt-2 mb-3 text-[12px] leading-4 text-m-fg2"
              data-testid="projects-dataset-note"
            >
              {t("projectsDatasetRun")
                .replace("{run}", projectsRun.label || projectsRun.id)
                .replace("{shown}", String(displayed))
                .replace("{total}", String(total))}
            </p>
          )}
          <div className="relative">
            <Search
              size={14}
              strokeWidth={1.75}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-m-fg3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              data-testid="project-search-input"
              type="text"
              name="project-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="m-field !pl-8"
            />
          </div>
        </section>

        {/* Filter by organisation */}
        <OrganizationFilter
          t={t}
          lang={lang}
          funders={funders}
          value={funderFilter}
          onChange={setFunderFilter}
        />

        {/* Clickable legend = category filter */}
        <Legend
          t={t}
          className="px-4 py-3 border-b border-m-line text-[12px] leading-4"
          testId="map-legend"
        >
          <div className="m-details-body mt-1.5 grid grid-cols-1 gap-0.5">
            {/* Perf 2026-10 (CLS): until /api/categories answers, reserve the
                legend's height (9 fixed category groups) so the project list
                below does not jump down when it arrives. */}
            {legendCats.length === 0 &&
              Array.from({ length: LEGEND_PLACEHOLDER_ROWS }, (_, i) => (
                <div
                  key={`ph-${i}`}
                  aria-hidden="true"
                  data-testid="legend-placeholder"
                  className="flex items-center gap-2 min-h-7 px-1.5 rounded-md"
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-m-raised" />
                  <span className="text-transparent select-none">&nbsp;</span>
                </div>
              ))}
            {legendCats.map((c) => (
              <button
                key={c.name}
                data-testid={`legend-item-${c.name}`}
                type="button"
                aria-pressed={categoryFilter === c.name}
                onClick={() => setCategoryFilter(categoryFilter === c.name ? "All" : c.name)}
                className={`flex items-center gap-2 min-h-7 px-1.5 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${categoryFilter === c.name ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:bg-m-raised"}`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: c.color }}
                  aria-hidden="true"
                />
                <span className="truncate">{t("cat_" + c.name)}</span>
                <span className="text-m-fg3 m-num text-right shrink-0 ml-auto">{c.count}</span>
              </button>
            ))}
          </div>
        </Legend>

        <ProjectList
          t={t}
          lang={lang}
          projects={projects}
          state={projectsState}
          onRetry={onRetryProjects}
          funderFilter={funderFilter}
          searchQuery={searchQuery}
          categoryFilter={categoryFilter}
          onFlyTo={onFlyTo}
        />
      </div>

      {/* Action de pied — signaler un projet manquant. Hidden unless a caller passes
          onReport. ReportModal's POST cannot succeed while the API client is
          read-only, so a report needs another channel (email, link) first. */}
      {onReport && (
        <div className="shrink-0 px-4 py-3 border-t border-m-line">
          <button
            type="button"
            data-testid="report-project-btn"
            onClick={onReport}
            className="m-btn m-btn-secondary w-full"
          >
            <Flag size={14} strokeWidth={1.75} aria-hidden="true" /> {t("reportBtn")}
          </button>
        </div>
      )}
    </aside>
  );
}
