import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { HYPOXIA_PRESSURE_ATM, observationsToCsv } from "@/lib/hypoxia-physics";
import { HYPOXIA_MATLAB } from "@/lib/hypoxia-matlab";
import { hypoxiaText } from "../i18n/landfall/hypoxia";
import { startHypoxiaCompute } from "../hypoxiaCompute";
import NotForNavigationBanner from "./NotForNavigationBanner";
import { formatDegrees } from "../lib/formatDegrees";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";

const REASONS = {
  empty: "reasonEmpty",
  "ndbc-sentinel-mm": "reasonNdbcMm",
  nan: "reasonNan",
  "usgs-sentinel": "reasonUsgsSentinel",
  "not-a-number": "reasonNotANumber",
  "invalid-time": "reasonInvalidTime",
  "salinity-not-provided": "reasonSalinity",
  "outside-validity-range": "reasonOutside",
  "temperature-missing": "reasonTemperature",
  "unit-not-celsius": "reasonUnit",
  "threshold-skipped": "reasonThreshold",
};

const RISKS = {
  "hypoxia-risk-at-sensor": "riskHypoxia",
  "oxygen-stress-at-sensor": "riskStress",
  "no-threshold-crossing-at-sensor": "riskNone",
  unavailable: "riskUnavailable",
};

const SUMMARIES = {
  "hypoxia-risk-at-sensor": "summaryHypoxia",
  "oxygen-stress-at-sensor": "summaryStress",
  "no-threshold-crossing-at-sensor": "summaryNone",
  unavailable: "summaryUnavailable",
};

function safeHref(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname === "waterdata.usgs.gov" || parsed.hostname === "www.ndbc.noaa.gov")
      return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function reasonText(copy, reason) {
  if (!reason || reason === "ok") return null;
  const key = REASONS[reason];
  return key ? copy[key] : reason;
}

function latestOf(observations, siteId, parameterCode) {
  const rows = observations.filter(
    (row) => row.siteId === siteId && row.parameterCode === parameterCode && row.timeMs != null,
  );
  rows.sort((a, b) => a.timeMs - b.timeMs);
  return rows.length ? rows[rows.length - 1] : null;
}

function approvalText(copy, approval) {
  if (approval === "Provisional") return copy.approvalProvisional;
  if (approval === "Approved") return copy.approvalApproved;
  return copy.approvalUnknown;
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Measurement({ copy, row, testId }) {
  const reason = row?.value == null ? reasonText(copy, row?.nullReason) : null;
  return (
    <p
      className="text-xs text-m-fg2"
      data-testid={testId}
      data-value={row?.value == null ? "" : String(row.value)}
    >
      <span className="text-m-fg3">{copy.latest}</span>{" "}
      {row?.value == null ? (
        <span>{reason ?? copy.unavailable}</span>
      ) : (
        <span className="font-mono text-m-fg">
          {String(row.value)} {row.unit ?? ""}
        </span>
      )}
      {row?.observedAt && (
        <span>
          {" "}
          · {copy.observed} {row.observedAt}
        </span>
      )}
      {row?.qualifiers?.length ? (
        <span>
          {" "}
          · {copy.qualifiers} {row.qualifiers.join(", ")}
        </span>
      ) : null}
      {row && <span> · {approvalText(copy, row.approval)}</span>}
      <span> · {copy.measured}</span>
    </p>
  );
}

function RunLine({ copy, label, run, testId }) {
  return (
    <p
      className="text-xs text-m-fg2"
      data-testid={testId}
      data-hours={String(run?.durationHours ?? 0)}
      data-samples={String(run?.samples ?? 0)}
    >
      {label}:{" "}
      {run?.samples
        ? `${run.durationHours} ${copy.durationHours} · ${run.samples} ${copy.durationSamples}`
        : copy.durationNone}
      <span> · {copy.derived}</span>
    </p>
  );
}

export default function CoastalHypoxia({ place, lang }) {
  const copy = hypoxiaText(lang);
  const ledger = useLandfallLedgerOptional();
  const upsertFact = ledger?.upsertFact;
  const clearModule = ledger?.clearModule;
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("loading");
  const [errorCode, setErrorCode] = useState(null);
  const [payload, setPayload] = useState(null);
  const [result, setResult] = useState(null);
  const [computeError, setComputeError] = useState(false);
  const [salinityOn, setSalinityOn] = useState(false);
  const [salinity, setSalinity] = useState(0);

  useEffect(() => {
    setSalinityOn(false);
    setSalinity(0);
  }, [place.lat, place.lon]);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setStatus("loading");
    setPayload(null);
    setResult(null);
    setComputeError(false);
    setErrorCode(null);
    fetch(
      `/api/hypoxia?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`,
      { signal: bounded.signal },
    )
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(body?.error?.code ?? "UPSTREAM_OUTAGE");
          error.code = body?.error?.code ?? "UPSTREAM_OUTAGE";
          throw error;
        }
        if (controller.signal.aborted) return;
        const empty = !body.usgs?.sites?.length && !body.ndbc?.stations?.length;
        setPayload(body);
        setStatus(body.cache?.stale ? "stale" : empty ? "no-data" : "ok");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setErrorCode(bounded.signal.aborted ? "TIMEOUT" : (error.code ?? "UPSTREAM_OUTAGE"));
        setStatus("error");
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, revision]);

  useEffect(() => {
    if (!payload || status === "loading" || status === "error") return undefined;
    const observations = [
      ...(payload.usgs?.observations ?? []),
      ...(payload.ndbc?.observations ?? []),
    ];
    const siteIds = (payload.usgs?.sites ?? []).map((site) => site.siteId);
    const job = startHypoxiaCompute({
      siteIds,
      observations,
      salinityPpt: salinityOn ? salinity : null,
      pressureAtm: HYPOXIA_PRESSURE_ATM,
    });
    let alive = true;
    job.promise.then(
      (next) => {
        if (alive) setResult(next);
      },
      (error) => {
        if (!alive || error?.message === "CANCELLED") return;
        setComputeError(true);
      },
    );
    return () => {
      alive = false;
      job.cancel();
    };
  }, [payload, salinity, salinityOn, status]);

  useEffect(() => {
    if (!upsertFact || !clearModule || !payload) return;
    clearModule("hypoxia");
    const source = {
      id: "usgs-nwis-iv",
      labelEn: "USGS NWIS instantaneous values",
      labelFr: "Valeurs instantanées USGS NWIS",
    };
    upsertFact({
      moduleId: "hypoxia",
      factId: "post-flood-m5",
      labelEn: "Post-flood anomaly (M5)",
      labelFr: "Anomalie après crue (M5)",
      value: null,
      unit: null,
      kind: "unavailable",
      source: { id: "m5", labelEn: "M5", labelFr: "M5" },
      caveatEn: "Not available yet",
      caveatFr: "Pas encore disponible",
    });
    const oxygen = (payload.usgs?.observations ?? []).filter(
      (row) => row.parameterCode === "00300" && row.timeMs != null,
    );
    oxygen.sort((a, b) => a.timeMs - b.timeMs);
    const latest = oxygen.length ? oxygen[oxygen.length - 1] : null;
    upsertFact({
      moduleId: "hypoxia",
      factId: "latest-dissolved-oxygen",
      labelEn: "Latest dissolved oxygen",
      labelFr: "Dernier oxygène dissous",
      value: latest?.value ?? null,
      unit: latest?.unit ?? null,
      kind: latest?.value == null ? "unavailable" : "measured",
      source,
      timestampUtc: latest?.observedAt ?? null,
      caveatEn: latest?.nullReason ?? null,
      caveatFr: latest?.nullReason ?? null,
    });
    const saturation = result?.saturations?.find((row) => row.mgL != null);
    upsertFact({
      moduleId: "hypoxia",
      factId: "oxygen-saturation",
      labelEn: "Oxygen saturation",
      labelFr: "Saturation en oxygène",
      value: saturation?.mgL ?? null,
      unit: saturation?.mgL == null ? null : "mg/L",
      kind: saturation?.mgL == null ? "unavailable" : "computed",
      source: {
        id: "benson-krause-1984",
        labelEn: "Benson & Krause (1984)",
        labelFr: "Benson et Krause (1984)",
      },
      caveatEn: saturation?.reason ?? "salinity-not-provided",
      caveatFr: saturation?.reason ?? "salinity-not-provided",
    });
    if (salinityOn) {
      upsertFact({
        moduleId: "hypoxia",
        factId: "salinity-assumption",
        labelEn: "Salinity assumption",
        labelFr: "Hypothèse de salinité",
        value: salinity,
        unit: "ppt",
        kind: "user_input",
        source: { id: "user-input", labelEn: "User input", labelFr: "Entrée utilisateur" },
      });
    }
  }, [clearModule, payload, result, salinity, salinityOn, upsertFact]);

  if (status === "loading") {
    return (
      <section
        className="pt-2 text-xs text-m-fg2"
        data-testid="place-section-hypoxia"
        data-state="loading"
      >
        {copy.loading}
      </section>
    );
  }
  if (status === "error") {
    const message =
      errorCode === "TIMEOUT"
        ? copy.errorTimeout
        : errorCode === "RATE_LIMIT"
          ? copy.errorRate
          : errorCode === "PARSE_FAILURE"
            ? copy.errorParse
            : errorCode === "UPSTREAM_REDIRECT"
              ? copy.errorRedirect
              : copy.errorUpstream;
    return (
      <section
        className="pt-2 space-y-2 text-xs"
        data-testid="place-section-hypoxia"
        data-state="error"
        role="alert"
      >
        <NotForNavigationBanner lang={lang} />
        <p>{message}</p>
        <Button
          variant="ghost"
          className="text-m-fg text-xs"
          onClick={() => setRevision((value) => value + 1)}
        >
          {copy.retry}
        </Button>
      </section>
    );
  }

  const observations = payload?.usgs?.observations ?? [];
  const risk = result?.overallRisk ?? "unavailable";
  const riskKey = RISKS[risk] ?? "riskUnavailable";
  const summaryKey = SUMMARIES[risk] ?? "summaryUnavailable";

  return (
    <section
      className="pt-2 space-y-3 text-xs"
      data-testid="place-section-hypoxia"
      data-state={status}
      aria-live="polite"
    >
      <NotForNavigationBanner lang={lang} />
      <p data-testid="hypoxia-limitation">{copy.limitation}</p>
      <p className="text-m-fg2">{copy.window}</p>
      <p data-testid="hypoxia-post-flood">
        {copy.postFloodTitle}: {copy.postFloodStatus}
      </p>
      {status === "stale" && (
        <p className="text-amberx" data-testid="hypoxia-stale">
          {copy.stale}
        </p>
      )}
      {payload?.fetchedAt && (
        <p className="text-m-fg3">
          {copy.fetched}: {payload.fetchedAt}
        </p>
      )}
      {payload?.query && (
        <p className="font-mono text-m-fg2" data-testid="hypoxia-search-center">
          {copy.searchCenter}: {formatDegrees(payload.query.lat)}°,{" "}
          {formatDegrees(payload.query.lon)}°
        </p>
      )}
      <p data-testid="hypoxia-risk" data-risk={risk}>
        <span className="font-medium text-m-fg">{copy[riskKey]}</span>
        <span className="text-m-fg2"> · {copy[summaryKey]}</span>
      </p>
      {payload?.usgs?.error && (
        <p role="status">
          {copy.usgsError}: {payload.usgs.error.message}
        </p>
      )}
      {payload?.usgs?.partial && (
        <p>
          {copy.partial} {copy.omitted}: {payload.usgs.omitted}
        </p>
      )}
      {(payload?.usgs?.sites ?? []).map((site) => {
        const siteResult = result?.sites?.find((row) => row.siteId === site.siteId);
        const href = safeHref(site.page);
        const saturation = result?.saturations?.find(
          (row) => row.siteId === site.siteId && row.parameterCode === "00010",
        );
        return (
          <article
            key={site.siteId}
            className="space-y-1 border-t border-m-line-soft pt-2"
            data-testid={`hypoxia-site-${site.siteId}`}
          >
            <h4 className="text-sm font-medium text-m-fg">
              {href ? (
                <a href={href} target="_blank" rel="noreferrer" className="text-m-accent-fg">
                  {site.name}
                </a>
              ) : (
                site.name
              )}
              <span className="font-normal text-m-fg2"> · {site.siteId}</span>
            </h4>
            <p className="text-m-fg2">
              {copy.siteType}: {site.siteType || copy.unavailable} · {copy.distance}:{" "}
              {site.distanceKm} km · {copy.derived}
            </p>
            <p className="text-m-fg2">
              {copy.samples}: {siteResult?.dissolvedOxygenSamples ?? 0} · {copy.parameterDo}
            </p>
            <Measurement
              copy={copy}
              row={latestOf(observations, site.siteId, "00300")}
              testId={`hypoxia-latest-${site.siteId}-00300`}
            />
            <Measurement
              copy={copy}
              row={latestOf(observations, site.siteId, "00010")}
              testId={`hypoxia-latest-${site.siteId}-00010`}
            />
            <Measurement
              copy={copy}
              row={latestOf(observations, site.siteId, "00400")}
              testId={`hypoxia-latest-${site.siteId}-00400`}
            />
            {siteResult && (
              <>
                <p className="text-m-fg">{copy[RISKS[siteResult.risk] ?? "riskUnavailable"]}</p>
                <RunLine
                  copy={copy}
                  label={copy.durationHypoxia}
                  run={siteResult.hypoxia.longest}
                  testId={`hypoxia-duration-hypoxia-${site.siteId}`}
                />
                <RunLine
                  copy={copy}
                  label={copy.durationStress}
                  run={siteResult.stress.longest}
                  testId={`hypoxia-duration-stress-${site.siteId}`}
                />
                <p className="text-m-fg3">
                  {copy.durationCurrent}:{" "}
                  {siteResult.hypoxia.current.samples
                    ? `${siteResult.hypoxia.current.durationHours} ${copy.durationHours}`
                    : copy.durationNone}
                </p>
              </>
            )}
            {saturation && saturation.mgL != null && (
              <p
                data-testid="hypoxia-saturation"
                data-saturation={String(saturation.mgL)}
                data-temperature={String(saturation.temperatureC)}
                data-kind="derived"
              >
                {copy.saturation}: {saturation.mgL} mg/L · {copy.derived} ·{" "}
                {saturation.temperatureC} °C · {copy.saturationFormula}
              </p>
            )}
            {saturation && saturation.mgL == null && salinityOn && (
              <p className="text-m-fg2">
                {copy.saturation}: {reasonText(copy, saturation.reason) ?? copy.saturationInvalid}
              </p>
            )}
          </article>
        );
      })}
      {!salinityOn && <p className="text-m-fg2">{copy.saturationPending}</p>}
      <label className="flex items-center gap-2 text-m-fg">
        <input
          type="checkbox"
          data-testid="hypoxia-salinity"
          checked={salinityOn}
          onChange={(event) => {
            setSalinityOn(event.target.checked);
            if (!event.target.checked) setSalinity(0);
          }}
        />
        {copy.salinityEnable}
      </label>
      {salinityOn && (
        <label className="block space-y-1">
          <span>
            {copy.salinityLabel}: {salinity} · {copy.userInput}
          </span>
          <input
            type="range"
            min="0"
            max="40"
            step="0.1"
            value={salinity}
            data-testid="hypoxia-salinity-value"
            onChange={(event) => setSalinity(Number(event.target.value))}
          />
          <span className="block text-m-fg2">{copy.salinityHint}</span>
        </label>
      )}
      <p className="text-m-fg2">
        {copy.pressureAssumption} · {copy.assumption}
      </p>
      <p className="text-m-fg3">{copy.gapRule}</p>
      <section className="space-y-1 border-t border-m-line-soft pt-2">
        <h4 className="text-sm font-medium">{copy.ndbcTitle}</h4>
        <p className="text-m-fg2">{copy.ndbcNote}</p>
        {payload?.ndbc?.error && (
          <p role="status">
            {copy.ndbcError}: {payload.ndbc.error.message}
          </p>
        )}
        {(payload?.ndbc?.stations ?? []).map((station) => {
          const href = safeHref(station.page);
          const missing = station.waterTemperatureC == null;
          return (
            <p
              key={station.id}
              data-testid={`hypoxia-ndbc-${station.id}`}
              data-value={missing ? "" : String(station.waterTemperatureC)}
            >
              {href ? (
                <a href={href} target="_blank" rel="noreferrer" className="text-m-accent-fg">
                  {station.id}
                </a>
              ) : (
                station.id
              )}
              {" · "}
              {missing
                ? station.nullReason === "ndbc-sentinel-mm"
                  ? copy.ndbcMissing
                  : (reasonText(copy, station.nullReason) ?? copy.unavailable)
                : `${station.waterTemperatureC} ${station.unit ?? ""}`}
              {" · "}
              {copy.distance}: {station.distanceKm} km · {copy.derived}
              {station.observedAt ? ` · ${station.observedAt}` : ""}
              {" · "}
              {copy.measured}
            </p>
          );
        })}
      </section>
      {status === "no-data" && <p>{copy.empty}</p>}
      {computeError && <p role="status">{copy.computeFailed}</p>}
      {!result && !computeError && <p className="text-m-fg3">{copy.computing}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="ghost"
          className="text-m-fg text-xs"
          data-testid="hypoxia-export-csv"
          onClick={() =>
            download(
              "hypoxia-do-t-ph.csv",
              observationsToCsv([
                ...(payload?.usgs?.observations ?? []),
                ...(payload?.ndbc?.observations ?? []),
              ]),
              "text/csv",
            )
          }
        >
          {copy.exportCsv}
        </Button>
        <Button
          variant="ghost"
          className="text-m-fg text-xs"
          data-testid="hypoxia-export-m"
          onClick={() => download("hypoxia.m", HYPOXIA_MATLAB, "text/plain")}
        >
          {copy.exportMatlab}
        </Button>
      </div>
      <p className="text-m-fg3">{copy.exportHelp}</p>
      <p className="text-m-fg3">
        {copy.sourceUsgs} · {copy.sourceNdbc}
      </p>
    </section>
  );
}
