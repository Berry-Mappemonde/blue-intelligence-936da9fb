import { useState } from "react";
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

const TIER_LABELS_EN = {
  primary: "Primary",
  contextual: "Contextual",
  out_of_domain: "Out of coverage",
};

const TIER_LABELS_FR = {
  primary: "Prioritaire",
  contextual: "Contextuel",
  out_of_domain: "Hors couverture",
};

/**
 * JourneyRelevanceBadge — shown next to a module or source in the place card.
 * Displays the tier (Primary/Contextual/Out of coverage) and reveals
 * the exact reason bullets from journeyRelevance.ts on click/focus.
 */
export default function JourneyRelevanceBadge({ entry, lang, tierLabel }) {
  const copy = journeyRelevanceCopy(lang);
  const [expanded, setExpanded] = useState(false);
  const Icon = TIER_ICONS[entry.tier] ?? Circle;
  const tierLabelText = lang === "fr" ? TIER_LABELS_FR[entry.tier] : TIER_LABELS_EN[entry.tier];

  return (
    <span
      className="inline-flex items-center gap-1.5"
      data-testid={`journey-relevance-badge-${entry.id}`}
    >
      <button
        type="button"
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] leading-4 font-medium border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent ${TIER_BG[entry.tier]} ${TIER_COLORS[entry.tier]}`}
        onClick={() => setExpanded(!expanded)}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            setExpanded(!expanded);
          }
        }}
        aria-expanded={expanded}
        aria-controls={`journey-relevance-reasons-${entry.id}`}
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
        <div
          id={`journey-relevance-reasons-${entry.id}`}
          className="absolute z-10 mt-1.5 min-w-[280px] max-w-[360px] rounded-md border border-m-line bg-m-shell p-2.5 text-[11px] leading-4 text-m-fg shadow-lg font-ui"
          role="tooltip"
          data-testid={`journey-badge-reasons-${entry.id}`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <p className="font-medium">{lang === "fr" ? entry.labelFr : entry.labelEn}</p>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded border ${TIER_BG[entry.tier]} ${TIER_COLORS[entry.tier]}`}
            >
              {tierLabelText}
            </span>
          </div>
          <p className="text-m-fg2 mb-1.5">{entry.score}/100</p>
          <div className="space-y-1 border-t border-m-line pt-1.5">
            {entry.reasons[lang].map((reason, i) => (
              <p key={`${entry.id}-${i}`} className="flex items-start gap-1.5">
                <ChevronDown className="size-3 shrink-0 mt-0.5 text-m-fg3" aria-hidden="true" />
                <span>{reason}</span>
              </p>
            ))}
          </div>
          <p className="text-m-fg3 italic text-[10px] mt-2 pt-1.5 border-t border-m-line">
            {copy.badge.noLlm}
          </p>
        </div>
      )}
    </span>
  );
}
