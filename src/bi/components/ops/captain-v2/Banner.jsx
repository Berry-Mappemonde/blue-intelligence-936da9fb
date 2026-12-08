import { captainCopy } from "../../../i18n/ops/captain-v2";
import NotForNavigationBanner from "../../NotForNavigationBanner";

export function NotForNavigation({ lang }) {
  const copy = captainCopy(lang);
  return (
    <div className="space-y-1">
      <NotForNavigationBanner lang={lang} testId="not-for-navigation" />
      <p data-testid="demo-vessel-label" className="text-xs text-m-fg2">
        {copy.demoUserInput}
      </p>
    </div>
  );
}
