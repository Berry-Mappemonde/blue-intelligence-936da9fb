import { DEMO_VESSEL_LABEL, LEOPARD_46_DEMO_PRESET } from "@/lib/demo-vessel";
import { captainCopy } from "../../../i18n/ops/captain-v2";
import NotForNavigationBanner from "../../NotForNavigationBanner";

export function NotForNavigation({ lang }) {
  const copy = captainCopy(lang);
  const shared = lang === "fr" ? DEMO_VESSEL_LABEL.fr : DEMO_VESSEL_LABEL.en;
  return (
    <div className="space-y-1">
      <NotForNavigationBanner lang={lang} testId="not-for-navigation" />
      <p data-testid="demo-vessel-label" className="text-xs text-m-fg2">{copy.demoUserInput} — {LEOPARD_46_DEMO_PRESET.vesselName}. {shared}</p>
    </div>
  );
}
