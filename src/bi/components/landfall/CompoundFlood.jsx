import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldkitRelayPath } from "@/lib/ai-brief-ledger";
import {
  M1_HORIZON_YEARS,
  M1_SCENARIOS,
  ar6Slice,
  buildCompoundFloodCsv,
  buildCompoundFloodMatlab,
  buildM1Facts,
  fitGevMle,
  m1FactToLedger,
  m1InputFromBundle,
  readCoopsBundle,
} from "@/lib/compound-flood";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { noteModuleScope, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import { mapObservation, waterBbox } from "@/lib/usgs-water";
import { M1_STRINGS } from "../../i18n/landfall/m1";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../../lib/sourceLoad";
import { formatDegrees } from "../../lib/formatDegrees";

function formatValue(value, lang) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat(lang, { maximumFractionDigits: 3 }).format(value);
  }
  if (typeof value === "string" && value) return value;
  return "—";
}

function fitAnnualMaxima(annualMaxima) {
  return new Promise((resolve) => {
    const local = () => resolve(fitGevMle(annualMaxima));
    if (typeof Worker === "undefined") {
      setTimeout(local, 0);
      return;
    }
    try {
      const worker = new Worker(new URL("../../workers/gev.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        resolve(event.data?.result ?? fitGevMle(annualMaxima));
      };
      worker.onerror = () => {
        worker.terminate();
        local();
      };
      worker.postMessage({ annualMaxima });
    } catch {
      setTimeout(local, 0);
    }
  });
}

async function loadGnss(place, signal) {
  const query = `lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`;
  const listed = await fetch(`/api/gnss-relay?${query}`, { signal });
  if (!listed.ok) return null;
  const sites = await listed.json();
  const ids = Array.isArray(sites?.sites)
    ? sites.sites
        .map((site) => site?.id)
        .filter((id) => typeof id === "string")
        .slice(0, 3)
    : [];
  for (const id of ids) {
    const response = await fetch(`/api/gnss-relay?site=${encodeURIComponent(id)}&${query}`, {
      signal,
    });
    if (!response.ok) continue;
    const body = await response.json();
    const rate = body?.velocity?.mmPerYr;
    const sigma = body?.velocity?.sigmaMmPerYr;
    if (typeof rate === "number" && Number.isFinite(rate)) {
      return {
        vUpMmPerYr: rate,
        sigmaMmPerYr: typeof sigma === "number" && Number.isFinite(sigma) ? sigma : null,
      };
    }
  }
  return { vUpMmPerYr: null, sigmaMmPerYr: null };
}

async function loadUsgs(place, signal) {
  const params = new URLSearchParams({
    collection: "latest-continuous",
    bbox: waterBbox(place.lat, place.lon).join(","),
    limit: "100",
    pages: "1",
    parameter_code: "62620,00065",
  });
  const response = await fetch(`/api/usgs-proxy?${params}`, { signal });
  if (!response.ok) return { available: false, parameter: null, valueM: null, unit: null };
  const body = await response.json();
  const fetchedAt = typeof body?.fetchedAt === "string" ? body.fetchedAt : new Date().toISOString();
  const features = Array.isArray(body?.features) ? body.features : [];
  const observations = features
    .map((feature) => mapObservation(feature, fetchedAt))
    .filter(Boolean);
  const chosen =
    observations.find(
      (item) => item.parameter === "62620" && item.value != null && item.unit === "m",
    ) ??
    observations.find(
      (item) => item.parameter === "00065" && item.value != null && item.unit === "m",
    ) ??
    null;
  return {
    available: true,
    parameter: chosen?.parameter ?? null,
    valueM: chosen?.value ?? null,
    unit: chosen?.unit ?? null,
  };
}

async function loadFloodNet(place, preset, signal) {
  const path = fieldkitRelayPath(place, preset);
  if (!path) return { covered: false, depthM: null, unit: null };
  const response = await fetch(path, { signal });
  if (!response.ok) return { covered: true, depthM: null, unit: null };
  const body = await response.json();
  const depth = body?.depth;
  return {
    covered: true,
    depthM: typeof depth?.value === "number" && Number.isFinite(depth.value) ? depth.value : null,
    unit: typeof depth?.unit === "string" ? depth.unit : null,
  };
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function CompoundFlood({
  place,
  preset = "world",
  lang = "en",
  annualMaxima = null,
}) {
  const s = M1_STRINGS[lang] ?? M1_STRINGS.en;
  const ledger = useLandfallLedgerOptional();
  const [revision, setRevision] = useState(0);
  const [load, setLoad] = useState({
    status: "loading",
    bundle: null,
    gnss: null,
    usgs: null,
    floodnet: null,
    gev: null,
  });

  const lat = place.lat;
  const lon = place.lon;
  useEffect(() => {
    const point = { lat, lon };
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setLoad({ status: "loading", bundle: null, gnss: null, usgs: null, floodnet: null, gev: null });
    const series = Array.isArray(annualMaxima)
      ? annualMaxima.filter((value) => typeof value === "number")
      : null;
    Promise.all([
      fetch(`/api/coops?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, {
        signal: bounded.signal,
      })
        .then(async (response) => (response.ok ? response.json() : null))
        .catch(() => null),
      loadGnss(point, bounded.signal).catch(() => null),
      loadUsgs(point, bounded.signal).catch(() => ({
        available: false,
        parameter: null,
        valueM: null,
        unit: null,
      })),
      loadFloodNet(point, preset, bounded.signal).catch(() => ({
        covered: false,
        depthM: null,
        unit: null,
      })),
      series ? fitAnnualMaxima(series) : Promise.resolve(null),
    ])
      .then(([coopsBody, gnss, usgs, floodnet, gev]) => {
        if (controller.signal.aborted) return;
        setLoad({ status: "ready", bundle: readCoopsBundle(coopsBody), gnss, usgs, floodnet, gev });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setLoad({
            status: "ready",
            bundle: null,
            gnss: null,
            usgs: null,
            floodnet: null,
            gev: null,
          });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [lat, lon, preset, revision, annualMaxima]);

  const facts = useMemo(
    () =>
      load.status === "ready"
        ? buildM1Facts({
            coops: m1InputFromBundle(load.bundle),
            gnss: load.gnss,
            usgs: load.usgs,
            floodnet: load.floodnet,
            gev: load.gev,
          })
        : [],
    [load],
  );

  const clearModule = ledger?.clearModule;
  const upsertFact = ledger?.upsertFact;
  useEffect(() => {
    if (!clearModule || !upsertFact || load.status !== "ready") return;
    clearModule("m1");
    for (const entry of facts) upsertFact(m1FactToLedger(entry));
  }, [clearModule, upsertFact, load.status, facts]);

  const scope = placeCsvScope(place);
  const previousScope = useRef("");
  useEffect(() => {
    noteModuleScope(previousScope, scope, "m1");
    if (!scope || load.status !== "ready") return;
    const csv = buildCompoundFloodCsv(facts);
    setPlaceModuleCsv(scope, "m1", csvHasMeasurements(csv) ? csv : null);
  }, [scope, load.status, facts]);

  const tagLabel = (tag) =>
    tag === "measured" ? s.tagMeasured : tag === "derived" ? s.tagDerived : s.tagAbsent;

  function exportMatlab() {
    const stationId = load.bundle?.station?.id ?? null;
    const projections = [];
    if (stationId) {
      for (const scenario of M1_SCENARIOS) {
        for (const year of M1_HORIZON_YEARS) {
          const slice = ar6Slice(stationId, scenario, year);
          if (slice)
            projections.push({
              scenario,
              year,
              medianM: slice.medianM,
              p17M: slice.p17M,
              p83M: slice.p83M,
            });
        }
      }
    }
    const gt = facts.find((entry) => entry.factId === "m1:gt");
    const vUp = facts.find((entry) => entry.factId === "m1:gnss-v-up");
    const script = buildCompoundFloodMatlab({
      placeName: place.name ?? "Place",
      generatedAt: new Date().toISOString(),
      annualMaximaM: Array.isArray(annualMaxima) ? annualMaxima : [],
      gtM: typeof gt?.value === "number" ? gt.value : null,
      vUpMmPerYr: typeof vUp?.value === "number" ? vUp.value : null,
      projections,
    });
    download("compound_flood.m", script, "text/plain");
  }

  return (
    <section className="pt-2 space-y-3 text-xs" data-testid="place-section-m1" aria-live="polite">
      <NotForNavigationBanner lang={lang} testId="m1-not-for-nav" emphasis />
      <p className="text-m-fg2">{s.formula}</p>
      <p className="text-m-fg2">{s.threshold}</p>
      <p className="text-m-fg2">{s.etopo}</p>
      {load.status === "loading" ? <p className="text-m-fg2">{s.loading}</p> : null}
      {load.status === "ready" && !load.bundle ? (
        <p role="alert" className="text-m-danger-fg">
          {s.unavailable}
        </p>
      ) : null}
      {load.bundle ? (
        <p className="font-mono text-m-fg2" data-testid="m1-sampled">
          {s.sampled}: {formatDegrees(load.bundle.sampled.lat)}°,{" "}
          {formatDegrees(load.bundle.sampled.lon)}°
          {load.bundle.station ? ` · ${s.station} ${load.bundle.station.id}` : ` · ${s.noStation}`}
        </p>
      ) : null}
      <div className="space-y-2">
        <h4 className="text-sm font-medium">{s.gevTitle}</h4>
        <p className="text-m-fg2">{s.gevRule}</p>
        {!annualMaxima ? <p className="text-m-fg2">{s.gevNoSeries}</p> : null}
      </div>
      <ul className="space-y-2">
        {facts.map((entry) => (
          <li
            key={entry.factId}
            data-testid={`m1-fact-${entry.factId}`}
            data-tag={entry.tag}
            className="border-t border-m-line-soft pt-2"
          >
            <div className="flex justify-between gap-2">
              <span>{lang === "fr" ? entry.labelFr : entry.labelEn}</span>
              <span className="font-mono text-right">
                {entry.tag === "absent"
                  ? s.tagAbsent
                  : `${formatValue(entry.value, lang)}${entry.unit ? ` ${entry.unit}` : ""}`}
              </span>
            </div>
            <p className="text-m-fg3">
              {tagLabel(entry.tag)}
              {entry.uncertainty != null
                ? ` · ${s.uncertainty} ${formatValue(entry.uncertainty, lang)}`
                : ""}
            </p>
            <p className="text-m-fg2">
              {s.provenance}: {lang === "fr" ? entry.provenanceFr : entry.provenanceEn}
            </p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" className="text-m-fg text-xs" onClick={exportMatlab}>
          {s.downloadMatlab}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-m-fg text-xs"
          onClick={() => download("compound_flood.csv", buildCompoundFloodCsv(facts), "text/csv")}
        >
          {s.downloadCsv}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-m-fg"
          onClick={() => setRevision((value) => value + 1)}
          aria-label={s.retry}
          title={s.retry}
        >
          <RefreshCw />
        </Button>
      </div>
    </section>
  );
}
