import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteMenu } from "@/components/SiteMenu";
import MapLayersSidebar from "./MapLayersSidebar";
import { useEffect } from "react";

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
}) {
  // Close on Escape and return focus to the Map layers button (a11y)
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") {
        onClose?.();
        // Return focus to the Map layers toggle button
        const trigger = document.getElementById("bi-map-layers-toggle");
        trigger?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <aside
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
        />
      </div>
      <footer className="mt-auto shrink-0 border-t border-white/10 px-3 pb-2 pt-2">
        <SiteMenu lang={lang} placement="footer" compact />
      </footer>
    </aside>
  );
}
