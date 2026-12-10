import { useEffect, useRef, useState } from "react";
import { sedimentCopy } from "../i18n/landfall/sediment";
import { OpenMeteoAttribution } from "./OpenMeteoAttribution";
import NotForNavigationBanner from "./NotForNavigationBanner";
import { startSedimentBalance } from "../sedimentBalance";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { noteModuleScope, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import {
  placeSedimentCsv,
  sedimentWaveBalanceCsv,
  sedimentWaveBalanceMatlab,
  waveEnergyFluxKwPerM,
} from "@/lib/sediment-budget";
import { placeExportCopy } from "../i18n/place-exports";
import { formatDegrees } from "../lib/formatDegrees";
import { sourceErrorText } from "../lib/sourceErrorText";
import { parseDraftNumber } from "../lib/useDraftNumber";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";

function formatQuantity(lang, value) {
  if (value == null || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
    maximumFractionDigits: 4,
  }).format(value);
}

function reasonText(copy, reason) {
  if (!reason) return copy.noValue;
  return copy.reasons[reason] ?? reason;
}

function Quantity({ lang, copy, value, reason, testId, unit }) {
  const shown = formatQuantity(lang, value);
  return (
    <span data-testid={testId}>
      {shown == null ? (
        <span>
          {copy.noValue} · {reasonText(copy, reason)}
        </span>
      ) : (
        <span>
          {shown}
          {unit ? ` ${unit}` : ""}
        </span>
      )}
    </span>
  );
}

function userNumber(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return null;
  const value = parseDraftNumber(trimmed);
  return Number.isFinite(value) ? value : null;
}

function balanceInput(payload, angle, k) {
  const hourly = payload?.marine?.ok ? payload.marine.hourly : null;
  const hours =
    hourly?.time?.map((time, index) => ({
      time,
      hsM: hourly.waveHeightM?.[index] ?? null,
      periodS: hourly.wavePeriodS?.[index] ?? null,
    })) ?? [];
  const latest = payload?.ndbc?.ok ? payload.ndbc.latest : null;
  const current = payload?.marine?.ok ? payload.marine.current : null;
  return {
    hours,
    ndbc: latest
      ? { hsM: latest.waveHeightM?.value ?? null, periodS: latest.dominantPeriodS?.value ?? null }
      : null,
    marineCurrent: current
      ? { hsM: current.waveHeightM?.value ?? null, periodS: current.wavePeriodS?.value ?? null }
      : null,
    sites: (payload?.usgs?.ok ? payload.usgs.gauges : []).map((gauge) => ({
      siteId: gauge.siteId,
      proxy: gauge.proxy,
      fluxTPerDay: gauge.fluxTPerDay,
    })),
    cerc: { breakerAngleDeg: angle, k },
  };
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

function SeriesList({ lang, copy, rows }) {
  if (!rows?.length) return <p className="text-m-fg2">{copy.noValue}</p>;
  return (
    <ul className="space-y-1">
      {rows.map((row) => (
        <li key={row.timeSeriesId} className="font-mono text-[11px]">
          <span>{row.time ?? copy.noValue}</span>
          {" · "}
          <Quantity
            lang={lang}
            copy={copy}
            value={row.value}
            reason={row.reason}
            unit={row.rawUnit}
          />
          {row.convertedValue != null && (
            <span>
              {" "}
              · {copy.derived} {formatQuantity(lang, row.convertedValue)} {row.convertedUnit}
            </span>
          )}
          {row.approval && (
            <span>
              {" "}
              · {copy.approval} {row.approval}
            </span>
          )}
          {row.qualifiers?.length > 0 && (
            <span>
              {" "}
              · {copy.qualifiers} {row.qualifiers.join(", ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function SedimentBudget({ place, preset, lang }) {
  const copy = sedimentCopy(lang);
  const exportCopy = placeExportCopy(lang);
  const [payload, setPayload] = useState(null);
  const [status, setStatus] = useState("loading");
  const [errorCode, setErrorCode] = useState(null);
  const [revision, setRevision] = useState(0);
  const [angleText, setAngleText] = useState("");
  const [kText, setKText] = useState("0.39");
  const [balance, setBalance] = useState(null);
  const canonical = waveEnergyFluxKwPerM(1, 10);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const presetId =
      preset === "nyc" || preset === "pr-usvi" || preset === "world" ? preset : "world";
    const params = new URLSearchParams({
      lat: String(place.lat),
      lon: String(place.lon),
      preset: presetId,
    });
    setStatus("loading");
    setErrorCode(null);
    fetch(`/api/sediment-budget?${params}`, { signal: bounded.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error?.code ?? "UPSTREAM_OUTAGE");
        if (!controller.signal.aborted) {
          setPayload(body);
          setStatus("ok");
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setStatus("error");
        setErrorCode(bounded.signal.aborted ? "TIMEOUT" : (error?.message ?? "UPSTREAM_OUTAGE"));
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, preset, revision]);

  useEffect(() => {
    if (!payload) return undefined;
    let active = true;
    const job = startSedimentBalance(
      balanceInput(payload, userNumber(angleText), userNumber(kText)),
    );
    job.promise
      .then((result) => {
        if (active) setBalance(result);
      })
      .catch((error) => {
        if (!active || error?.message === "CANCELLED") return;
        setBalance(null);
      });
    return () => {
      active = false;
      job.cancel();
    };
  }, [payload, angleText, kText]);

  const placeTable = status === "ok" && payload ? placeCsv(payload, balance) : null;
  const m8CsvText = placeTable ? placeSedimentCsv(placeTable) : null;
  const m8HasMeasurements = csvHasMeasurements(m8CsvText);
  const scope = placeCsvScope(place);
  const previousScope = useRef("");
  useEffect(() => {
    noteModuleScope(previousScope, scope, "m8");
    if (!scope || status !== "ok") return;
    setPlaceModuleCsv(scope, "m8", m8HasMeasurements ? m8CsvText : null);
  }, [scope, status, m8HasMeasurements, m8CsvText]);

  const formula =
    canonical == null
      ? null
      : new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
          minimumFractionDigits: 6,
          maximumFractionDigits: 6,
        }).format(canonical);
  const indexBySite = new Map((balance?.sites ?? []).map((site) => [site.siteId, site]));

  return (
    <section
      className="text-xs space-y-3 pt-2 text-m-fg"
      data-testid="sediment-budget"
      data-state={status}
    >
      <NotForNavigationBanner lang={lang} testId="not-for-navigation" />
      <OpenMeteoAttribution lang={lang} testId="open-meteo-attribution-sediment" />
      <p data-testid="etopo-limitation" className="text-m-fg2">
        {copy.etopo}
      </p>
      <p className="text-m-fg2">{copy.noShoreline}</p>
      <p className="text-m-fg2">{copy.noConversion}</p>
      <p data-testid="formula-check" className="text-m-fg2">
        {copy.formulaCheck} {copy.formulaPower}:{" "}
        {formula == null ? copy.noValue : `${formula} kW/m`} · {copy.derived}
      </p>
      {status === "loading" && <p>{copy.loading}</p>}
      {status === "error" && (
        <p role="alert">
          {copy.unavailable}. {sourceErrorText(errorCode, lang)}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setRevision((value) => value + 1)}
          >
            {copy.retry}
          </button>
        </p>
      )}
      {status === "ok" && payload && (
        <>
          {m8HasMeasurements || balance ? (
            <div data-testid="m8-csv">
              {m8HasMeasurements && m8CsvText ? (
                <button
                  type="button"
                  data-testid="m8-csv-download"
                  className="underline"
                  onClick={() => download("place_sediment.csv", m8CsvText, "text/csv")}
                >
                  {exportCopy.m8Csv}
                </button>
              ) : (
                <p data-testid="m8-csv-empty">{exportCopy.m8Nothing}</p>
              )}
            </div>
          ) : null}
          <p className="text-m-fg2">{copy.selectionCap}</p>
          <p>
            {copy.requested}:{" "}
            <span className="font-mono">
              {formatDegrees(place.lat)}, {formatDegrees(place.lon)}
            </span>
          </p>
          <StationBlock copy={copy} lang={lang} ndbc={payload.ndbc} />
          <MarineBlock copy={copy} lang={lang} marine={payload.marine} balance={balance} />
          <UsgsBlock copy={copy} lang={lang} usgs={payload.usgs} indexBySite={indexBySite} />
          <div className="space-y-2 border border-m-line rounded-md p-2">
            <h4 className="font-medium">{copy.cerc}</h4>
            <p className="text-m-fg2">{copy.cercNote}</p>
            <label className="block">
              {copy.breakerAngle}
              <input
                className="m-field mt-1"
                data-testid="cerc-angle"
                value={angleText}
                onChange={(event) => setAngleText(event.target.value)}
                inputMode="decimal"
              />
            </label>
            <label className="block">
              {copy.cercK}
              <input
                className="m-field mt-1"
                data-testid="cerc-k"
                value={kText}
                onChange={(event) => setKText(event.target.value)}
                inputMode="decimal"
              />
            </label>
            <p data-testid="cerc-result">
              NDBC:{" "}
              <Quantity
                lang={lang}
                copy={copy}
                value={balance?.cercNdnc?.qvM3PerS ?? null}
                reason={balance?.cercNdnc?.reason ?? "power-missing"}
                unit="m³/s"
              />
              {" · "}Open-Meteo:{" "}
              <Quantity
                lang={lang}
                copy={copy}
                value={balance?.cercMarine?.qvM3PerS ?? null}
                reason={balance?.cercMarine?.reason ?? "breaker-angle-user-input-missing"}
                unit="m³/s"
              />
              {" · "}
              {copy.parametric}
            </p>
          </div>
          <p data-testid="shoreline-change">
            {copy.shoreline}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={null}
              reason={balance?.shorelineChangeReason ?? "not-measured"}
            />
          </p>
          <p className="text-m-fg2">{copy.nullHour}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="download-matlab"
              className="underline"
              onClick={() =>
                download("sediment_wave_balance.m", sedimentWaveBalanceMatlab(), "text/plain")
              }
            >
              {copy.downloadMatlab}
            </button>
            <button
              type="button"
              data-testid="download-csv"
              className="underline"
              onClick={() =>
                download("sediment_wave_balance.csv", sedimentWaveBalanceCsv(), "text/csv")
              }
            >
              {copy.downloadCsv}
            </button>
            {m8HasMeasurements && m8CsvText ? (
              <button
                type="button"
                data-testid="download-place-csv"
                className="underline"
                onClick={() => download("place_sediment.csv", m8CsvText, "text/csv")}
              >
                {copy.downloadPlaceCsv}
              </button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

function placeCsv(payload, balance) {
  const indexes = new Map((balance?.sites ?? []).map((site) => [site.siteId, site]));
  const gauges = (payload?.usgs?.gauges ?? []).map((gauge) => {
    const index = indexes.get(gauge.siteId);
    return {
      siteId: gauge.siteId,
      turbidity: gauge.turbidityValue ?? null,
      turbidityReason: gauge.proxyReason && gauge.turbidityValue == null ? gauge.proxyReason : null,
      dischargeM3s: gauge.dischargeM3s ?? null,
      sscMgPerL: gauge.sscMgPerL ?? null,
      sscReason: gauge.fluxReason,
      proxy: gauge.proxy,
      proxyReason: gauge.proxyReason,
      fluxTPerDay: gauge.fluxTPerDay,
      fluxReason: gauge.fluxReason,
      relativeIndexMarine: index?.relativeIndexMarine ?? null,
      relativeIndexNdnc: index?.relativeIndexNdnc ?? null,
    };
  });
  return {
    ndbcPowerKwPerM: balance?.ndbcPowerKwPerM ?? null,
    marinePowerKwPerM: balance?.marinePowerKwPerM ?? null,
    gauges,
  };
}

function StationBlock({ copy, lang, ndbc }) {
  if (!ndbc?.ok) {
    return (
      <p data-testid="ndbc-wave-height">
        {copy.station}: {copy.noValue} · {reasonText(copy, ndbc?.code ?? ndbc?.reason)}
      </p>
    );
  }
  if (!ndbc.station) {
    return (
      <p data-testid="ndbc-wave-height">
        {copy.station}: {copy.noValue} · {reasonText(copy, ndbc.reason)}
      </p>
    );
  }
  const latest = ndbc.latest;
  const stationId = /^[0-9]{5}$/.test(ndbc.station.id) ? ndbc.station.id : null;
  return (
    <div className="space-y-1">
      <p>
        {copy.station}: {ndbc.station.name} ({ndbc.station.id}) · {copy.distance}{" "}
        {formatQuantity(lang, ndbc.station.distanceKm)} km
        {stationId && (
          <a
            className="ml-2 underline"
            href={`https://www.ndbc.noaa.gov/station_page.php?station=${stationId}`}
          >
            {ndbc.station.id}
          </a>
        )}
      </p>
      <p className="text-m-fg2">{copy.periodNdbc}</p>
      <p>
        {copy.waveHeight}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          testId="ndbc-wave-height"
          value={latest?.waveHeightM?.value ?? null}
          reason={latest?.waveHeightM?.reason}
          unit="m"
        />
      </p>
      <p>
        {copy.dominantPeriod}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={latest?.dominantPeriodS?.value ?? null}
          reason={latest?.dominantPeriodS?.reason}
          unit="s"
        />
      </p>
      <p>
        {copy.wind}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={latest?.windSpeedMps?.value ?? null}
          reason={latest?.windSpeedMps?.reason}
          unit="m/s"
        />{" "}
        ·{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={latest?.windDirDeg?.value ?? null}
          reason={latest?.windDirDeg?.reason}
          unit="degT"
        />
      </p>
      <p>
        {copy.swell}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={ndbc.swell?.heightM?.value ?? null}
          reason={ndbc.swell?.heightM?.reason ?? ndbc.swellReason}
          unit="m"
        />
      </p>
      <p>
        {copy.adcp}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={ndbc.adcp?.speedMps ?? null}
          reason={ndbc.adcp?.speedReason ?? ndbc.adcpReason}
          unit="m/s"
        />
      </p>
      <p>
        {copy.buoyTurbidity}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={ndbc.buoyTurbidity?.turbidity?.value ?? null}
          reason={ndbc.buoyTurbidity?.turbidity?.reason ?? ndbc.buoyTurbidityReason}
          unit={ndbc.buoyTurbidity?.unit ?? ""}
        />
      </p>
    </div>
  );
}

function MarineBlock({ copy, lang, marine, balance }) {
  if (!marine?.ok)
    return (
      <p data-testid="marine-power">
        {copy.marinePower}: {copy.noValue} · {reasonText(copy, marine?.code)}
      </p>
    );
  const current = marine.current;
  return (
    <div className="space-y-1">
      <p className="text-m-fg2">{copy.periodMarine}</p>
      <p>
        {copy.sampled}:{" "}
        <span className="font-mono">
          {formatDegrees(marine.sampled?.lat)}, {formatDegrees(marine.sampled?.lon)}
        </span>
      </p>
      <p>
        {copy.waveHeight}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={current?.waveHeightM?.value ?? null}
          reason={current?.waveHeightM?.reason}
          unit="m"
        />
      </p>
      <p data-testid="marine-power">
        {copy.marinePower}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={balance?.marinePowerKwPerM ?? null}
          reason={balance ? "power-missing" : null}
          unit="kW/m"
        />{" "}
        · {copy.derived}
      </p>
      <p>
        {copy.ndbcPower}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={balance?.ndbcPowerKwPerM ?? null}
          reason={balance ? "power-missing" : null}
          unit="kW/m"
        />{" "}
        · {copy.derived}
      </p>
      <p>
        {copy.rawCurrent}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={current?.currentSpeedRaw?.value ?? null}
          reason={current?.currentSpeedRaw?.reason}
          unit={current?.currentSpeedUnit ?? ""}
        />
      </p>
      <p>
        {copy.current}:{" "}
        <Quantity
          lang={lang}
          copy={copy}
          value={current?.currentSpeedMps ?? null}
          reason={current?.currentSpeedReason}
          unit="m/s"
        />{" "}
        · {copy.derived}
      </p>
    </div>
  );
}

function UsgsBlock({ copy, lang, usgs, indexBySite }) {
  if (!usgs?.ok)
    return (
      <p>
        {copy.gauges}: {copy.noValue} · {reasonText(copy, usgs?.code)}
      </p>
    );
  const limitation =
    usgs.limitation === "pr-lake-not-coastal"
      ? copy.prLake
      : usgs.limitation === "nyc-bbox-not-a-shoreline-survey"
        ? copy.nycSurvey
        : copy.outsidePresets;
  return (
    <div
      className="space-y-2"
      data-partial={usgs.partial ? "true" : "false"}
      data-testid="sediment-gauges"
    >
      <p>{limitation}</p>
      <p className="text-m-fg2">{copy.spatialMismatch}</p>
      <p className="text-m-fg2">{copy.fnuNote}</p>
      {usgs.partial && <p>{copy.partial}</p>}
      {usgs.namesPartial && <p>{copy.namesPartial}</p>}
      {usgs.gauges.map((gauge) => {
        const index = indexBySite.get(gauge.siteId);
        const siteHref = /^USGS-\d{1,20}$/.test(gauge.siteId)
          ? `https://waterdata.usgs.gov/monitoring-location/${gauge.siteId}/`
          : null;
        return (
          <article
            key={gauge.siteId}
            data-testid={`gauge-${gauge.siteId}`}
            className="border border-m-line-soft rounded-md p-2 space-y-1"
          >
            <h4 className="font-medium">
              {gauge.name ?? reasonText(copy, "name-unavailable")}
              {siteHref && (
                <a className="ml-2 underline font-normal" href={siteHref}>
                  {gauge.siteId}
                </a>
              )}
            </h4>
            <p>
              {gauge.siteType ?? copy.noValue} ·{" "}
              {gauge.coastal === true
                ? copy.coastal
                : gauge.coastal === false
                  ? copy.inland
                  : copy.siteTypeUnknown}
            </p>
            <p>{copy.turbidity}</p>
            <SeriesList lang={lang} copy={copy} rows={gauge.turbidity} />
            <p>{copy.discharge}</p>
            <SeriesList lang={lang} copy={copy} rows={gauge.discharge} />
            <p>
              {copy.ssc} · {copy.fluxLabel}
            </p>
            <p data-testid={`ssc-${gauge.siteId}`}>
              <SeriesList lang={lang} copy={copy} rows={gauge.ssc} />
              {!gauge.ssc?.length && (
                <Quantity
                  lang={lang}
                  copy={copy}
                  value={gauge.sscMgPerL}
                  reason={gauge.fluxReason ?? "ssc-not-in-realtime"}
                  unit="mg/L"
                />
              )}
            </p>
            <p data-testid={`proxy-${gauge.siteId}`}>
              {copy.proxyLabel}{" "}
              <Quantity lang={lang} copy={copy} value={gauge.proxy} reason={gauge.proxyReason} />
            </p>
            <p data-testid={`flux-${gauge.siteId}`}>
              {copy.fluxLabel}{" "}
              <Quantity
                lang={lang}
                copy={copy}
                value={gauge.fluxTPerDay}
                reason={gauge.fluxReason}
                unit="t/day"
              />
            </p>
            <p>
              {copy.relativeIndex}: NDBC{" "}
              <Quantity
                lang={lang}
                copy={copy}
                value={index?.relativeIndexNdnc ?? null}
                reason="power-missing"
              />{" "}
              · Open-Meteo{" "}
              <Quantity
                lang={lang}
                copy={copy}
                value={index?.relativeIndexMarine ?? null}
                reason="power-missing"
              />{" "}
              · {copy.derived}
            </p>
          </article>
        );
      })}
    </div>
  );
}
