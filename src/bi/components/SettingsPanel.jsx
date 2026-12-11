import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteMenu } from "@/components/SiteMenu";
import MapLayersSidebar from "./MapLayersSidebar";
import { useEffect, useRef } from "react";
import { isEscapeKey } from "../lib/a11y";

const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "color",
  "file",
  "image",
]);

/** A field where Escape belongs to the visitor's typing, not to the panel. */
function isTypingTarget(el) {
  if (el.isContentEditable || el.closest('[contenteditable=""], [contenteditable="true"]'))
    return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT")
    return !TEXT_INPUT_TYPES.has((el.getAttribute("type") || "text").toLowerCase());
  return false;
}

// Settings are local map controls only. Imported research/admin actions and
// full-collection exports are unavailable in the read-only public app.
export default function SettingsPanel({
  t,
  lang,
  onClose,
  overlayOn,
  onToggleOverlay,
  scienceWms,
  onToggleWms,
  eoLayerIds,
  onToggleEoLayer,
  eoDateUtc,
  safetyM,
  onSafetyM,
  noaaAidsOn,
  onToggleNoaaAids,
  showNoaa = false,
  tsunamiOn = false,
  onToggleTsunami,
  overlayNotice = null,
  noaaEmpty = false,
  // Journey relevance context (optional)
  place = null,
  month = 6,
  opsView = "science",
  vesselDraftM,
  signalStates,
  routeGeoJson,
  nauticalAllowed,
}) {
  // Escape closes the panel; App's onClose returns focus to the Map layers button.
  // It leaves Escape alone while the visitor types in a field, or while a dialog,
  // menu or listbox outside the panel is open (that one closes first).
  const panelRef = useRef(null);
  useEffect(() => {
    function onKeyDown(event) {
      if (!isEscapeKey(event) || event.defaultPrevented) return;
      const panel = panelRef.current;
      const target = event.target instanceof Element ? event.target : null;
      if (target && isTypingTarget(target)) return;
      const doc = panel?.ownerDocument || document;
      const above = [...doc.querySelectorAll(OVERLAY_SELECTOR)].some((el) => !panel?.contains(el));
      if (above) return;
      onClose?.();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <aside
      ref={panelRef}
      id="bi-map-layers"
      aria-labelledby="bi-map-layers-title"
      data-testid="settings-panel"
      className="absolute inset-y-0 right-0 z-[1100] flex h-full w-[320px] max-w-full shrink-0 flex-col justify-between overflow-y-auto border-l border-m-line bg-m-shell xl:static"
    >
      <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-m-line bg-m-shell px-3 py-1">
        <h3 id="bi-map-layers-title" className="text-sm font-semibold text-m-fg">
          {t("mapLayersTitle")}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          data-testid="settings-close-btn"
          aria-label={t("close")}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </Button>
      </div>
      <div className="shrink-0 px-3 py-2">
        <MapLayersSidebar
          t={t}
          lang={lang}
          eoLayerIds={eoLayerIds}
          onToggleEoLayer={onToggleEoLayer}
          eoDateUtc={eoDateUtc}
          overlayOn={overlayOn}
          onToggleOverlay={onToggleOverlay}
          scienceWms={scienceWms}
          onToggleWms={onToggleWms}
          safetyM={safetyM}
          onSafetyM={onSafetyM}
          noaaAidsOn={noaaAidsOn}
          onToggleNoaaAids={onToggleNoaaAids}
          showNoaa={showNoaa}
          tsunamiOn={tsunamiOn}
          onToggleTsunami={onToggleTsunami}
          overlayNotice={overlayNotice}
          noaaEmpty={noaaEmpty}
          place={place}
          month={month}
          opsView={opsView}
          vesselDraftM={vesselDraftM}
          signalStates={signalStates}
          routeGeoJson={routeGeoJson}
          nauticalAllowed={nauticalAllowed}
        />
      </div>
      <footer className="mt-auto shrink-0 border-t border-white/10 px-3 pb-2 pt-2">
        <SiteMenu lang={lang} placement="footer" compact />
      </footer>
    </aside>
  );
}
