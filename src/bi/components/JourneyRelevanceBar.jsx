import { useState } from "react";
import { ChevronDown, ChevronUp, Brain } from "lucide-react";
import { journeyRelevanceCopy } from "../i18n/ops/journey-relevance";

export default function JourneyRelevanceBar({ ranking, mode, lang, onModeChange }) {
  const copy = journeyRelevanceCopy(lang);
  const [expanded, setExpanded] = useState(false);

  const { contextMeta, modules, sources } = ranking;
  const primarySources = sources.filter((s) => s.tier === "primary").length;
  const contextualSources = sources.filter((s) => s.tier === "contextual").length;
  const outOfCoverageSources = sources.filter((s) => s.tier === "out_of_domain").length;
  const primaryModules = modules.filter((m) => m.tier === "primary").length;
  const contextualModules = modules.filter((m) => m.tier === "contextual").length;
  const outOfCoverageModules = modules.filter((m) => m.tier === "out_of_domain").length;

  const totalPrimary = primarySources + primaryModules;
  const totalContextual = contextualSources + contextualModules;
  const totalOutOfCoverage = outOfCoverageSources + outOfCoverageModules;

  const regimeLabel = copy.regimeLabels[contextMeta.regime];
  const opsViewLabel = copy.opsViewLabels[contextMeta.opsView];

  const summaryParts = [];
  if (totalPrimary > 0)
    summaryParts.push(copy.bar.summaryPrimary.replace("{n}", String(totalPrimary)));
  if (totalContextual > 0)
    summaryParts.push(copy.bar.summaryContextual.replace("{n}", String(totalContextual)));
  if (totalOutOfCoverage > 0)
    summaryParts.push(copy.bar.summaryOutOfCoverage.replace("{n}", String(totalOutOfCoverage)));
  const summary = summaryParts.length > 0 ? summaryParts.join(" · ") : copy.bar.noSources;

  return (
    <div
      className="bi-journey-relevance-bar rounded-md border border-m-line bg-m-raised/30 p-3 space-y-2 font-ui"
      data-testid="journey-relevance-bar"
      role="region"
      aria-label={copy.bar.detectedContext}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Brain className="size-4 text-m-accent-fg shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-m-fg3 truncate">{copy.bar.detectedContext}</p>
            <p className="text-[11px] leading-4 text-m-fg2 truncate">
              <span className="font-medium">{copy.bar.regime}:</span> {regimeLabel} ·{" "}
              <span className="font-medium">{copy.bar.activeLens}:</span> {opsViewLabel}
              {contextMeta.nearestStop && (
                <>
                  {" · "}
                  <span className="font-medium">{copy.bar.nearestStop}:</span>{" "}
                  {contextMeta.nearestStop.name}
                </>
              )}
              {contextMeta.vesselDraftM && contextMeta.vesselDraftM >= 1.8 && (
                <>
                  {" · "}
                  <span className="font-medium">{copy.badge.draftBonus}:</span>{" "}
                  {contextMeta.vesselDraftM.toFixed(1)} m
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={`bi-chip h-7 px-2 text-xs leading-7 border border-m-line rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${mode === "smart" ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:text-m-fg hover:bg-m-raised"}`}
            onClick={() => onModeChange("smart")}
            aria-pressed={mode === "smart"}
            data-testid="journey-mode-smart"
          >
            {copy.bar.smartAtlas}
          </button>
          <button
            type="button"
            className={`bi-chip h-7 px-2 text-xs leading-7 border border-m-line rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${mode === "all" ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:text-m-fg hover:bg-m-raised"}`}
            onClick={() => onModeChange("all")}
            aria-pressed={mode === "all"}
            data-testid="journey-mode-all"
          >
            {copy.bar.allSources}
          </button>
          <button
            type="button"
            className="nav-icon-btn shrink-0 text-m-fg2 hover:text-m-fg"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-label={copy.badge.reasons}
            aria-controls="journey-relevance-details"
            data-testid="journey-relevance-toggle"
          >
            {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        </div>
      </div>

      <p className="text-[11px] leading-4 text-m-fg2" data-testid="journey-relevance-summary">
        {summary}
      </p>

      <details
        id="journey-relevance-details"
        className="mt-2"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-xs text-m-fg3 select-none">
          {copy.badge.reasons} ({totalPrimary + totalContextual + totalOutOfCoverage})
        </summary>
        <div className="mt-2 space-y-2 text-[11px] leading-4">
          {totalPrimary > 0 && (
            <div className="space-y-1 border-l-2 border-m-accent-fg pl-2">
              <p className="font-medium text-m-accent-fg">
                {copy.badge.primary} ({totalPrimary})
              </p>
              {[
                ...modules.filter((m) => m.tier === "primary"),
                ...sources.filter((s) => s.tier === "primary"),
              ]
                .slice(0, 8)
                .map((entry) => (
                  <p key={entry.id} className="text-m-fg2">
                    {lang === "fr" ? entry.labelFr : entry.labelEn} — {entry.score}
                  </p>
                ))}
              {totalPrimary > 8 && (
                <p className="text-m-fg3">
                  {copy.bar.more.replace("{n}", String(totalPrimary - 8))}
                </p>
              )}
            </div>
          )}
          {totalContextual > 0 && (
            <div className="space-y-1 border-l-2 border-amberx pl-2">
              <p className="font-medium text-amberx">
                {copy.badge.contextual} ({totalContextual})
              </p>
              {[
                ...modules.filter((m) => m.tier === "contextual"),
                ...sources.filter((s) => s.tier === "contextual"),
              ]
                .slice(0, 8)
                .map((entry) => (
                  <p key={entry.id} className="text-m-fg2">
                    {lang === "fr" ? entry.labelFr : entry.labelEn} — {entry.score}
                  </p>
                ))}
              {totalContextual > 8 && (
                <p className="text-m-fg3">
                  {copy.bar.more.replace("{n}", String(totalContextual - 8))}
                </p>
              )}
            </div>
          )}
          {totalOutOfCoverage > 0 && (
            <div className="space-y-1 border-l-2 border-m-fg3 pl-2">
              <p className="font-medium text-m-fg3">
                {copy.badge.outOfCoverage} ({totalOutOfCoverage})
              </p>
              {[
                ...modules.filter((m) => m.tier === "out_of_domain"),
                ...sources.filter((s) => s.tier === "out_of_domain"),
              ]
                .slice(0, 8)
                .map((entry) => (
                  <p key={entry.id} className="text-m-fg3">
                    {lang === "fr" ? entry.labelFr : entry.labelEn}
                  </p>
                ))}
              {totalOutOfCoverage > 8 && (
                <p className="text-m-fg3">
                  {copy.bar.more.replace("{n}", String(totalOutOfCoverage - 8))}
                </p>
              )}
            </div>
          )}
          <p className="text-m-fg3 italic pt-1 border-t border-m-line">{copy.badge.noLlm}</p>
        </div>
      </details>
    </div>
  );
}
