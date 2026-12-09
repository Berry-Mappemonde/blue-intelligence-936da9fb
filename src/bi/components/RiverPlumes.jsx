import { useEffect, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { containsPoint, PRESETS } from "@/lib/places";
import { waterBbox } from "@/lib/usgs-water";
import { plumeWaterSeries } from "@/lib/plume-response";
import { buildPlumeMatlabScript, plumeCsv } from "@/lib/plume-export";
import { plumeStrings } from "../i18n/landfall/plumes";
import NotForNavigationBanner from "./NotForNavigationBanner";
import { useRelay } from "./seismicShared";
import { startPlumeAnalysis } from "../lib/plumeAnalysis";
import { formatDegrees } from "../lib/formatDegrees";
import { SourceLine } from "../lib/sourceLoad";
import { sourceErrorText } from "../lib/sourceErrorText";

/**
 * Display only. Below 1000, three significant digits. From 1000, a whole number
 * with locale grouping. Stored sample text and exports keep full precision.
 */
export function formatPlumeDisplay(lang, value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const locale = lang === "fr" ? "fr" : "en";
  if (Math.abs(n) >= 1000) {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
  }
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }).format(n);
}

const countText = (lang, value) =>
  new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 0 }).format(value);
const reasonText = (s, code, overrides) =>
  (code && (overrides?.[code] ?? s.reasons[code])) || code || s.unavailable;
/** Satellite passes with no usable pixel. Counted in one summary line; the CSV keeps every row. */
const NO_PIXEL = new Set(["sentinel_nan", "sentinel_fill", "sentinel_mm"]);

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function satelliteSamples(product) {
  return (product?.samples ?? []).map((sample) => ({
    time: sample.time,
    value: sample.value,
    text: sample.text,
    unit: product.units ?? null,
    rawText: sample.text,
    rawUnit: product.units ?? null,
    reason: sample.reason,
  }));
}

function Measured({ sample, lang, s, reasons }) {
  const shown = sample.value == null ? null : formatPlumeDisplay(lang, sample.value);
  return (
    <span className="font-mono text-m-fg text-right">
      {shown == null ? (
        reasonText(s, sample.reason, reasons)
      ) : (
        <>
          <span className="text-m-fg3">{s.measured} </span>
          {shown} {sample.unit ?? ""}
          {sample.rawText && sample.rawUnit && sample.rawUnit !== sample.unit
            ? ` (${sample.rawText} ${sample.rawUnit})`
            : ""}
        </>
      )}
    </span>
  );
}

function PassTime({ time, now, lang, s }) {
  const pass = Date.parse(time);
  const elapsedDays = Math.floor((now - pass) / 86_400_000);
  const age =
    Number.isFinite(elapsedDays) && elapsedDays >= 0
      ? s.passAgeDays(countText(lang, elapsedDays))
      : s.unavailable;
  return (
    <>
      {time ? (
        <time dateTime={time} className="font-mono text-m-fg">
          {time}
        </time>
      ) : (
        s.unavailable
      )}
      {" · "}
      {s.passAge} {age}
    </>
  );
}

function SeriesList({ samples, now, lang, s, testId }) {
  if (!samples.length)
    return (
      <p className="text-xs text-m-fg2" data-state="unavailable">
        {s.noSatellite}
      </p>
    );
  const latest = [...samples].reverse().find((sample) => sample.value != null);
  const shown = samples.filter((sample) => sample.value != null || !NO_PIXEL.has(sample.reason));
  const noPixel = samples.length - shown.length;
  return (
    <div className="space-y-1">
      {latest && (
        <p className="text-xs text-m-fg2" data-testid={`${testId}-latest`}>
          {s.latestPass}: <PassTime time={latest.time} now={now} lang={lang} s={s} />
        </p>
      )}
      {noPixel > 0 && (
        <p className="text-xs text-m-fg2" data-testid={`${testId}-no-pixel`}>
          {s.noPixelSummary(countText(lang, noPixel), countText(lang, samples.length))}
        </p>
      )}
      <ul className="max-h-40 overflow-auto space-y-1">
        {shown.map((sample) => (
          <li
            key={`${testId}-${sample.time}`}
            data-testid={testId}
            className="text-xs grid grid-cols-[minmax(0,1fr)_auto] gap-2"
          >
            <span className="text-m-fg2">
              {s.passDate}
              <br />
              <PassTime time={sample.time} now={now} lang={lang} s={s} />
            </span>
            <Measured sample={sample} lang={lang} s={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function CorrelationTable({ rows, s, lang, testId }) {
  return (
    <table className="w-full text-[11px]" data-testid={testId}>
      <thead>
        <tr className="text-m-fg3 text-left">
          <th>{s.lag}</th>
          <th>{s.sampleSize}</th>
          <th>r</th>
          <th>{s.interval}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.lagDays} data-status={row.status}>
            <td className="font-mono">{row.lagDays}</td>
            <td className="font-mono">{row.n}</td>
            <td className="font-mono">
              {row.status === "ok" && row.r != null
                ? (formatPlumeDisplay(lang, row.r) ?? reasonText(s, row.reason))
                : reasonText(s, row.reason)}
            </td>
            <td className="font-mono">
              {row.ci
                ? `[${formatPlumeDisplay(lang, row.ci[0])}, ${formatPlumeDisplay(lang, row.ci[1])}]`
                : s.noInterval}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function RiverPlumes({ place, preset, lang }) {
  const s = plumeStrings(lang);
  const bbox = waterBbox(place.lat, place.lon).join(",");
  const coast = useRelay(
    `/api/coastwatch-chl?${new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) })}`,
  );
  const water = useRelay(
    `/api/usgs-proxy?${new URLSearchParams({ collection: "latest-continuous", bbox, limit: "100", pages: "2", parameter_code: "00060,63680" })}`,
  );
  const covered = preset === "nyc" || containsPoint(PRESETS.nyc.bbox, place.lon, place.lat);
  const field = useRelay(covered ? "/api/fieldkit?station=332" : null);
  const hydroQuery =
    preset === "world"
      ? new URLSearchParams({
          preset,
          q:
            place.name
              .replace(/[^\p{L}\p{N} .,'()-]/gu, " ")
              .trim()
              .slice(0, 60) || "coast",
          lat: String(place.lat),
          lon: String(place.lon),
        })
      : new URLSearchParams({ preset });
  const hydro = useRelay(`/api/hydroshare?${hydroQuery}`);
  const [analysis, setAnalysis] = useState(null);
  const [modelError, setModelError] = useState(false);

  const features = water.data?.features ?? [];
  const fetchedAt = water.data?.fetchedAt ?? "";
  const discharge = water.data
    ? plumeWaterSeries(features, "00060", fetchedAt, place)
    : { siteId: null, samples: [] };
  const turbidity = water.data
    ? plumeWaterSeries(features, "63680", fetchedAt, place)
    : { siteId: null, samples: [] };
  const chlorophyll = satelliteSamples(coast.data?.chlorophyll);
  const kd490 = satelliteSamples(coast.data?.kd490);

  useEffect(() => {
    if (!coast.data && !water.data) return undefined;
    let alive = true;
    setModelError(false);
    const run = startPlumeAnalysis({ discharge: discharge.samples, chlorophyll, kd490 });
    run.promise
      .then((result) => {
        if (alive) setAnalysis(result);
      })
      .catch((error) => {
        if (!alive || error?.message === "CANCELLED") return;
        setAnalysis(null);
        setModelError(true);
      });
    return () => {
      alive = false;
      run.cancel();
    };
  }, [coast.data, water.data, place.lat, place.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  const hab =
    analysis?.hab?.state === "favourable"
      ? s.favourable
      : analysis?.hab?.state === "not_favourable"
        ? s.notFavourable
        : s.notAssessed;
  const now = Date.now();
  const exportHeader = {
    placeName: place.name,
    lat: place.lat,
    lon: place.lon,
    generatedAt: new Date(now).toISOString(),
  };

  return (
    <section
      className="pt-2 space-y-3 text-xs"
      data-testid="place-section-plumes"
      aria-live="polite"
    >
      <NotForNavigationBanner lang={lang} testId="plume-not-for-navigation" />
      <p className="text-m-fg2">{s.limits}</p>
      <p className="text-m-fg2">{s.habRule}</p>
      <p
        data-testid="hab-indicator"
        data-state={analysis?.hab?.state ?? "not_assessed"}
        className="font-medium"
      >
        {hab}
      </p>
      {!coast.data && (
        <SourceLine
          text={coast.error ? sourceErrorText(coast.error, lang) : s.loading}
          retryLabel={s.retry}
          onRetry={coast.error ? coast.retry : undefined}
          testId="plume-coast-status"
        />
      )}
      {modelError && (
        <SourceLine
          text={sourceErrorText("UPSTREAM_OUTAGE", lang)}
          retryLabel={s.retry}
          onRetry={() => {
            coast.retry();
            water.retry();
          }}
          testId="plume-model-status"
        />
      )}
      {water.error && (
        <SourceLine
          text={sourceErrorText(water.error, lang)}
          retryLabel={s.retry}
          onRetry={water.retry}
          testId="plume-water-status"
        />
      )}
      {(coast.data?.cache?.stale || water.data?.cache?.stale) && (
        <p className="text-amberx">{s.stale}</p>
      )}

      {coast.data?.chlorophyll && (
        <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-chlorophyll">
          <h4 className="font-medium">{s.chlorophyll}</h4>
          <p className="text-m-fg3">
            {s.dataset}: <span className="font-mono">{coast.data.chlorophyll.dataset}</span>
          </p>
          <p className="text-m-fg2">
            {s.gridCell}:{" "}
            <span className="font-mono">
              {formatDegrees(coast.data.chlorophyll.sampled?.latitude)},{" "}
              {formatDegrees(coast.data.chlorophyll.sampled?.longitude)}
            </span>
          </p>
          {coast.data.chlorophyll.partial && <p className="text-amberx">{s.partialWindow}</p>}
          <SeriesList samples={chlorophyll} now={now} lang={lang} s={s} testId="chl-sample" />
          {coast.data.chlorophyll.page && (
            <a
              href={coast.data.chlorophyll.page}
              target="_blank"
              rel="noreferrer"
              className="text-m-accent-fg inline-flex items-center"
            >
              {s.source}
              <ExternalLink className="size-3 ml-0.5" />
            </a>
          )}
        </div>
      )}

      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-kd490">
        <h4 className="font-medium">{s.kd490}</h4>
        {coast.data?.kd490Coverage === "outside" && (
          <p className="text-m-fg2" data-state="unavailable">
            {s.outsideSector}
          </p>
        )}
        {coast.data?.kd490 && (
          <>
            <p className="text-m-fg3">
              {s.dataset}: <span className="font-mono">{coast.data.kd490.dataset}</span>
            </p>
            <p className="text-m-fg2">
              {s.gridCell}:{" "}
              <span className="font-mono">
                {coast.data.kd490.sampled?.latitude}, {coast.data.kd490.sampled?.longitude}
              </span>
            </p>
            {coast.data.kd490.partial && <p className="text-amberx">{s.partialWindow}</p>}
            <SeriesList samples={kd490} now={now} lang={lang} s={s} testId="kd-sample" />
          </>
        )}
      </div>

      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-discharge">
        <h4 className="font-medium">{s.discharge}</h4>
        <p className="text-m-fg2">{s.usgsNote}</p>
        {discharge.siteId && <p className="font-mono text-m-fg2">{discharge.siteId}</p>}
        {!water.data && !water.error && <SourceLine text={s.loading} testId="plume-water-status" />}
        {water.data && !discharge.samples.length && <p className="text-m-fg2">{s.noDischarge}</p>}
        <ul className="space-y-1">
          {discharge.samples.map((sample) => (
            <li
              key={`${sample.siteId}-${sample.time}-${sample.rawText}`}
              data-testid="discharge-sample"
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"
            >
              <span className="text-m-fg2">
                {s.observed}
                <br />
                <span className="font-mono text-m-fg">
                  {sample.time ?? reasonText(s, "missing_time")}
                </span>
                {sample.approval ? ` · ${s.approval}: ${sample.approval}` : ""}
              </span>
              <Measured sample={sample} lang={lang} s={s} reasons={s.gaugeReasons} />
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-turbidity">
        <h4 className="font-medium">{s.turbidity}</h4>
        <p className="text-m-fg2">{s.turbidityNote}</p>
        {turbidity.siteId && <p className="font-mono text-m-fg2">{turbidity.siteId}</p>}
        {water.data && !turbidity.samples.length && <p className="text-m-fg2">{s.noTurbidity}</p>}
        <ul className="space-y-1">
          {turbidity.samples.map((sample) => (
            <li
              key={`${sample.siteId}-${sample.time}-${sample.rawText}`}
              data-testid="turbidity-sample"
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"
            >
              <span className="text-m-fg2">
                {s.observed}
                <br />
                <span className="font-mono text-m-fg">
                  {sample.time ?? reasonText(s, "missing_time")}
                </span>
              </span>
              <Measured sample={sample} lang={lang} s={s} reasons={s.gaugeReasons} />
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-fieldkit">
        <h4 className="font-medium">{s.fieldkit}</h4>
        {!covered && <p className="text-m-fg2">{s.fieldkitOutside}</p>}
        {covered && !field.data && !field.error && (
          <SourceLine text={s.loading} testId="plume-field-status" />
        )}
        {field.error && (
          <SourceLine
            text={sourceErrorText(field.error, lang)}
            retryLabel={s.retry}
            onRetry={field.retry}
            testId="plume-field-status"
          />
        )}
        {field.data && (
          <p className="text-m-fg2">
            {field.data.name} · {s.fieldkitDepth}:{" "}
            {formatPlumeDisplay(lang, field.data.depth?.value) == null ? (
              s.fieldkitNone
            ) : (
              <span className="font-mono text-m-fg">
                {s.measured} {formatPlumeDisplay(lang, field.data.depth.value)}{" "}
                {field.data.depth.unit ?? ""}
              </span>
            )}
            {field.data.depth?.observedAt ? ` · ${field.data.depth.observedAt}` : ""}
          </p>
        )}
      </div>

      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="plume-hydroshare">
        <h4 className="font-medium">{s.hydroshare}</h4>
        {hydro.error && (
          <SourceLine
            text={sourceErrorText(hydro.error, lang)}
            retryLabel={s.retry}
            onRetry={hydro.retry}
            testId="plume-hydro-status"
          />
        )}
        {!hydro.data && !hydro.error && <SourceLine text={s.loading} testId="plume-hydro-status" />}
        {hydro.data && (
          <p className="text-m-fg2">
            {s.hydroCounts(hydro.data.coverageTotal ?? 0, hydro.data.regionalTotal ?? 0)}
          </p>
        )}
      </div>

      {analysis && (
        <div className="space-y-2 border-t border-m-line-soft pt-2" data-testid="plume-model">
          <p data-testid="plume-p90">
            <span className="text-m-fg3">
              {s.derived} · {s.p90}
            </span>
            <br />
            {analysis.dischargeP90.p90 == null ? (
              reasonText(s, analysis.dischargeP90.reason)
            ) : (
              <span className="font-mono">
                {formatPlumeDisplay(lang, analysis.dischargeP90.p90) ??
                  reasonText(s, analysis.dischargeP90.reason)}{" "}
                · n={analysis.dischargeP90.n}
              </span>
            )}
          </p>
          <div data-testid="plume-floods">
            <p className="text-m-fg3">
              {s.derived} · {s.floodPeaks}
            </p>
            {analysis.floods.length === 0 ? (
              <p>
                {analysis.dischargeP90.p90 == null
                  ? reasonText(s, analysis.dischargeP90.reason)
                  : s.noFlood}
              </p>
            ) : (
              <ul>
                {analysis.floods.map((event) => (
                  <li key={event.peakTime} className="font-mono">
                    {event.peakTime} · {formatPlumeDisplay(lang, event.peakValue) ?? s.unavailable}{" "}
                    · n={event.n}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <AnomalyBlock
            title={s.chlorophyll}
            window={analysis.chlorophyll}
            now={now}
            s={s}
            lang={lang}
            testId="plume-chl-anomaly"
          />
          <AnomalyBlock
            title={s.kd490}
            window={analysis.kd490}
            now={now}
            s={s}
            lang={lang}
            testId="plume-kd-anomaly"
          />
          <div>
            <p className="text-m-fg3">
              {s.derived} · {s.chlorophyll}
            </p>
            <CorrelationTable
              rows={analysis.correlations.chlorophyll}
              s={s}
              lang={lang}
              testId="correlation-chl"
            />
          </div>
          <div>
            <p className="text-m-fg3">
              {s.derived} · {s.kd490}
            </p>
            <CorrelationTable
              rows={analysis.correlations.kd490}
              s={s}
              lang={lang}
              testId="correlation-kd"
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-t border-m-line-soft pt-2">
        <Button
          variant="ghost"
          size="sm"
          className="text-m-fg text-xs h-8"
          data-testid="export-matlab"
          onClick={() =>
            download("plume_response.m", buildPlumeMatlabScript(exportHeader), "text/plain")
          }
        >
          <Download />
          {s.exportMatlab}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-m-fg text-xs h-8"
          data-testid="export-discharge"
          onClick={() => download("discharge.csv", plumeCsv(discharge.samples), "text/csv")}
        >
          <Download />
          {s.exportDischarge}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-m-fg text-xs h-8"
          data-testid="export-chlorophyll"
          onClick={() => download("chlorophyll.csv", plumeCsv(chlorophyll), "text/csv")}
        >
          <Download />
          {s.exportChlorophyll}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-m-fg text-xs h-8"
          data-testid="export-kd490"
          onClick={() => download("kd490.csv", plumeCsv(kd490), "text/csv")}
        >
          <Download />
          {s.exportKd490}
        </Button>
      </div>
      {coast.data?.fetchedAt && (
        <p className="text-m-fg3">
          {s.fetched}: {coast.data.fetchedAt} UTC
        </p>
      )}
    </section>
  );
}

function AnomalyBlock({ title, window, now, s, lang, testId }) {
  return (
    <div data-testid={testId}>
      <p className="text-m-fg3">
        {s.derived} · {title} · {s.anomaly}
      </p>
      {window.reason ? (
        <p>{reasonText(s, window.reason)}</p>
      ) : (
        <p className="font-mono">
          {`${s.baseline}: ${formatPlumeDisplay(lang, window.baselineMean) ?? s.unavailable} · n=${window.baselineN}`}
        </p>
      )}
      <ul>
        {window.rows.map((row) => (
          <li key={row.time} className="font-mono">
            <PassTime time={row.time} now={now} lang={lang} s={s} /> ·{" "}
            {row.anomaly == null
              ? reasonText(s, row.reason)
              : `${s.anomaly} ${formatPlumeDisplay(lang, row.anomaly) ?? reasonText(s, row.reason)}`}
          </li>
        ))}
      </ul>
    </div>
  );
}
