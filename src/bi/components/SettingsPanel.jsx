import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import MapLayersSidebar from "./MapLayersSidebar";

// Settings are local map controls only. Imported research/admin actions and
// full-collection exports are unavailable in the read-only public app.
export default function SettingsPanel({
  t, onClose, overlayOn, onToggleOverlay, scienceWms, onToggleWms,
  safetyM, onSafetyM, noaaAidsOn, onToggleNoaaAids, showNoaa = false, tsunamiOn = false, onToggleTsunami,
}) {
  return (
    <aside className="w-[320px] max-w-full shrink-0 border-l border-line bg-surface overflow-y-auto" data-testid="settings-panel">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center px-4 py-3 border-b border-line sticky top-0 bg-surface z-10">
        <h3 className="font-heading font-bold text-sm text-accent">{t("settings")}</h3>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11" data-testid="settings-close-btn" aria-label={t("close")} onClick={onClose}><X size={16} aria-hidden="true" /></Button>
      </div>
      <div className="p-4">
        <MapLayersSidebar t={t} overlayOn={overlayOn} onToggleOverlay={onToggleOverlay}
          scienceWms={scienceWms} onToggleWms={onToggleWms} safetyM={safetyM} onSafetyM={onSafetyM}
          noaaAidsOn={noaaAidsOn} onToggleNoaaAids={onToggleNoaaAids} showNoaa={showNoaa}
          tsunamiOn={tsunamiOn} onToggleTsunami={onToggleTsunami} />
      </div>
    </aside>
  );
}
