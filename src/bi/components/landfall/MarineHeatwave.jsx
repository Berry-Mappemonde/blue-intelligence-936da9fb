import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import {
  buildCrwCsv,
  buildM3Analysis,
  buildMhwDhwMatlab,
  DHW_DISPLAY_THRESHOLDS,
  formatM3Number,
  HOTSPOT_DISPLAY_THRESHOLDS,
  m3FactToLedger,
  M3_FACT_IDS,
} from "@/lib/marine-heatwave";
import { M3_I18N } from "../../i18n/landfall/m3";
import { sourceErrorText } from "../../lib/sourceErrorText";
import { withDeadline } from "../../lib/sourceLoad";

const HOBDAY_GUARD_MS = 12_000;

const ALERT_KEY = {
  "alert-level-5": "alertLevel5",
  "alert-level-4": "alertLevel4",
  "alert-level-3": "alertLevel3",
  "alert-level-2": "alertLevel2",
  "alert-level-1": "alertLevel1",
  "bleaching-warning": "warning",
  "bleaching-watch": "watch",
  "no-stress": "noStress",
};
const MPA_LEVELS = new Set([
  "alert-level-1",
  "alert-level-2",
  "alert-level-3",
  "alert-level-4",
  "alert-level-5",
]);
const CATEGORY_KEY = { 1: "moderate", 2: "strong", 3: "severe", 4: "extreme" };

function startHobday(input, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Hobday timed out", "TimeoutError"));
      return;
    }
    let worker;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => {
      worker?.terminate();
      finish(reject, new DOMException("Hobday timed out", "TimeoutError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const local = () => {
      try {
        finish(resolve, buildM3Analysis(input));
      } catch (error) {
        finish(reject, error);
      }
    };
    if (typeof Worker === "undefined") {
      setTimeout(local, 0);
      return;
    }
    try {
      worker = new Worker(new URL("../../workers/hobday.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) finish(resolve, event.data.result);
        else local();
      };
      worker.onerror = () => {
        worker.terminate();
        local();
      };
      worker.postMessage(input);
    } catch {
      setTimeout(local, 0);
    }
  });
}

function factValue(analysis, factId) {
  return analysis?.facts?.find((fact) => fact.factId === factId) ?? null;
}

function showValue(fact, copy, lang, thresholds) {
  if (!fact || fact.value === null || fact.value === undefined || fact.kind === "absent")
    return copy.absent;
  const shown =
    typeof fact.value === "number"
      ? formatM3Number(fact.value, lang, thresholds)
      : String(fact.value);
  // Display-only unit translation; facts and exports keep "°C-weeks".
  const unit = fact.unit === "°C-weeks" ? copy.unitCWeeks : fact.unit;
  return unit ? `${shown} ${unit}` : shown;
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

export default function MarineHeatwave({ place, lang = "en" }) {
  const copy = M3_I18N[lang === "fr" ? "fr" : "en"];
  const ledger = useLandfallLedgerOptional();
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;
  const [status, setStatus] = useState("loading");
  const [reason, setReason] = useState(null);
  const [rows, setRows] = useState([]);
  const [body, setBody] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const published = useRef("");

  useEffect(() => {
    if (!ledgerRef.current) return undefined;
    if (!analysis) {
      if (published.current) {
        published.current = "";
        queueMicrotask(() => ledgerRef.current?.clearModule("mhw"));
      }
      return undefined;
    }
    const signature = analysis.facts
      .map((fact) => `${fact.factId}:${String(fact.value)}:${fact.kind}`)
      .join("|");
    if (signature === published.current) return undefined;
    published.current = signature;
    const facts = analysis.facts.map(m3FactToLedger);
    queueMicrotask(() => {
      const api = ledgerRef.current;
      if (!api) return;
      api.clearModule("mhw");
      for (const fact of facts) api.upsertFact(fact);
    });
    return undefined;
  }, [analysis, place?.id, place?.type]);

  const lat = place?.lat;
  const lon = place?.lon;
  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, HOBDAY_GUARD_MS);
    setStatus("loading");
    setAnalysis(null);
    setRows([]);
    setBody(null);
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    fetch(`/api/crw?${params}`, {
      signal: bounded.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error?.code ?? "UPSTREAM_OUTAGE");
        return payload;
      })
      .then(async (payload) => {
        if (controller.signal.aborted) return;
        if (!payload.available) {
          setReason(payload.reason ?? "outside-coverage");
          setStatus("outside");
          return;
        }
        const input = {
          stationId: payload.station?.id ?? null,
          rows: Array.isArray(payload.series) ? payload.series : [],
          coralTemp: payload.coralTemp ?? null,
          mmm: payload.metadata?.mmm ?? null,
          fetchedAt: payload.fetchedAt ?? null,
          available: true,
          reason: null,
        };
        const next = await startHobday(input, bounded.signal);
        if (controller.signal.aborted) return;
        setRows(input.rows);
        setBody(payload);
        setAnalysis(next);
        setStatus("ok");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setReason(
          bounded.signal.aborted
            ? "TIMEOUT"
            : error instanceof Error
              ? error.message
              : "UPSTREAM_OUTAGE",
        );
        setStatus("error");
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [lat, lon, attempt]);

  const dhw = factValue(analysis, M3_FACT_IDS.dhw);
  const recomputed = factValue(analysis, M3_FACT_IDS.dhwRecomputed);
  const alert = factValue(analysis, M3_FACT_IDS.alert);
  const category = factValue(analysis, M3_FACT_IDS.mhwCategory);
  const duration = factValue(analysis, M3_FACT_IDS.mhwDuration);
  const hotspot = factValue(analysis, M3_FACT_IDS.hotspot);
  const sst = factValue(analysis, M3_FACT_IDS.sst);
  const coral = factValue(analysis, M3_FACT_IDS.coralTemp);
  // Published BAA comes from the same latest row as the published DHW (analysis.dhw).
  const baa = analysis?.dhw?.publishedBaa ?? null;
  const baaLevel = analysis?.dhw?.publishedBaaLevel ?? null;
  const baaLabel =
    baa === null
      ? copy.absent
      : `${baaLevel ? copy[ALERT_KEY[baaLevel]] : copy.baaUndocumented} (${copy.baaCode} ${baa})`;
  const alertId = typeof alert?.value === "string" ? alert.value : null;
  const alertLabel = alertId && ALERT_KEY[alertId] ? copy[ALERT_KEY[alertId]] : copy.absent;
  const alertSource = analysis?.dhw?.alertSource ?? null;
  const alertHeading =
    alertSource === "published"
      ? copy.alertFromPublished
      : alertSource === "hotspot"
        ? copy.alertFromHotspot
        : copy.alert;
  const levelsDiffer = alertId !== null && baaLevel !== null && alertId !== baaLevel;
  const categoryLabel =
    typeof category?.value === "number" && CATEGORY_KEY[category.value]
      ? copy[CATEGORY_KEY[category.value]]
      : null;
  const showMpa = MPA_LEVELS.has(alertId);

  function openMpa() {
    window.dispatchEvent(
      new CustomEvent("bi:mhw-mpa", {
        detail: {
          placeId: place?.id ?? null,
          placeType: place?.type ?? null,
          placeName: place?.name ?? null,
          stationId: body?.station?.id ?? null,
          dhw: typeof dhw?.value === "number" ? dhw.value : null,
          alert: alertId,
        },
      }),
    );
  }

  return (
    <section
      className="pt-2 space-y-2 text-xs"
      data-testid="place-section-mhw"
      data-state={status}
      aria-live="polite"
    >
      <div data-testid="mhw-panel">
        <p data-testid="mhw-scientific-limit">{copy.scientificLimit}</p>
        {status === "loading" ? <p>{copy.loading}</p> : null}
        {status === "error" ? (
          <p role="alert">
            {copy.unavailable}
            {reason ? ` ${sourceErrorText(reason, lang)}` : ""}{" "}
            <Button
              variant="ghost"
              className="text-m-fg text-xs"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {copy.retry}
            </Button>
          </p>
        ) : null}
        {status === "outside" ? <p>{copy.outside}</p> : null}
        {status === "ok" ? (
          <>
            <p>
              <span className="text-m-fg2">{copy.station}</span> ·{" "}
              {body?.station?.name ?? copy.absent}
            </p>
            <p>
              <span className="text-m-fg2">{copy.observation}</span> ·{" "}
              <span className="font-mono">
                {body?.series?.length
                  ? body.series[body.series.length - 1].date
                  : (analysis?.dhw?.date ?? copy.absent)}
              </span>
            </p>
            <p data-testid="mhw-dhw">
              <span className="text-m-fg2">{copy.dhwPublished}</span> ·{" "}
              <span className="font-mono">
                {showValue(dhw, copy, lang, DHW_DISPLAY_THRESHOLDS)}
              </span>
            </p>
            <p>
              <span className="text-m-fg2">{copy.dhwRecomputed}</span> ·{" "}
              <span className="font-mono">
                {showValue(recomputed, copy, lang, DHW_DISPLAY_THRESHOLDS)}
              </span>
            </p>
            <p>
              <span className="text-m-fg2">{copy.hotspot}</span> ·{" "}
              <span className="font-mono">
                {showValue(hotspot, copy, lang, HOTSPOT_DISPLAY_THRESHOLDS)}
              </span>
            </p>
            <p>
              <span className="text-m-fg2">{copy.sst}</span> ·{" "}
              <span className="font-mono">{showValue(sst, copy, lang)}</span>
            </p>
            <p>
              <span className="text-m-fg2">{copy.coralTemp}</span> ·{" "}
              <span className="font-mono">{showValue(coral, copy, lang)}</span>
            </p>
            <p className="text-m-fg2">{copy.coralTempNote}</p>
            <p data-testid="mhw-alert-published">
              <span className="text-m-fg2">{copy.baaPublished}</span> · {baaLabel}
            </p>
            <p data-testid="mhw-alert">
              <span className="text-m-fg2">{alertHeading}</span> · {alertLabel}
            </p>
            {levelsDiffer ? (
              <p className="text-m-fg2" data-testid="mhw-alert-differs">
                {copy.alertDiffers}
              </p>
            ) : null}
            <p>
              <span className="text-m-fg2">{copy.category}</span> ·{" "}
              {categoryLabel ? `${categoryLabel} (${category.value})` : copy.noEvent}
              {duration?.value != null
                ? ` · ${copy.duration} ${duration.value} ${duration.unit ?? ""}`
                : ""}
            </p>
            <p>
              {place?.type === "mpa" ? copy.mpaNamed : copy.mpa}
              {place?.type === "mpa" && place?.name ? ` ${place.name}` : ""}
            </p>
            {showMpa ? (
              <Button
                type="button"
                variant="ghost"
                className="text-m-fg text-xs"
                data-testid="mhw-mpa-link"
                onClick={openMpa}
              >
                {copy.showMpa}
              </Button>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                className="text-m-fg text-xs"
                onClick={() => download("mhw_dhw.m", buildMhwDhwMatlab(rows), "text/plain")}
              >
                {copy.exportMatlab}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="text-m-fg text-xs"
                onClick={() => download("crw.csv", buildCrwCsv(rows), "text/csv")}
              >
                {copy.exportCsv}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
