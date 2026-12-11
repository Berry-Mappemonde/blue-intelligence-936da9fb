import { useId, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Circle,
  BadgeCheck,
  MinusCircle,
  AlertTriangle,
} from "lucide-react";
import { journeyRelevanceCopy } from "../i18n/ops/journey-relevance";

const TIER_ICONS = {
  primary: BadgeCheck,
  contextual: MinusCircle,
  out_of_domain: AlertTriangle,
};

const TIER_COLORS = {
  primary: "text-emerald-400",
  contextual: "text-amber-400",
  out_of_domain: "text-m-fg3",
};

const TIER_BG = {
  primary: "bg-emerald-400/10 border-emerald-400/30",
  contextual: "bg-amber-400/10 border-amber-400/30",
  out_of_domain: "bg-m-raised border-m-line",
};

/**
 * JourneyRelevanceBadge — shown next to a module or source in the place card.
 * Displays the tier (Primary/Contextual/Out of coverage) and reveals
 * the exact reason bullets from journeyRelevance.ts on click/focus.
 */
export default function JourneyRelevanceBadge({ entry, lang, tierLabel, inAccordion = false }) {
  const copy = journeyRelevanceCopy(lang);
  const [expanded, setExpanded] = useState(false);
  const reasonsId = useId();
  const Icon = TIER_ICONS[entry.tier] ?? Circle;
  const tierLabelText = copy.badge[entry.tier === "out_of_domain" ? "outOfCoverage" : entry.tier];

  return (
    <span
      className={inAccordion ? "contents" : "relative inline-flex shrink-0 items-center"}
      data-testid={`journey-relevance-badge-${entry.id}`}
    >
      <button
        type="button"
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] leading-4 font-medium border transition-colors ${inAccordion ? "my-2.5 mr-2" : ""} focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${TIER_BG[entry.tier]} ${TIER_COLORS[entry.tier]}`}
        onClick={() => setExpanded((open) => !open)}
        aria-expanded={expanded}
        aria-controls={reasonsId}
        data-testid={`journey-badge-trigger-${entry.id}`}
      >
        <Icon className="size-3" aria-hidden="true" />
        {tierLabel ?? tierLabelText}
        <ChevronRight
          className={`size-3 transition-transform ${expanded ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <span
          id={reasonsId}
          className={`block rounded-md border border-m-line bg-m-shell p-2.5 text-[11px] leading-4 text-m-fg font-ui ${inAccordion ? "col-span-2 mx-2 mb-2" : "absolute left-0 top-full z-10 mt-1.5 w-52 shadow-lg"}`}
          data-testid={`journey-badge-reasons-${entry.id}`}
        >
          <span className="flex items-center justify-between gap-2 mb-1.5">
            <span className="font-medium">{lang === "fr" ? entry.labelFr : entry.labelEn}</span>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded border ${TIER_BG[entry.tier]} ${TIER_COLORS[entry.tier]}`}
            >
              {tierLabelText}
            </span>
          </span>
          <span className="block text-m-fg2 mb-1.5">{entry.score}/100</span>
          <span className="block space-y-1 border-t border-m-line pt-1.5">
            {entry.reasons[lang === "fr" ? "fr" : "en"].map((reason, i) => (
              <span key={`${entry.id}-${i}`} className="flex items-start gap-1.5">
                <ChevronDown className="size-3 shrink-0 mt-0.5 text-m-fg3" aria-hidden="true" />
                <span>{reason}</span>
              </span>
            ))}
          </span>
          <span className="block text-m-fg3 italic text-[10px] mt-2 pt-1.5 border-t border-m-line">
            {copy.badge.noLlm}
          </span>
        </span>
      )}
    </span>
  );
}
