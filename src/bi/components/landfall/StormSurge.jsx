import { useEffect, useMemo, useState } from "react";
import hurdatRaw from "@/data/hurdat2-subset.json";
import { fetchEtopoGrid } from "@/lib/tsunami-assets";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import {
  SHELF_ANCHORS,
  defaultStormId,
  m2FactToLedger,
  parseHurdatSubset,
  regionForPlace,
  runStormSurge,
  stormChoices,
} from "@/lib/storm-surge";
import { m2Copy } from "../../i18n/landfall/m2";
import { parseDraftNumber } from "../../lib/useDraftNumber";
import { SourceLine } from "../../lib/SourceLine";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../../lib/sourceLoad";

const HURDAT = parseHurdatSubset(hurdatRaw);
const TAG_KEY = { measured: "tagMeasured", derived: "tagDerived", absent: "tagAbsent" };

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function formatValue(lang, fact) {
  if (fact.value == null) return "—";
  if (typeof fact.value === "number") {
    return new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 3 }).format(
      fact.value,
    );
  }
  return String(fact.value);
}

export default function StormSurge({ place, lang }) {
  const copy = m2Copy(lang);
  const ledger = useLandfallLedgerOptional();
  const located = regionForPlace(place.lat, place.lon);
  const [region, setRegion] = useState(located ?? "pr-usvi");
  const anchor = SHELF_ANCHORS[region];
  const storms = useMemo(() => stormChoices(HURDAT, anchor), [anchor]);
  const [stormId, setStormId] = useState(() =>
    defaultStormId(HURDAT, SHELF_ANCHORS[located ?? "pr-usvi"]),
  );
  const [offset, setOffset] = useState(0);
  const [category, setCategory] = useState("historical");
  const [customDp, setCustomDp] = useState("");
  const [gridState, setGridState] = useState({ status: "loading", grid: null });
  const [gridAttempt, setGridAttempt] = useState(0);
  const [nhc, setNhc] = useState({ status: "loading", data: null });
  const [nhcAttempt, setNhcAttempt] = useState(0);

  useEffect(() => {
    if (located) setRegion(located);
  }, [located]);
  useEffect(() => {
    setStormId(defaultStormId(HURDAT, anchor));
  }, [anchor]);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    let live = true;
    setGridState({ status: "loading", grid: null });
    fetchEtopoGrid((url, init) => fetch(url, init), region, bounded.signal)
      .then((grid) => {
        if (live) setGridState({ status: "ok", grid });
      })
      .catch(() => {
        if (live && !controller.signal.aborted) setGridState({ status: "error", grid: null });
      })
      .finally(() => bounded.clear());
    return () => {
      live = false;
      controller.abort();
      bounded.clear();
    };
  }, [region, gridAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    let live = true;
    setNhc({ status: "loading", data: null });
    fetch("/api/nhc?product=current-storms", { signal: bounded.signal })
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error(String(response.status))),
      )
      .then((data) => {
        if (live) setNhc({ status: "ok", data });
      })
      .catch(() => {
        if (live && !controller.signal.aborted) setNhc({ status: "error", data: null });
      })
      .finally(() => bounded.clear());
    return () => {
      live = false;
      controller.abort();
      bounded.clear();
    };
  }, [nhcAttempt]);

  const scenario = useMemo(() => {
    if (!gridState.grid) return null;
    const storm = storms.find((item) => item.id === stormId) ?? storms[0];
    if (!storm) return null;
    const whatIf = { trackOffsetKm: Number(offset) || 0 };
    if (category !== "historical") whatIf.category = category;
    const delta = parseDraftNumber(customDp);
    if (customDp.trim() !== "" && Number.isFinite(delta)) whatIf.deltaPHpa = delta;
    return runStormSurge({
      storm,
      sourceUrl: HURDAT.sourceUrl,
      grid: gridState.grid,
      anchor,
      whatIf,
      place: { lat: place.lat, lon: place.lon },
    });
  }, [gridState.grid, storms, stormId, offset, category, customDp, anchor, place.lat, place.lon]);

  const upsertFact = ledger?.upsertFact;
  const clearModule = ledger?.clearModule;
  useEffect(() => {
    if (!scenario || !upsertFact || !clearModule) return;
    clearModule("storm-surge");
    for (const fact of scenario.facts) upsertFact(m2FactToLedger(fact));
  }, [scenario, upsertFact, clearModule]);

  const storm = scenario?.storm ?? storms.find((item) => item.id === stormId) ?? storms[0];
  const depths = scenario?.transect.map((point) => point.depthM) ?? [];
  const depthMin = depths.length ? Math.min(...depths) : null;
  const depthMax = depths.length ? Math.max(...depths) : null;

  return (
    <div className="pt-2 space-y-3 text-xs text-m-fg" data-testid="storm-surge-panel">
      <p
        className="border border-amberx/40 bg-amberx/10 rounded p-2 leading-5"
        role="note"
        data-testid="storm-surge-disclaimer"
      >
        {copy.disclaimer}
      </p>

      <section className="space-y-1" data-testid="storm-surge-nhc">
        <h4 className="text-sm font-medium">{copy.liveTitle}</h4>
        {nhc.status === "loading" && <p className="text-m-fg2">{copy.liveLoading}</p>}
        {nhc.status === "error" && (
          <p className="text-m-fg2">
            {copy.liveError}{" "}
            <button
              type="button"
              className="underline"
              onClick={() => setNhcAttempt((value) => value + 1)}
            >
              {copy.liveRetry}
            </button>
          </p>
        )}
        {nhc.status === "ok" && (
          <>
            {nhc.data?.cache?.stale && <p className="text-amberx">{copy.liveStale}</p>}
            {(nhc.data?.storms ?? []).length === 0 && (
              <p className="text-m-fg2">{copy.liveEmpty}</p>
            )}
            {(nhc.data?.storms ?? []).map((item) => (
              <p key={item.id} data-testid={`nhc-storm-${item.id}`}>
                <span className="font-medium">{item.name ?? item.id}</span>
                {item.classification ? ` · ${item.classification}` : ""}
                {` · ${copy.liveIntensity} ${item.intensityKt ?? copy.liveNone}`}
                {item.pressureHpa != null ? ` · ${copy.livePressure} ${item.pressureHpa} hPa` : ""}
                {(item.missing ?? []).length > 0 && (
                  <span className="text-m-fg2">
                    {" "}
                    · {copy.liveMissing}:{" "}
                    {item.missing.map((entry) => `${entry.field} (${entry.reason})`).join(", ")}
                  </span>
                )}
              </p>
            ))}
          </>
        )}
      </section>

      <section className="space-y-2" data-testid="storm-surge-controls">
        <h4 className="text-sm font-medium">{copy.hindcast}</h4>
        <p className="text-m-fg2 leading-5">{located ? copy.shelfLocked : copy.shelfOutside}</p>
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label={copy.shelf}
          data-testid="storm-surge-regions"
        >
          {[
            ["pr-usvi", copy.shelfPr],
            ["ny-bight", copy.shelfNy],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={region === id}
              disabled={Boolean(located) && id !== located}
              className={`px-2 py-1 rounded border min-h-8 ${region === id ? "border-m-accent-fg bg-m-selected" : "border-m-line-soft text-m-fg2"}`}
              onClick={() => {
                if (!located) setRegion(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="block text-m-fg2">
          {copy.storm}
          <select
            className="mt-1 w-full bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
            value={storm?.id ?? ""}
            aria-label={copy.storm}
            onChange={(event) => setStormId(event.target.value)}
          >
            {storms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name.trim()} {item.year}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-m-fg2">
          {copy.offset} · {offset} km
          <input
            className="mt-1 w-full"
            type="range"
            min={-200}
            max={200}
            step={5}
            value={offset}
            aria-label={copy.offset}
            onChange={(event) => setOffset(Number(event.target.value))}
          />
        </label>
        <p className="text-m-fg2">{copy.offsetHint}</p>
        <label className="block text-m-fg2">
          {copy.category}
          <select
            className="mt-1 w-full bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
            value={category}
            aria-label={copy.category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="historical">{copy.historical}</option>
            <option value="TS">{copy.catTS}</option>
            <option value="1">{copy.cat1}</option>
            <option value="2">{copy.cat2}</option>
            <option value="3">{copy.cat3}</option>
            <option value="4">{copy.cat4}</option>
            <option value="5">{copy.cat5}</option>
          </select>
        </label>
        <label className="block text-m-fg2">
          {copy.customDp}
          <input
            className="mt-1 w-full bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
            inputMode="decimal"
            value={customDp}
            aria-label={copy.customDp}
            onChange={(event) => setCustomDp(event.target.value)}
          />
        </label>
        <p className="text-m-fg2">{copy.customDpHint}</p>
      </section>

      {gridState.status === "loading" || gridState.status === "error" ? (
        <SourceLine
          text={gridState.status === "error" ? copy.gridError : copy.loadingShelf}
          retryLabel={copy.liveRetry}
          onRetry={
            gridState.status === "error" ? () => setGridAttempt((value) => value + 1) : undefined
          }
          testId="storm-grid-status"
        />
      ) : null}

      {scenario && (
        <>
          <section className="space-y-2" data-testid="storm-surge-facts">
            <h4 className="text-sm font-medium">{copy.results}</h4>
            {scenario.facts.map((fact) => (
              <article
                key={fact.factId}
                className="border-b border-m-line-soft pb-2"
                data-testid={`m2-${fact.factId}`}
                data-tag={fact.tag}
              >
                <p className="flex justify-between gap-2">
                  <span>{lang === "fr" ? fact.labelFr : fact.labelEn}</span>
                  <span className="font-mono text-right">
                    {formatValue(lang, fact)}
                    {fact.unit ? ` ${fact.unit}` : ""}
                  </span>
                </p>
                <p className="text-m-fg2">
                  <span className="uppercase tracking-wide text-[10px]">
                    {copy[TAG_KEY[fact.tag]]}
                  </span>
                  {fact.uncertainty != null && Number.isFinite(fact.uncertainty)
                    ? ` · ${copy.uncertainty} ± ${formatValue(lang, { value: fact.uncertainty })}`
                    : ""}
                </p>
                <p className="text-m-fg2 leading-5">
                  {lang === "fr" ? fact.provenanceFr : fact.provenanceEn}
                </p>
                {fact.assumptionEn && (
                  <p className="text-m-fg2 leading-5">
                    {copy.assumption}: {lang === "fr" ? fact.assumptionFr : fact.assumptionEn}
                  </p>
                )}
                {fact.reasonEn && (
                  <p className="text-m-fg2 leading-5">
                    {copy.reason}: {lang === "fr" ? fact.reasonFr : fact.reasonEn}
                  </p>
                )}
              </article>
            ))}
          </section>

          {scenario.profile.length > 0 && (
            <section data-testid="storm-surge-profile">
              <h4 className="text-sm font-medium mb-1">{copy.profile}</h4>
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className="font-medium">{copy.radius}</th>
                    <th className="font-medium">{copy.wind}</th>
                  </tr>
                </thead>
                <tbody>
                  {scenario.profile.map((sample) => (
                    <tr key={`${sample.rKm}-${sample.windMs}`}>
                      <td className="font-mono">{formatValue(lang, { value: sample.rKm })} km</td>
                      <td className="font-mono">
                        {formatValue(lang, { value: sample.windMs })} m/s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <p className="text-m-fg2" data-testid="storm-surge-transect">
            {copy.transect}: {scenario.transect.length} {copy.cells}
            {depthMin != null
              ? ` · ${copy.depthRange} ${formatValue(lang, { value: depthMin })}–${formatValue(lang, { value: depthMax })} m`
              : ""}
          </p>

          <section className="flex flex-wrap gap-2" data-testid="storm-surge-exports">
            <h4 className="w-full text-sm font-medium">{copy.exports}</h4>
            <button
              type="button"
              className="border border-m-line rounded px-2 py-1 min-h-8"
              onClick={() => download("holland_surge.m", scenario.matlab, "text/plain")}
            >
              {copy.exportMatlab}
            </button>
            <button
              type="button"
              className="border border-m-line rounded px-2 py-1 min-h-8"
              onClick={() =>
                download(`${storm.id}-hurdat2-track.csv`, scenario.trackCsv, "text/csv")
              }
            >
              {copy.exportTrack}
            </button>
            <button
              type="button"
              className="border border-m-line rounded px-2 py-1 min-h-8"
              onClick={() =>
                download(`${anchor.id}-etopo-transect.csv`, scenario.transectCsv, "text/csv")
              }
            >
              {copy.exportTransect}
            </button>
          </section>
        </>
      )}

      <p className="text-m-fg2 leading-5">{copy.sources}</p>
    </div>
  );
}
