import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import JourneyRelevanceBadge from "./components/JourneyRelevanceBadge";

/**
 * Accessible accordion section with lazy mount: children render only after first open.
 * Optional source/freshness badge (bilingual).
 * Optional journey relevance badge (rankingEntry).
 */
export default function AccordionSection({
  id,
  title,
  hint,
  lang = "en",
  defaultOpen = false,
  sourceBadge,
  methodAnchor,
  freshnessBadge,
  testId,
  children,
  rankingEntry,
}) {
  const autoId = useId();
  const panelId = id ?? autoId;
  const [open, setOpen] = useState(defaultOpen);
  const [mounted, setMounted] = useState(defaultOpen);

  function toggle() {
    setOpen((prev) => {
      const next = !prev;
      if (next) setMounted(true);
      return next;
    });
  }

  const badge =
    sourceBadge ||
    (freshnessBadge
      ? lang === "fr"
        ? `Fraîcheur : ${freshnessBadge}`
        : `Freshness: ${freshnessBadge}`
      : null);

  return (
    <section
      className="border border-m-line rounded-md overflow-hidden bg-m-shell/40"
      data-testid={testId}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start">
        <h3 className="m-0 min-w-0">
          <button
            type="button"
            className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-m-fg hover:bg-m-raised/60 min-h-11"
            id={panelId}
            aria-expanded={open}
            aria-controls={`${panelId}-panel`}
            onClick={toggle}
            title={hint || undefined}
          >
            <ChevronDown
              className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
            <span className="flex-1 min-w-0 truncate">{title}</span>
            {badge && (
              <span className="text-[10px] font-normal text-m-fg2 truncate max-w-[45%]">
                {badge}
              </span>
            )}
          </button>
        </h3>
        {rankingEntry && <JourneyRelevanceBadge entry={rankingEntry} lang={lang} inAccordion />}
      </div>
      <div
        id={`${panelId}-panel`}
        role="region"
        aria-labelledby={panelId}
        hidden={!open}
        className={open ? "px-3 pb-3 pt-0 border-t border-m-line-soft" : "hidden"}
      >
        {methodAnchor && (
          <a
            href={`/methods#${methodAnchor}`}
            className="inline-block py-2 text-xs text-m-accent-fg hover:underline"
          >
            {lang === "fr" ? "Méthodes" : "Methods"} ·{" "}
            {methodAnchor === "tsunami" ? "Tsunami" : methodAnchor.toUpperCase()}
          </a>
        )}
        {mounted ? children : null}
      </div>
    </section>
  );
}
