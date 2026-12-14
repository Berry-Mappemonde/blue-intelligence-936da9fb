import { CloudRain, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WATER_LABELS, mapObservation, waterBbox } from "@/lib/usgs-water";
import { ERR, statusOf, useRelay } from "./seismicShared";

// Station 332 is the active FloodNet NYC sensor. Station 331 has been silent since June 2023.
const STATION = 332;
const S = {
  en: {
    loading: "Loading…",
    ok: "Available",
    "no-data": "No data",
    error: "Unavailable",
    stale: "Stale cached data",
    retry: "Retry",
    outside:
      "FloodNet coverage in this app is the New York community network. This place is outside that coverage.",
    depth: "FloodNet depth · sensor 44",
    tide: "USGS 62620 · NAVD88",
    unitNotStated: "unit not given by the source",
    noReading: "No value",
    unknown: "unknown",
    observed: "Observed",
    fetched: "Fetched",
    source: "Source",
    notLinked:
      "No tide-gauge link: this station’s metadata does not confirm “Tidal Data Source” for USGS 01376562.",
    notMember: "This station is not listed in FloodNet project 174.",
    lastMeasurement: (date) => `last measurement: ${date}`,
    recordNote: "No sensor timestamp was returned; this date is the station record update.",
    credit: "Credit: FloodNet / NYC community sensors, via FieldKit.",
    care: "Data sovereignty: these community observations remain under the authority of FloodNet and New York communities, following the CARE principles (Collective benefit, Authority to control, Responsibility, Ethics).",
    project: "FloodNet",
    usgsLoading: "Loading USGS series…",
    usgsEmpty: "No USGS 62620 observation was returned.",
  },
  fr: {
    loading: "Chargement…",
    ok: "Disponible",
    "no-data": "Aucune donnée",
    error: "Indisponible",
    stale: "Données en cache anciennes",
    retry: "Réessayer",
    outside:
      "La couverture FloodNet de cette application est le réseau communautaire de New York. Ce lieu est en dehors de cette couverture.",
    depth: "Profondeur FloodNet · capteur 44",
    tide: "USGS 62620 · NAVD88",
    unitNotStated: "unité non fournie par la source",
    noReading: "Aucune valeur",
    unknown: "inconnue",
    observed: "Observée",
    fetched: "Récupérée",
    source: "Source",
    notLinked:
      "Pas de lien au marégraphe : les métadonnées de la station ne confirment pas « Tidal Data Source » pour l’USGS 01376562.",
    notMember: "Cette station n’est pas dans le projet FloodNet 174.",
    lastMeasurement: (date) => `dernière mesure : ${date}`,
    recordNote:
      "FieldKit n’a pas renvoyé d’horodatage de capteur ; cette date est la mise à jour de la fiche station.",
    credit: "Crédit : FloodNet / capteurs communautaires de New York, via FieldKit.",
    care: "Souveraineté des données : ces observations communautaires restent sous l’autorité de FloodNet et des communautés de New York, selon les principes CARE (bénéfice collectif, autorité de contrôle, responsabilité, éthique).",
    project: "FloodNet",
    usgsLoading: "Chargement de la série USGS…",
    usgsEmpty: "Aucune observation USGS 62620 n’a été renvoyée.",
  },
};
const num = (lang, value) =>
  new Intl.NumberFormat(lang, { maximumSignificantDigits: 6 }).format(value);
const depthText = (depth, lang, s) =>
  depth?.value == null
    ? s.noReading
    : `${num(lang, depth.value)} · ${depth.unit ?? s.unitNotStated}`;
const tideText = (observation, lang, s) => {
  if (observation.value == null) return s.noReading;
  const shown = `${num(lang, observation.value)} ${observation.unit}`;
  return observation.unit === observation.rawUnit
    ? shown
    : `${shown} (${String(observation.rawValue)} ${observation.rawUnit})`;
};

export default function FloodNet({ place, preset, lang, title, inAccordion = false }) {
  const s = S[lang] ?? S.en;
  const covered =
    Number.isFinite(place?.lat) &&
    Number.isFinite(place?.lon) &&
    place.lat >= 40.47 &&
    place.lat <= 40.95 &&
    place.lon >= -74.28 &&
    place.lon <= -73.68;
  const field = useRelay(covered ? `/api/fieldkit?station=${STATION}` : null);
  const bridge =
    field.data?.bridge?.siteId === "USGS-01376562" &&
    Number.isFinite(field.data.lat) &&
    Number.isFinite(field.data.lon)
      ? field.data.bridge
      : null;
  const usgs = useRelay(
    bridge
      ? `/api/usgs-proxy?${new URLSearchParams({ collection: "latest-continuous", bbox: waterBbox(field.data.lat, field.data.lon).join(","), parameter_code: "62620", monitoring_location_id: bridge.siteId, limit: "100", pages: "1" })}`
      : null,
  );
  const status = covered ? statusOf(field, () => false) : "no-data";
  const d = field.data;
  const tides = (usgs.data?.features ?? [])
    .map((feature) => mapObservation(feature, usgs.data.fetchedAt ?? ""))
    .filter(
      (observation) =>
        observation && observation.parameter === "62620" && observation.siteId === "USGS-01376562",
    );
  return (
    <section
      className="py-4 space-y-2"
      data-testid="place-section-floods"
      data-state={status}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        {!inAccordion && (
          <h3 className="text-sm font-medium flex items-center gap-2 min-w-0">
            <CloudRain className="size-4 text-m-accent-fg shrink-0" />
            <span className="truncate">{title}</span>
          </h3>
        )}
        <span className="flex items-center gap-1 shrink-0">
          <span className={`text-xs ${status === "stale" ? "text-amberx" : "text-m-fg2"}`}>
            {s[status]}
          </span>
          {covered && (status === "error" || status === "stale") && (
            <Button
              variant="ghost"
              size="icon"
              onClick={field.retry}
              aria-label={`${s.retry} ${title}`}
              title={s.retry}
              className="text-m-fg"
            >
              <RefreshCw />
            </Button>
          )}
        </span>
      </div>
      {!covered && <p className="text-xs text-m-fg2">{s.outside}</p>}
      {field.error && (
        <p role="alert" className="text-xs text-m-danger-fg">
          {ERR[lang]?.[field.error] ?? ERR.en.UPSTREAM_OUTAGE}
        </p>
      )}
      {d && (
        <>
          <p className="text-xs text-m-fg break-words">
            {d.name}
            {d.neighborhood ? ` · ${d.neighborhood}` : ""}
            {d.borough ? `, ${d.borough}` : ""}
            <br />
            <span className="font-mono text-m-fg2">
              FieldKit {d.stationId} · {d.status || s.unknown}
            </span>
          </p>
          {(d.activity === "stale" || d.activity === "inactive") && (
            <p
              data-testid="floodnet-activity"
              data-activity={d.activity}
              className="text-xs text-amberx"
            >
              {s.lastMeasurement(d.lastMeasurementDate ?? s.unknown)}
            </p>
          )}
          {d.lastMeasurementKind === "record" && (
            <p className="text-[11px] text-m-fg3">{s.recordNote}</p>
          )}
          {d.projectMember === false && <p className="text-xs text-amberx">{s.notMember}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="flood-series">
            <div
              data-testid="floodnet-series"
              className="space-y-1 text-xs border border-m-line-soft p-2"
            >
              <h4 className="font-medium text-m-fg">{s.depth}</h4>
              <p className="font-mono text-m-fg" data-testid="floodnet-value">
                {depthText(d.depth, lang, s)}
              </p>
              <p className="text-m-fg2 break-words">
                {s.observed}: {d.depth?.observedAt ?? s.unknown}
              </p>
            </div>
            <div
              data-testid="usgs-series"
              className="space-y-1 text-xs border border-m-line-soft p-2"
            >
              <h4 className="font-medium text-m-fg">{s.tide}</h4>
              {!d.bridge && <p className="text-m-fg2">{s.notLinked}</p>}
              {d.bridge && (
                <>
                  <p className="text-m-fg3 break-words">{d.bridge.label}</p>
                  {usgs.error && (
                    <p role="alert" className="text-m-danger-fg">
                      {ERR[lang]?.[usgs.error] ?? ERR.en.UPSTREAM_OUTAGE}
                    </p>
                  )}
                  {!usgs.data && !usgs.error && <p className="text-m-fg2">{s.usgsLoading}</p>}
                  {usgs.data && !tides.length && <p className="text-m-fg2">{s.usgsEmpty}</p>}
                  {tides.map((observation) => (
                    <div key={observation.sourceId} data-testid="usgs-62620">
                      <p
                        className="font-mono text-m-fg"
                        title={`${String(observation.rawValue ?? s.noReading)} ${observation.rawUnit}`}
                      >
                        {tideText(observation, lang, s)}
                      </p>
                      <p className="text-m-fg2">
                        {WATER_LABELS["62620"]?.[lang] ?? WATER_LABELS["62620"].en}
                        <br />
                        {s.observed}: {observation.observedAt ?? s.unknown}
                      </p>
                      <a
                        href={observation.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-m-accent-fg"
                      >
                        {observation.siteId}
                        <ExternalLink className="inline size-3 ml-0.5" />
                      </a>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
          <p className="text-[11px] text-m-fg3 break-words">
            {s.fetched}: {d.fetchedAt} UTC ·{" "}
            <a href={d.source} target="_blank" rel="noreferrer" className="text-m-accent-fg">
              {s.source}
            </a>
          </p>
        </>
      )}
      <p data-testid="floodnet-credit" className="text-[11px] text-m-fg2">
        <a
          href="https://www.floodnet.nyc/"
          target="_blank"
          rel="noreferrer"
          className="text-m-accent-fg"
        >
          {s.project}
          <ExternalLink className="inline size-3 ml-0.5" />
        </a>{" "}
        · {s.credit}
      </p>
      <p data-testid="floodnet-care" className="text-[11px] text-m-fg3">
        {s.care}
      </p>
    </section>
  );
}
