import { useEffect, useMemo, useRef, useState } from "react";
import { formatForcingAge, formatForcingWhen, sargassumCopy } from "../i18n/landfall/sargassum";
import { OpenMeteoAttribution } from "./OpenMeteoAttribution";
import NotForNavigationBanner from "./NotForNavigationBanner";
import { startSargassumDrift } from "../sargassumRun";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { sourceErrorText } from "../lib/sourceErrorText";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";
import {
  AFAI_HALF_DEG,
  AFAI_THRESHOLD_WANG_HU_2016,
  afaiCsv,
  insideAfaiDomain,
  seedParticles,
} from "@/lib/sargassum-afai";
import { FORCING_HALF_STEPS, FORCING_STEP_DEG } from "@/lib/sargassum-forcing";
import {
  WINDAGE_MAX,
  coastalTargetsFromFeatures,
  particlesCsv,
  particlesFromSeeds,
} from "@/lib/sargassum-drift";
import { SARGASSUM_DRIFT_MATLAB } from "@/lib/sargassum-matlab";

const PRODUCTS = ["1", "3", "7"];

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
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

async function readJson(url, signal) {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.error?.code || "UPSTREAM");
    error.body = body;
    throw error;
  }
  return body;
}

function featuresOf(body) {
  return body && Array.isArray(body.features) ? body.features : [];
}

function marinaBbox(lat, lon) {
  const south = Math.max(-90, lat - 1.5);
  const north = Math.min(90, lat + 1.5);
  const west = Math.max(-180, lon - 1.5);
  const east = Math.min(180, lon + 1.5);
  return `${west},${south},${east},${north}`;
}

function formatNumber(lang, value) {
  if (value == null || !Number.isFinite(value)) return "";
  return new Intl.NumberFormat(lang, { maximumSignificantDigits: 6, useGrouping: false }).format(
    value,
  );
}

/** Ledger caveat for risk facts computed from a stored or recorded (not live) forcing field. */
export function oldFieldCaveat(used) {
  const fieldStart =
    used?.stale && used.start ? String(used.start).replace("T", " ").slice(0, 16) + " UTC" : null;
  if (!fieldStart) return { en: "", fr: "" };
  return {
    en: ` Computed from a ${used.recorded ? "recorded" : "stored"} Open-Meteo field starting ${fieldStart}; arrival days count from that time, not from now.`,
    fr: ` Calculé à partir d’un champ Open-Meteo ${used.recorded ? "enregistré" : "en cache"} commençant le ${fieldStart} ; les jours d’arrivée comptent depuis cette heure, pas depuis maintenant.`,
  };
}

export default function SargassumDrift({ place, lang }) {
  const copy = sargassumCopy(lang);
  const locale = lang === "fr" ? "fr" : "en";
  const ledgerRef = useRef(null);
  ledgerRef.current = useLandfallLedgerOptional();
  const [product, setProduct] = useState("7");
  const [threshold, setThreshold] = useState(AFAI_THRESHOLD_WANG_HU_2016);
  const [thresholdEdited, setThresholdEdited] = useState(false);
  const [alpha, setAlpha] = useState(0);
  const [afaiState, setAfaiState] = useState({ status: "loading", data: null, error: null });
  const [forcingState, setForcingState] = useState({ status: "loading", data: null, error: null });
  const [targets, setTargets] = useState([]);
  const [targetNote, setTargetNote] = useState("");
  const [revision, setRevision] = useState(0);
  const [runState, setRunState] = useState({ status: "idle", result: null, error: null });
  const runRef = useRef(null);
  const covered = insideAfaiDomain(place.lat, place.lon);

  useEffect(() => () => runRef.current?.cancel(), []);

  useEffect(() => {
    if (!covered) {
      setAfaiState({ status: "outside", data: null, error: null });
      setForcingState({ status: "outside", data: null, error: null });
      setTargets([
        {
          id: `place:${place.id}`,
          name: place.name,
          kind: "place",
          lat: place.lat,
          lon: place.lon,
        },
      ]);
      return undefined;
    }
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setAfaiState({ status: "loading", data: null, error: null });
    readJson(
      `/api/sargassum-afai?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}&product=${product}`,
      bounded.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted)
          setAfaiState({ status: data?.coverage === false ? "outside" : "ok", data, error: null });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setAfaiState({
          status: "error",
          data: null,
          error: bounded.signal.aborted
            ? "TIMEOUT"
            : error instanceof Error
              ? error.message
              : "UPSTREAM",
        });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [covered, place.lat, place.lon, place.id, place.name, product, revision]);

  useEffect(() => {
    if (!covered) return undefined;
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setForcingState({ status: "loading", data: null, error: null });
    // No automatic retry: after a 429 the server backs off for 60 s, and any recorded field
    // already comes back on this first answer.
    readJson(
      `/api/sargassum-forcing?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`,
      bounded.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted)
          setForcingState({
            status: data?.coverage === false ? "outside" : "ok",
            data,
            error: null,
          });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setForcingState({
          status: "error",
          data: null,
          error: bounded.signal.aborted
            ? "TIMEOUT"
            : error instanceof Error
              ? error.message
              : "UPSTREAM",
          recordedTooOld: error?.body?.recordedField?.reason === "too_old",
        });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [covered, place.lat, place.lon, revision]);

  useEffect(() => {
    if (!covered) return undefined;
    const controller = new AbortController();
    const placeTarget = {
      id: `place:${place.id}`,
      name: place.name,
      kind: "place",
      lat: place.lat,
      lon: place.lon,
    };
    Promise.all([
      readJson(
        `/api/marinas?bbox=${marinaBbox(place.lat, place.lon)}&limit=250`,
        controller.signal,
      ).catch(() => null),
      readJson("/api/anchorages", controller.signal).catch(() => null),
    ]).then(([marinas, anchorages]) => {
      if (controller.signal.aborted) return;
      const marinaTargets = coastalTargetsFromFeatures(featuresOf(marinas), "marina", place, 40);
      const anchorageTargets = coastalTargetsFromFeatures(
        featuresOf(anchorages),
        "anchorage",
        place,
        40,
      );
      setTargets([placeTarget, ...marinaTargets, ...anchorageTargets]);
      setTargetNote(
        !marinas && !anchorages
          ? "lists-unavailable"
          : marinaTargets.length + anchorageTargets.length === 0
            ? "none"
            : "",
      );
    });
    return () => controller.abort();
  }, [covered, place]);

  const pixels = useMemo(() => afaiState.data?.pixels ?? [], [afaiState.data]);
  const seeded = useMemo(
    () => (afaiState.status === "ok" ? seedParticles(pixels, threshold) : null),
    [afaiState.status, pixels, threshold],
  );

  useEffect(() => {
    const ledger = ledgerRef.current;
    if (!ledger) return;
    ledger.clearModule("sargassum");
    const source = {
      id: "aoml-afai",
      labelEn: "AOML AFAI + Open-Meteo (derived RK2)",
      labelFr: "AFAI AOML + Open-Meteo (RK2 dérivé)",
    };
    ledger.upsertFact({
      moduleId: "sargassum",
      factId: "sargassum:windage-alpha",
      labelEn: "Windage alpha",
      labelFr: "Windage alpha",
      value: alpha,
      unit: "1",
      kind: "user_input",
      source,
      caveatEn: "Assumption slider. Not a measurement.",
      caveatFr: "Curseur d’hypothèse. Pas une mesure.",
    });
    ledger.upsertFact({
      moduleId: "sargassum",
      factId: "sargassum:threshold",
      labelEn: "AFAI seed threshold",
      labelFr: "Seuil de semis AFAI",
      value: threshold,
      unit: "1",
      kind: "user_input",
      source: {
        id: "wang-hu-2016",
        labelEn: "Wang & Hu 2016 T0 when unedited",
        labelFr: "T0 de Wang et Hu 2016 si non modifié",
        doi: "10.1016/j.rse.2016.04.019",
      },
      caveatEn: thresholdEdited ? "User assumption slider." : "Cited default applied as a cutoff.",
      caveatFr: thresholdEdited
        ? "Curseur d’hypothèse utilisateur."
        : "Valeur citée appliquée comme seuil.",
    });
    const result = runState.result;
    if (!result) return;
    const used = result.forcingUsed;
    const { en: oldFieldEn, fr: oldFieldFr } = oldFieldCaveat(used);
    for (const risk of result.risks) {
      ledger.upsertFact({
        moduleId: "sargassum",
        factId: `sargassum:risk-${risk.day}d`,
        labelEn: `${risk.day}-day arrival fraction`,
        labelFr: `Fraction d’arrivée à ${risk.day} jours`,
        value: risk.fraction,
        unit: "1",
        kind: risk.fraction == null ? "unavailable" : "computed",
        source,
        caveatEn: "Arrival risk, not beached mass." + oldFieldEn,
        caveatFr: "Risque d’arrivée, pas une masse échouée." + oldFieldFr,
      });
    }
  }, [alpha, threshold, thresholdEdited, runState.result, place.lat, place.lon]);

  function run() {
    if (
      !seeded ||
      seeded.particles.length === 0 ||
      forcingState.status !== "ok" ||
      !forcingState.data?.currents
    )
      return;
    runRef.current?.cancel();
    const usedData = forcingState.data;
    const forcingUsed = {
      stale: usedData?.cache?.stale === true,
      recorded: usedData?.cache?.scope === "recorded-demo",
      start: usedData?.currents?.times?.[0] ?? null,
    };
    setRunState({ status: "running", result: null, error: null });
    const handle = startSargassumDrift({
      particles: particlesFromSeeds(seeded.particles),
      currents: forcingState.data.currents,
      wind: forcingState.data.wind ?? null,
      alpha,
      targets,
    });
    runRef.current = handle;
    handle.promise.then(
      (result) => setRunState({ status: "ok", result: { ...result, forcingUsed }, error: null }),
      (error) =>
        setRunState({
          status: error?.message === "CANCELLED" ? "cancelled" : "error",
          result: null,
          error: error?.message || "COMPUTE_FAILED",
        }),
    );
  }

  const productName =
    product === "1" ? copy.product1 : product === "3" ? copy.product3 : copy.product7;
  const counts = afaiState.data?.counts;
  const forcingStale =
    forcingState.status === "ok" && forcingState.data?.cache?.stale === true
      ? forcingState.data
      : null;
  const forcingRecorded = forcingStale?.cache?.scope === "recorded-demo";
  const forcingWhen = forcingStale ? formatForcingWhen(forcingStale.fetchedAt, lang) : "";
  const forcingAge = forcingStale ? formatForcingAge(forcingStale.fetchedAt, Date.now(), lang) : "";
  const forecastStart = forcingStale
    ? formatForcingWhen(forcingStale.currents?.times?.[0], lang)
    : "";
  // Date the risk lines from the field the run actually used, not whatever forcing is loaded now.
  const runUsed = runState.result?.forcingUsed;
  const forecastOriginMs = runUsed
    ? runUsed.stale
      ? Date.parse(runUsed.start ?? "")
      : NaN
    : forcingStale
      ? Date.parse(forcingStale.currents?.times?.[0] ?? "")
      : NaN;
  // An old field: each risk line also carries its end date, so "3-day" cannot be read as from now.
  const riskLabel = (day) =>
    Number.isFinite(forecastOriginMs)
      ? copy.dayLabelBy(
          day,
          formatForcingWhen(new Date(forecastOriginMs + day * 86400000).toISOString(), lang),
        )
      : copy.dayLabel(day);

  return (
    <section
      className="pt-2 space-y-3 text-xs text-m-fg"
      data-testid="sargassum-panel"
      data-coverage={
        covered && afaiState.status !== "outside"
          ? afaiState.status === "loading"
            ? "loading"
            : "inside"
          : "outside"
      }
    >
      <NotForNavigationBanner lang={lang} testId="sargassum-nav-banner" />
      <p>{copy.intro}</p>
      <p className="text-m-fg2">{copy.limits}</p>
      <p className="text-m-fg2">{copy.sources}</p>
      <OpenMeteoAttribution lang={lang} testId="open-meteo-attribution-sargassum" />
      <p className="text-m-fg2">
        {copy.arrivalNotMass} {copy.noStokes} {copy.cloudyRule}
      </p>
      {!covered || afaiState.status === "outside" ? (
        <p data-testid="sargassum-outside">{copy.outside}</p>
      ) : (
        <>
          <label className="flex flex-wrap items-center gap-2">
            <span>{copy.productLabel}</span>
            <select
              className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
              value={product}
              aria-label={copy.productLabel}
              data-testid="sargassum-product"
              onChange={(event) => setProduct(event.target.value)}
            >
              {PRODUCTS.map((id) => (
                <option key={id} value={id}>
                  {id === "1" ? copy.product1 : id === "3" ? copy.product3 : copy.product7}
                </option>
              ))}
            </select>
          </label>
          <p className="text-m-fg2">
            {copy.coverageWindow(AFAI_HALF_DEG)}{" "}
            {copy.forcingWindow(FORCING_STEP_DEG, FORCING_HALF_STEPS)}
          </p>
          <label className="block space-y-1">
            <span>{copy.thresholdLabel}</span>
            <input
              type="range"
              min="0"
              max="0.004"
              step="0.000001"
              value={threshold}
              aria-label={copy.thresholdLabel}
              data-testid="sargassum-threshold"
              className="w-full"
              onChange={(event) => {
                setThreshold(Number(event.target.value));
                setThresholdEdited(true);
              }}
            />
            <span data-testid="sargassum-threshold-value">
              {formatNumber(locale, threshold)} ·{" "}
              {thresholdEdited ? copy.userAssumption : copy.citedThreshold}
            </span>
            <button
              type="button"
              className="block underline text-m-fg2"
              onClick={() => {
                setThreshold(AFAI_THRESHOLD_WANG_HU_2016);
                setThresholdEdited(false);
              }}
            >
              {copy.resetCited}
            </button>
          </label>
          <p className="text-m-fg2">{copy.thresholdHint}</p>
          <label className="block space-y-1">
            <span>{copy.windageLabel}</span>
            <input
              type="range"
              min="0"
              max={WINDAGE_MAX}
              step="0.005"
              value={alpha}
              aria-label={copy.windageLabel}
              data-testid="sargassum-alpha"
              className="w-full"
              onChange={(event) => setAlpha(Number(event.target.value))}
            />
            <span data-testid="sargassum-alpha-value">
              {formatNumber(locale, alpha)} · {copy.userAssumption}
            </span>
            <button
              type="button"
              className="block underline text-m-fg2"
              onClick={() => setAlpha(0)}
            >
              {copy.resetWindage}
            </button>
          </label>
          <p className="text-m-fg2">{copy.windageHint}</p>
          {afaiState.status === "loading" && <p>{copy.loading}</p>}
          {afaiState.status === "error" && (
            <p role="alert" data-testid="sargassum-afai-error">
              {copy.error}. {sourceErrorText(afaiState.error, lang)}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setRevision((value) => value + 1)}
              >
                {copy.retry}
              </button>
            </p>
          )}
          {afaiState.status === "ok" && counts && (
            <div className="space-y-1" data-testid="sargassum-afai-summary">
              <p>
                {copy.afaiTime}: <span className="font-mono">{afaiState.data.afaiTime ?? "—"}</span>{" "}
                · {productName}
              </p>
              <p>{afaiState.data.datasetId}</p>
              <p data-testid="sargassum-pixels">
                {copy.pixelCount}: {counts.pixels}
              </p>
              <p data-testid="sargassum-finite">
                {copy.finiteCount}: {counts.finite}
              </p>
              <p data-testid="sargassum-missing">
                {copy.missingCount}: {counts.missing}
              </p>
              {afaiState.data.window?.clipped && <p>{copy.clipped}</p>}
              <p className="text-m-fg2">{copy.timeBases}</p>
              <p className="text-m-fg2">
                {copy.bilinearNote} {copy.smocCell}. {copy.coastalCell}
              </p>
              {seeded && (
                <p data-testid="sargassum-seeds">
                  {copy.qualifyingLabel}: {seeded.qualifying}. {copy.seededLabel}:{" "}
                  {seeded.particles.length}.{seeded.truncated ? ` ${copy.truncatedSeeds}` : ""}
                </p>
              )}
              {seeded && seeded.qualifying === 0 && (
                <p data-testid="sargassum-no-particles">{copy.noParticles}</p>
              )}
            </div>
          )}
          {forcingWhen && forcingAge && (
            <p data-testid="sargassum-forcing-asof">
              {forcingRecorded
                ? copy.recordedAsOf(forcingWhen, forcingAge)
                : copy.forcingAsOf(forcingWhen, forcingAge)}
            </p>
          )}
          {forcingStale && forecastStart && (
            <p data-testid="sargassum-forcing-hour">{copy.forecastStart(forecastStart)}</p>
          )}
          {forcingState.status === "error" && (
            <p role="alert" data-testid="sargassum-forcing-error">
              {forcingState.recordedTooOld
                ? copy.recordedTooOld
                : forcingState.error === "RATE_LIMIT"
                  ? copy.forcingRateLimit
                  : `${copy.error}. ${sourceErrorText(forcingState.error, lang)}`}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setRevision((value) => value + 1)}
              >
                {copy.retry}
              </button>
            </p>
          )}
          {targetNote === "none" && <p>{copy.noTargets}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-8 px-2 rounded border border-m-line"
              data-testid="sargassum-run"
              disabled={
                !seeded ||
                seeded.particles.length === 0 ||
                forcingState.status !== "ok" ||
                runState.status === "running"
              }
              onClick={run}
            >
              {runState.status === "running" ? copy.running : copy.run}
            </button>
            {runState.status === "running" && (
              <button
                type="button"
                className="min-h-8 px-2 underline"
                onClick={() => runRef.current?.cancel()}
              >
                {copy.cancel}
              </button>
            )}
          </div>
          {runState.status === "cancelled" && <p>{copy.cancelled}</p>}
          {runState.status === "error" && (
            <p role="alert" data-testid="sargassum-worker-error">
              {copy.workerFailed}
            </p>
          )}
          {runState.status === "ok" && runState.result && (
            <div className="space-y-1" data-testid="sargassum-result">
              {runState.result.risks.map((risk) => (
                <p key={risk.day} data-testid={`sargassum-risk-${risk.day}`}>
                  {riskLabel(risk.day)}:{" "}
                  {risk.fraction == null ? copy.noParticles : `${risk.arrived}/${risk.seeded}`}
                  {risk.fraction != null && (
                    <span>
                      {" "}
                      · {copy.derived} {risk.fraction.toFixed(4)}
                    </span>
                  )}
                </p>
              ))}
              <p>
                {copy.arrivedLabel}: {runState.result.counts.arrivedByHour168}. {copy.startedInside}
                : {runState.result.counts.startedInside}. {copy.offshoreLabel}:{" "}
                {runState.result.counts.offshore}. {copy.unresolvedLabel}:{" "}
                {runState.result.counts.unresolved}.
              </p>
              <p className="font-medium">{copy.targetHeading}</p>
              <ul className="space-y-1">
                {runState.result.perTarget.slice(0, 12).map((target) => (
                  <li key={target.id} data-testid={`sargassum-target-${target.id}`}>
                    {target.kind === "place"
                      ? copy.placeKind
                      : target.kind === "marina"
                        ? copy.marinaKind
                        : copy.anchorageKind}{" "}
                    · {target.name}{" "}
                    {target.byDay
                      .map(
                        (day) =>
                          `${day.day}d ${day.fraction == null ? "—" : `${day.arrived}/${runState.result.seeded}`}`,
                      )
                      .join(" · ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="underline"
              data-testid="sargassum-export-matlab"
              onClick={() =>
                downloadText("sargassum_drift.m", SARGASSUM_DRIFT_MATLAB, "text/x-matlab")
              }
            >
              {copy.exportMatlab}
            </button>
            {afaiState.status === "ok" && (
              <button
                type="button"
                className="underline"
                onClick={() => downloadText("afai.csv", afaiCsv(pixels), "text/csv")}
              >
                {copy.exportAfai}
              </button>
            )}
            {runState.result && (
              <button
                type="button"
                className="underline"
                onClick={() =>
                  downloadText("particles.csv", particlesCsv(runState.result), "text/csv")
                }
              >
                {copy.exportParticles}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
