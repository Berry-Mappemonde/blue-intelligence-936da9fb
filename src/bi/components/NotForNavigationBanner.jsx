import { AlertTriangle } from "lucide-react";
import { navigationText } from "../i18n/landfall/navigation";

/**
 * The only "not for navigation" banner.
 * English and French copy come from src/bi/i18n/landfall/navigation.js.
 * The primary test id is ops-not-for-navigation. Pass testId when a science
 * panel must keep its historical id. Captain and expedition views use the
 * primary id; retired view ids are listed in RETIRED_NAV_BANNER_TEST_IDS.
 */
export const NAV_BANNER_TEST_ID = "ops-not-for-navigation";

export const RETIRED_NAV_BANNER_TEST_IDS = [
  "captain-not-for-nav",
  "ops-nav-banner",
  "not-for-navigation-captain",
  "not-for-navigation-expedition",
  "ops-nav-banner-captain",
  "ops-nav-banner-expedition",
];

export default function NotForNavigationBanner({
  lang,
  testId = NAV_BANNER_TEST_ID,
  detail = null,
  emphasis = false,
}) {
  const text = navigationText(lang).notForNavigation;
  if (detail) {
    return (
      <div
        role="note"
        data-testid={testId}
        className="flex items-start gap-2 rounded-md border border-amberx/40 bg-amberx/10 px-3 py-2 text-xs text-amberx"
      >
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-medium">{text}</p>
          <p className="text-m-fg2 mt-1">{detail}</p>
        </div>
      </div>
    );
  }
  const className = emphasis
    ? "text-xs font-medium border border-amberx/40 bg-amberx/10 text-amberx rounded px-3 py-2"
    : "text-xs font-medium text-amberx";
  return (
    <p role="note" data-testid={testId} className={className}>
      {text}
    </p>
  );
}
