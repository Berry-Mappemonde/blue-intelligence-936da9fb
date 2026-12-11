import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { buildFairBundle, fairFactViews } from "@/lib/fair-bundle";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { rankForJourneyContext } from "@bi/lib/journeyRelevance";
import { useExpeditionRoute } from "@bi/lib/expeditionRoute";
import { m12Copy } from "../../i18n/landfall/m12";

function formatValue(value, lang) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 8 }).format(
      value,
    );
  }
  return String(value);
}

function downloadZip(filename, bytes) {
  const blob = new Blob([bytes], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function FairBundle({
  place,
  lang = "en",
  preset = "world",
  month = 6,
  opsView = "science",
  vesselDraftM,
  signalStates = {},
}) {
  const copy = m12Copy(lang);
  const ledger = useLandfallLedgerOptional();
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const { route: expeditionRoute } = useExpeditionRoute();

  // Compute journey relevance for the FAIR manifest
  const journeyRelevance = place
    ? rankForJourneyContext({
        lat: place.lat,
        lon: place.lon,
        stopId: place.stopId,
        placeType: place.type,
        month,
        opsView,
        vesselDraftM,
        signalStates,
        routeGeoJson: expeditionRoute,
      })
    : null;

  if (!ledger) {
    return (
      <p className="pt-2 text-xs text-m-fg2" data-testid="fair-outside-ledger">
        {copy.outsideLedger}
      </p>
    );
  }
  let views = [];
  try {
    views = fairFactViews(ledger.facts);
  } catch {
    views = [];
  }
  const absent = views.filter((fact) => fact.absent);
  const placeInput = {
    id: String(place?.id ?? ""),
    type: String(place?.type ?? ""),
    name: String(place?.name ?? ""),
    lat: Number(place?.lat),
    lon: Number(place?.lon),
  };

  function kindLabel(kind) {
    if (kind === "measured") return copy.kindMeasured;
    if (kind === "computed") return copy.kindComputed;
    if (kind === "user_input") return copy.kindUserInput;
    return copy.kindUnavailable;
  }

  function onDownload() {
    try {
      const generatedAt = new Date().toISOString();
      const built = buildFairBundle({
        place: placeInput,
        facts: ledger.facts,
        generatedAt,
        journeyRelevance,
      });
      setFilename(built.filename);
      setError("");
      downloadZip(built.filename, built.zip);
    } catch {
      setError(copy.error);
    }
  }

  return (
    <section className="pt-2 space-y-3 text-xs text-m-fg" data-testid="place-section-m12">
      <h4 className="text-sm font-medium">{copy.title}</h4>
      <p
        className="flex items-start gap-2 rounded-md border border-amberx/40 bg-amberx/10 px-2 py-2 text-amberx"
        role="note"
        data-testid="fair-not-for-nav"
      >
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="font-medium">{copy.notForNavigation}</span>
      </p>
      <p role="note" data-testid="fair-doi-note">
        {copy.doiNote}
      </p>
      <p className="text-m-fg2">{copy.intro}</p>
      <p className="text-m-fg2" data-testid="fair-not-navigable">
        {copy.notNavigableDepth}
      </p>
      <p className="text-m-fg2">{copy.sources}</p>
      <p className="text-m-fg2" data-testid="fair-reproducibility">
        {copy.reproducibility}
      </p>
      <p data-testid="fair-row-count">
        {copy.rowCountLabel}: {views.length}. {copy.absentCountLabel}: {absent.length}.
      </p>
      {views.length === 0 ? <p data-testid="fair-no-facts">{copy.noFacts}</p> : null}
      <h5 className="font-medium">{copy.factsHeading}</h5>
      <ul className="space-y-2">
        {views.map((fact) => (
          <li
            key={`${fact.moduleId}:${fact.factId}`}
            data-testid={`fair-fact-${fact.factId}`}
            data-absent={fact.absent ? "yes" : "no"}
            className="border-t border-m-line-soft pt-2"
          >
            <div className="flex justify-between gap-2">
              <span>{lang === "fr" ? fact.labelFr : fact.labelEn}</span>
              <span className="font-mono text-right" data-testid={`fair-value-${fact.factId}`}>
                {fact.value == null
                  ? copy.kindUnavailable
                  : `${formatValue(fact.value, lang)}${fact.unit ? ` ${fact.unit}` : ""}`}
              </span>
            </div>
            <p className="text-m-fg3">
              {kindLabel(fact.kind)}
              {fact.demoUserInput ? ` · ${copy.demoUserInput}` : ""}
              {fact.sentinel ? ` · ${copy.sentinelRemoved}` : ""}
            </p>
            {fact.demoUserInput ? (
              <p data-testid={`fair-demo-${fact.factId}`}>{copy.demoUserInput}</p>
            ) : null}
            <p className="text-m-fg2">
              {copy.licence}: {fact.licenceText || copy.licenceUnstated}
            </p>
            <p className="text-m-fg2">
              {copy.uncertainty}:{" "}
              {fact.uncertainty == null
                ? (lang === "fr" ? fact.uncertaintyReasonFr : fact.uncertaintyReasonEn) ||
                  copy.uncertaintyUnstated
                : formatValue(fact.uncertainty, lang)}
            </p>
            {fact.absent ? (
              <p data-testid={`fair-absent-${fact.factId}`}>
                {copy.reason}: {lang === "fr" ? fact.reasonFr : fact.reasonEn}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <h5 className="font-medium">{copy.absentHeading}</h5>
      {absent.length === 0 ? (
        <p data-testid="fair-no-absent">{copy.noAbsent}</p>
      ) : (
        <ul>
          {absent.map((fact) => (
            <li key={fact.factId}>
              {lang === "fr" ? fact.labelFr : fact.labelEn}:{" "}
              {lang === "fr" ? fact.reasonFr : fact.reasonEn}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="border border-m-line rounded px-2 py-1 min-h-8"
        data-testid="fair-download"
        onClick={onDownload}
      >
        {copy.download}
      </button>
      {filename ? (
        <p data-testid="fair-filename">
          {copy.builtAt}: {filename}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid="fair-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
