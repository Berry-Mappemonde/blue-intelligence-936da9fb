import { navigationText } from "../i18n/landfall/navigation";

export default function NotForNavigationBanner({ lang }) {
  const text = navigationText(lang).notForNavigation;
  return (
    <p role="note" data-testid="ops-not-for-navigation" className="text-xs font-medium text-amberx">
      {text}
    </p>
  );
}
