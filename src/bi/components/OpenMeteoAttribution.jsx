import { OPEN_METEO_URL, openMeteoAttributionCopy } from "../i18n/landfall/open-meteo";

/** Visible Open-Meteo credit. The link text is the required CC BY 4.0 phrase. */
export function OpenMeteoAttribution({ lang = "en", testId = "open-meteo-attribution" }) {
  const copy = openMeteoAttributionCopy(lang);
  return (
    <p className="text-[11px] text-m-fg3" data-testid={testId}>
      <a className="underline" href={OPEN_METEO_URL} target="_blank" rel="noreferrer">
        {copy.attribution}
      </a>
      {" · "}
      {copy.licence}
    </p>
  );
}
