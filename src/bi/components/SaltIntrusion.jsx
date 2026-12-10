import { useEffect, useState } from "react";
import { Droplets, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saltStrings } from "../i18n/landfall/saltIntrusion";
import { startSaltCompute } from "../saltIntrusionCompute";
import { SALT_INTRUSION_MATLAB } from "@/lib/salt-intrusion-matlab";
import { conductanceCsv, dischargeCsv, headCsv, INTERNATIONAL_FOOT_M } from "@/lib/salt-intrusion";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { sourceErrorText } from "../lib/sourceErrorText";
import { parseDraftNumber } from "../lib/useDraftNumber";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";

const EXCLUDED_FEED_IDS = ["nwis-gwlevels", "parameter-90410", "coops-salinity"];

function reasonText(copy, code) {
  if (!code) return "";
  return copy.reasons[code] ?? code;
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
function fixed(value, digits) {
  return value == null || !Number.isFinite(value) ? null : value.toFixed(digits);
}

export default function SaltIntrusion({ place, lang }) {
  const copy = saltStrings(lang);
  const ledger = useLandfallLedgerOptional();
  const clearModule = ledger?.clearModule;
  const upsertFact = ledger?.upsertFact;
  const [revision, setRevision] = useState(0);
  const [threshold, setThreshold] = useState("");
  const [remote, setRemote] = useState({ status: "loading", report: null, error: null });
  const [derived, setDerived] = useState(null);
  const [computeError, setComputeError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setRemote({ status: "loading", report: null, error: null });
    setDerived(null);
    const params = new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) });
    fetch(`/api/salt-intrusion?${params}`, { signal: bounded.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.code ?? "UPSTREAM_OUTAGE");
        return body;
      })
      .then((report) => {
        if (!controller.signal.aborted) setRemote({ status: "ok", report, error: null });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRemote({
          status: "error",
          report: null,
          error: bounded.signal.aborted ? "TIMEOUT" : error.message,
        });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, revision]);

  useEffect(() => {
    if (!remote.report) return undefined;
    const thresholdPsu = threshold.trim() === "" ? null : parseDraftNumber(threshold);
    const job = startSaltCompute({
      report: remote.report,
      thresholdPsu: Number.isFinite(thresholdPsu) ? thresholdPsu : null,
    });
    setComputeError(false);
    job.promise
      .then((result) => setDerived(result))
      .catch((error) => {
        if (error?.message !== "CANCELLED") setComputeError(true);
      });
    return () => job.cancel();
  }, [remote.report, threshold]);

  useEffect(() => {
    clearModule?.("salt");
  }, [place.lat, place.lon, clearModule]);

  useEffect(() => {
    if (!clearModule || !upsertFact || !derived) return;
    clearModule("salt");
    for (const row of derived.salinities) {
      upsertFact({
        moduleId: "salt",
        factId: `m7:salinity:${row.siteId}`,
        labelEn: "Derived practical salinity (PSS-78)",
        labelFr: "Salinité pratique dérivée (PSS-78)",
        value: row.practicalSalinity,
        unit: row.practicalSalinity == null ? null : "1",
        kind: row.practicalSalinity == null ? "unavailable" : "computed",
        source: {
          id: "usgs-00095",
          labelEn: "USGS specific conductance 00095",
          labelFr: "Conductivité spécifique USGS 00095",
        },
        timestampUtc: row.observedAt,
        caveatEn: "PSS-78 at 25°C and 0 dbar from USGS 00095.",
        caveatFr: "PSS-78 à 25 °C et 0 dbar à partir du code USGS 00095.",
      });
    }
  }, [clearModule, upsertFact, derived]);

  const report = remote.report;
  const conductance =
    report?.readings.filter(
      (reading) => reading.parameter === "00095" && reading.source !== "usgs-iv",
    ) ?? [];
  const discharge =
    report?.readings.filter(
      (reading) => reading.parameter === "00060" && reading.source !== "usgs-iv",
    ) ?? [];
  const wells = report?.readings.filter((reading) => reading.parameter === "72019") ?? [];
  const salinityFor = (siteId) => derived?.salinities.find((row) => row.siteId === siteId);
  const wellFor = (reading) =>
    derived?.wells.find(
      (row) => row.siteId === reading.siteId && row.observedAt === reading.observedAt,
    );

  return (
    <section
      className="py-4 space-y-3 text-xs"
      data-testid="place-section-salt"
      data-state={remote.status}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Droplets className="size-4 text-m-accent-fg" />
          {copy.salinity}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setRevision((value) => value + 1)}
          aria-label={copy.retry}
          title={copy.retry}
          className="text-m-fg shrink-0"
        >
          <RefreshCw />
        </Button>
      </div>
      <p className="text-m-fg2">{copy.method}</p>
      <p className="text-m-fg2">{copy.ghybenCaveat}</p>
      <p className="text-m-fg2">{copy.densityAssumption}</p>
      <p className="text-m-fg2">{copy.saltFrontLimit}</p>
      <p className="text-m-fg2">{copy.hansen}</p>
      <p className="text-m-fg3">
        {copy.excluded}{" "}
        {(report?.excludedFeeds?.map((feed) => feed.id) ?? EXCLUDED_FEED_IDS)
          .map((id) => copy.excludedFeeds[id] ?? id)
          .join(", ")}
      </p>
      {remote.status === "loading" && <p>{copy.loading}</p>}
      {remote.status === "error" && (
        <p role="alert" className="text-m-danger-fg">
          {sourceErrorText(remote.error, lang)}
        </p>
      )}
      {report?.cache?.stale && <p className="text-amberx">{copy.cached}</p>}
      {report?.partial && <p className="text-amberx">{copy.partial}</p>}
      {computeError && <p role="alert">{copy.computeFailed}</p>}
      {Object.entries(report?.sourceErrors ?? {})
        .filter(([, code]) => code)
        .map(([name, code]) => (
          <p key={name} className="text-amberx">
            {copy.sourceNames[name] ?? name}: {sourceErrorText(code, lang)}
          </p>
        ))}

      <div className="space-y-2" data-testid="salt-conductance">
        <h4 className="font-medium">{copy.conductance}</h4>
        {conductance.length === 0 && remote.status === "ok" && (
          <p className="text-m-fg2">{copy.noData}</p>
        )}
        {conductance.map((reading) => {
          const salinity = salinityFor(reading.siteId);
          return (
            <div
              key={`${reading.siteId}-${reading.observedAt}-${reading.source}`}
              className="border-t border-m-line-soft pt-2 space-y-1"
            >
              <p className="font-mono">
                {reading.siteId}
                {reading.siteName ? ` · ${reading.siteName}` : ""}
              </p>
              <p>
                <span className="text-m-fg3">{copy.measured}</span> ·{" "}
                <span className="font-mono" title={`${reading.raw ?? ""} ${reading.unit ?? ""}`}>
                  {reading.value == null ? copy.noData : `${reading.raw} ${reading.unit ?? ""}`}
                </span>
                {reading.reason ? ` · ${reasonText(copy, reading.reason)}` : ""}
              </p>
              <p className="text-m-fg2">
                {copy.observed}: {reading.observedAt ?? copy.noData} · {copy.source}:{" "}
                {reading.source}
              </p>
              {salinity && (
                <p data-testid={`salt-salinity-${reading.siteId}`}>
                  <span className="text-m-fg3">{copy.derived}</span> · {copy.salinity}:{" "}
                  {salinity.practicalSalinity == null
                    ? copy.noData
                    : salinity.practicalSalinity.toFixed(3)}
                  {salinity.reason ? ` · ${reasonText(copy, salinity.reason)}` : ""}
                  {salinity.withinPss78Range === false ? ` · ${copy.outsideRange}` : ""}
                </p>
              )}
              {salinity?.inSituTemperatureC != null && (
                <p className="text-m-fg2">
                  {copy.inSitu}: {salinity.inSituTemperatureC} °C ·{" "}
                  {salinity.simultaneous ? copy.simultaneous : copy.notSimultaneous}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2" data-testid="salt-discharge">
        <h4 className="font-medium">{copy.discharge}</h4>
        {discharge.length === 0 && remote.status === "ok" && (
          <p className="text-m-fg2">{copy.noData}</p>
        )}
        {discharge.map((reading) => (
          <p key={`${reading.siteId}-${reading.observedAt}`} className="font-mono">
            {reading.siteId} ·{" "}
            {reading.value == null ? copy.noData : `${reading.raw} ${reading.unit ?? ""}`}
            {reading.reason ? ` · ${reasonText(copy, reading.reason)}` : ""}
          </p>
        ))}
      </div>

      <div className="space-y-2" data-testid="salt-wells">
        <h4 className="font-medium">{copy.wells}</h4>
        <p className="text-m-fg2">{copy.ghybenTitle}</p>
        {wells.length === 0 && remote.status === "ok" && (
          <p className="text-m-fg2">{copy.noData}</p>
        )}
        {wells.map((reading) => {
          const derivedWell = wellFor(reading);
          const metres =
            reading.value != null && reading.unit?.toLowerCase() === "ft"
              ? reading.value * INTERNATIONAL_FOOT_M
              : null;
          return (
            <div
              key={`${reading.siteId}-${reading.observedAt}-${reading.source}`}
              className="border-t border-m-line-soft pt-2 space-y-1"
              data-testid={`salt-well-${reading.siteId}`}
            >
              <p>
                {reading.siteName ?? reading.siteId} ·{" "}
                <span className="font-mono">{reading.siteId}</span>
              </p>
              <p>
                <span className="text-m-fg3">{copy.measured}</span> · {copy.depthRaw}:{" "}
                {reading.value == null ? copy.noData : `${reading.raw} ${reading.unit ?? ""}`}
                {reading.reason ? ` · ${reasonText(copy, reading.reason)}` : ""}
              </p>
              {metres != null && (
                <p>
                  <span className="text-m-fg3">{copy.derived}</span> · {copy.unitConversion}:{" "}
                  {metres.toFixed(5)} m
                </p>
              )}
              {reading.variableDescription && (
                <p className="text-m-fg2">{reading.variableDescription}</p>
              )}
              <p className="text-m-fg2">
                {copy.altitude}: {reading.altitude == null ? copy.noData : reading.altitude}
                {reading.altitudeUnit ? ` ${reading.altitudeUnit}` : ""} · {copy.datum}:{" "}
                {reading.altitudeDatum ?? reading.verticalDatum ?? copy.noData}
              </p>
              {!reading.altitudeUnit && reading.altitude != null && (
                <p className="text-m-fg2">{copy.altitudeUnitMissing}</p>
              )}
              <p data-testid={`salt-interface-${reading.siteId}`}>
                <span className="text-m-fg3">{copy.derived}</span> · {copy.head}:{" "}
                {fixed(derivedWell?.headM, 3) ?? copy.noData}
                {derivedWell?.headReason ? ` · ${reasonText(copy, derivedWell.headReason)}` : ""}
              </p>
              <p>
                {copy.interfaceDepth}: {fixed(derivedWell?.interfaceDepthM, 3) ?? copy.noData}
                {derivedWell?.interfaceReason
                  ? ` · ${reasonText(copy, derivedWell.interfaceReason)}`
                  : ""}
                {derivedWell?.ratio != null ? ` · ×${derivedWell.ratio}` : ""}
              </p>
              <p className="text-m-fg2">
                {copy.observed}: {reading.observedAt ?? copy.noData}
              </p>
            </div>
          );
        })}
      </div>

      <div className="space-y-1" data-testid="salt-coops">
        <h4 className="font-medium">{copy.coops}</h4>
        {report?.coops?.station ? (
          <p>
            {report.coops.station.name ?? report.coops.station.id} ·{" "}
            <span className="font-mono">{report.coops.station.id}</span>
          </p>
        ) : (
          <p>{copy.noData}</p>
        )}
        {report?.coops?.distanceKm != null && (
          <p>
            <span className="text-m-fg3">{copy.derived}</span> · {copy.distance}:{" "}
            {report.coops.distanceKm.toFixed(2)} km
          </p>
        )}
        <p className="text-m-fg2">
          {copy.searchRadius}: {report?.coops?.searchRadiusKm ?? 50} km
        </p>
        {report?.coops && !report.coops.used && (
          <p>
            {copy.unusedStation}
            {report.coops.reason ? ` · ${reasonText(copy, report.coops.reason)}` : ""}
          </p>
        )}
        {report?.coops?.used && (
          <p>
            <span className="text-m-fg3">{copy.measured}</span> · {copy.waterLevel}:{" "}
            {report.coops.waterLevelM == null ? copy.noData : `${report.coops.waterLevelRaw} m`}
            {report.coops.waterLevelSigmaM != null
              ? ` · ${copy.sigma} ${report.coops.waterLevelSigmaM} m`
              : ""}
            {report.coops.waterLevelReason
              ? ` · ${reasonText(copy, report.coops.waterLevelReason)}`
              : ""}
          </p>
        )}
        {report?.coops?.orthometricDatum && (
          <p>
            {copy.orthometric}: {report.coops.orthometricDatum}
            {report.coops.epoch ? ` · ${copy.epoch}: ${report.coops.epoch}` : ""}
          </p>
        )}
        {(report?.coops?.datums ?? [])
          .filter((row) => row.name === "MSL" || row.name === report.coops.orthometricDatum)
          .map((row) => (
            <p key={row.name} className="font-mono">
              {row.name}: {row.valueM} m
            </p>
          ))}
      </div>

      <div data-testid="salt-fit">
        <h4 className="font-medium">{copy.loglog}</h4>
        {derived?.fit?.kind === "derived" ? (
          <p>
            <span className="text-m-fg3">{copy.derived}</span> · {copy.slope}:{" "}
            {derived.fit.slope?.toFixed(4)} · {copy.intercept}: {derived.fit.intercept?.toFixed(4)}{" "}
            · {copy.r2}: {derived.fit.r2?.toFixed(4)} · {copy.pairs}: {derived.fit.n}
          </p>
        ) : (
          <p>{reasonText(copy, derived?.fit?.reason) || copy.noData}</p>
        )}
      </div>

      <div data-testid="salt-front">
        <h4 className="font-medium">{copy.saltFront}</h4>
        <label className="block text-m-fg2">
          {copy.threshold}
          <input
            className="m-field mt-1"
            type="number"
            min="0"
            max="42"
            step="0.1"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            data-testid="salt-threshold"
          />
        </label>
        <p>
          <span className="text-m-fg3">
            {threshold.trim() === "" ? copy.assumption : copy.userInput}
          </span>{" "}
          ·{" "}
          {derived?.saltFront?.distanceKm == null
            ? copy.noData
            : `${derived.saltFront.distanceKm.toFixed(3)} km`}
          {derived?.saltFront?.reason ? ` · ${reasonText(copy, derived.saltFront.reason)}` : ""}
        </p>
      </div>

      {report && derived && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() => download("salt_intrusion.m", SALT_INTRUSION_MATLAB, "text/plain")}
          >
            {copy.exportMatlab}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() => download("conductance.csv", conductanceCsv(report), "text/csv")}
          >
            {copy.exportConductance}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() => download("discharge.csv", dischargeCsv(report), "text/csv")}
          >
            {copy.exportDischarge}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() => download("head.csv", headCsv(report, derived.wells), "text/csv")}
          >
            {copy.exportHead}
          </Button>
        </div>
      )}
      {report?.fetchedAt && (
        <p className="text-m-fg3">
          {copy.fetched}: {report.fetchedAt} · UTC
        </p>
      )}
    </section>
  );
}
