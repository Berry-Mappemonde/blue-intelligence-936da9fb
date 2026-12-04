import { expeditionCopy } from "../../i18n/ops/expedition";

export default function NavigationBanner({ lang }) {
  const copy = expeditionCopy(lang);
  return <p className="text-xs border border-amberx/40 bg-amberx/10 text-amberx rounded px-3 py-2" data-testid="ops-nav-banner" role="note">{copy.notForNavigation}</p>;
}
