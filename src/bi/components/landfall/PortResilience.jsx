import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { M1_SCENARIOS, readCoopsBundle } from "@/lib/compound-flood";
import { demoVesselFromPreset } from "@/lib/demo-vessel";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { noteModuleScope, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import {
  M11_CARD_SCENARIO,
  buildM11Facts,
  buildPortAccessCsv,
  buildPortAccessMatlab,
  buildPortAccessUserInputJson,
  etaFromModuleFacts,
  hatForCoopsStation,
  m11FactToLedger,
  placeKindOf,
  portAccessCard,
  servicesForPlace,
} from "@/lib/port-resilience";
import { M11_STRINGS } from "../../i18n/landfall/m11";
import { formatDegrees } from "../../lib/formatDegrees";
import { useDraftNumber, withDecimalDot } from "../../lib/useDraftNumber";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../../lib/sourceLoad";

const SERVICE_LABEL = {
  berth: "serviceBerth",
  supply: "serviceSupply",
  tech: "serviceTech",
  shore: "serviceShore",
};

function formatValue(value, lang) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 3 }).format(
      value,
    );
  }
  if (typeof value === "string" && value) return value;
  return "—";
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function loadGnss(place, signal) {
  const query = `lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`;
  const listed = await fetch(`/api/gnss-relay?${query}`, { signal });
  if (!listed.ok) return { vUpMmPerYr: null, vUpSigmaMmPerYr: null };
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
    if (typeof rate === "number" && Number.isFinite(rate) && rate !== -999) {
      return {
        vUpMmPerYr: rate,
        vUpSigmaMmPerYr:
          typeof sigma === "number" && Number.isFinite(sigma) && sigma !== -999 ? sigma : null,
      };
    }
  }
  return { vUpMmPerYr: null, vUpSigmaMmPerYr: null };
}

async function loadCollection(place, signal) {
  const placeKind = placeKindOf(place.type);
  if (placeKind === "other")
    return { collectionState: "not_applicable", match: servicesForPlace(place, null) };
  const url =
    placeKind === "port"
      ? "/api/poe/ports"
      : `/api/marinas?${new URLSearchParams({ q: String(place.id ?? ""), limit: "5" })}`;
  const response = await fetch(url, { signal });
  if (!response.ok) return { collectionState: "unavailable", match: servicesForPlace(place, null) };
  const body = await response.json();
  return { collectionState: "ok", match: servicesForPlace(place, body) };
}

export default function PortResilience({ place, preset = "world", lang = "en" }) {
  const s = M11_STRINGS[lang] ?? M11_STRINGS.en;
  const ledger = useLandfallLedgerOptional();
  const [revision, setRevision] = useState(0);
  const [zQuay, setZQuay] = useState("");
  const [datum, setDatum] = useState("");
  const [scenario, setScenario] = useState(M11_CARD_SCENARIO);
  const [vesselOn, setVesselOn] = useState(false);
  const draftM = useDraftNumber("");
  const safetyMarginM = useDraftNumber("");
  const chartSoundingM = useDraftNumber("");
  const dockHeightAboveMllwM = useDraftNumber("");
  const resetDraft = draftM.reset;
  const resetMargin = safetyMarginM.reset;
  const resetSounding = chartSoundingM.reset;
  const resetDock = dockHeightAboveMllwM.reset;
  const vessel = useMemo(() => {
    if (!vesselOn) return null;
    return {
      draftM: draftM.value,
      safetyMarginM: safetyMarginM.value,
      chartSoundingM: chartSoundingM.value,
      dockHeightAboveMllwM: dockHeightAboveMllwM.value,
    };
  }, [
    vesselOn,
    draftM.value,
    safetyMarginM.value,
    chartSoundingM.value,
    dockHeightAboveMllwM.value,
  ]);
  const zQuayRaw = withDecimalDot(zQuay);
  const [remote, setRemote] = useState({
    status: "loading",
    stationId: null,
    sampled: null,
    relayReached: false,
    hat: hatForCoopsStation(null, false),
    vUpMmPerYr: null,
    vUpSigmaMmPerYr: null,
    services: [],
    placeMatched: false,
    collectionState: "not_applicable",
    matchedName: null,
  });

  useEffect(() => {
    setZQuay("");
    setDatum("");
    setVesselOn(false);
    resetDraft("");
    resetMargin("");
    resetSounding("");
    resetDock("");
  }, [place.id, place.type, resetDraft, resetMargin, resetSounding, resetDock]);

  const placeId = place.id;
  const placeLat = place.lat;
  const placeLon = place.lon;
  const placeType = place.type;
  useEffect(() => {
    const point = { id: placeId, lat: placeLat, lon: placeLon, type: placeType };
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    let live = true;
    setRemote((prev) => ({ ...prev, status: "loading" }));
    Promise.all([
      fetch(`/api/coops?lat=${encodeURIComponent(placeLat)}&lon=${encodeURIComponent(placeLon)}`, {
        signal: bounded.signal,
      })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
      loadGnss(point, bounded.signal).catch(() => ({ vUpMmPerYr: null, vUpSigmaMmPerYr: null })),
      loadCollection(point, bounded.signal).catch(() => ({
        collectionState: "unavailable",
        match: servicesForPlace(point, null),
      })),
    ]).then(([coopsBody, gnss, collection]) => {
      if (!live) return;
      const bundle = readCoopsBundle(coopsBody);
      const relayReached = bundle != null;
      const stationId = bundle?.station?.id ?? null;
      setRemote({
        status: "ready",
        stationId,
        sampled: bundle?.sampled ?? null,
        relayReached,
        hat: hatForCoopsStation(stationId, relayReached),
        vUpMmPerYr: gnss?.vUpMmPerYr ?? null,
        vUpSigmaMmPerYr: gnss?.vUpSigmaMmPerYr ?? null,
        services: collection.match?.services ?? [],
        placeMatched: collection.match?.matched ?? false,
        collectionState: collection.collectionState,
        matchedName: collection.match?.name ?? null,
      });
    });
    return () => {
      live = false;
      controller.abort();
      bounded.clear();
    };
  }, [placeId, placeLat, placeLon, placeType, revision]);

  const etaPick = etaFromModuleFacts(ledger?.facts ?? []);
  const etaValue = etaPick.valueM;
  const etaId = etaPick.factId;

  const facts = useMemo(() => {
    if (remote.status !== "ready") return [];
    return buildM11Facts({
      zQuayRaw,
      datum: datum || null,
      hatM: remote.hat.hatM,
      hatAbsentReason: remote.hat.hatAbsentReason,
      hatEpoch: remote.hat.epoch,
      hatDate: remote.hat.hatDate,
      planes: remote.hat.planes,
      etaM: etaValue,
      etaFactId: etaId,
      stationId: remote.stationId,
      vUpMmPerYr: remote.vUpMmPerYr,
      vUpSigmaMmPerYr: remote.vUpSigmaMmPerYr,
      services: remote.services,
      placeKind: placeKindOf(place.type),
      placeMatched: remote.placeMatched,
      collectionState: remote.collectionState,
      vessel,
      channelProbe: null,
    });
  }, [remote, zQuayRaw, datum, etaValue, etaId, vessel, place.type]);

  const clearModule = ledger?.clearModule;
  const upsertFact = ledger?.upsertFact;
  useEffect(() => {
    if (!clearModule || !upsertFact || remote.status !== "ready") return;
    clearModule("m11");
    for (const entry of facts) upsertFact(m11FactToLedger(entry));
  }, [clearModule, upsertFact, remote.status, facts]);

  const scope = placeCsvScope(place);
  const previousScope = useRef("");
  useEffect(() => {
    noteModuleScope(previousScope, scope, "m11");
    if (!scope || remote.status !== "ready") return;
    const csv = buildPortAccessCsv(facts);
    setPlaceModuleCsv(scope, "m11", csvHasMeasurements(csv) ? csv : null);
  }, [scope, remote.status, facts]);

  const card = portAccessCard(facts, scenario);
  const datumListEmpty =
    remote.status === "ready" &&
    remote.relayReached &&
    typeof remote.stationId === "string" &&
    remote.stationId !== "" &&
    remote.hat.planes.length === 0;
  const stationFact = facts.find((entry) => entry.factId === "m11:z-quay-station");
  const rejected =
    zQuay.trim() !== "" &&
    facts.some((entry) => entry.factId === "m11:z-quay" && entry.tag === "absent");
  const tagLabel = (tag) =>
    tag === "measured"
      ? s.tagMeasured
      : tag === "derived"
        ? s.tagDerived
        : tag === "user_input"
          ? s.tagUserInput
          : s.tagAbsent;

  function exportMatlab() {
    download(
      "port_access.m",
      buildPortAccessMatlab({
        placeName: place.name ?? "Place",
        generatedAt: new Date().toISOString(),
        zQuayRaw,
        datum: datum || null,
        planes: remote.hat.planes,
        hatM: remote.hat.hatM,
        etaM: etaValue,
        etaFactId: etaId,
        vUpMmPerYr: remote.vUpMmPerYr,
        stationId: remote.stationId,
        vessel,
      }),
      "text/plain",
    );
  }

  function showLeopard() {
    const next = demoVesselFromPreset();
    resetDraft(next.draftM);
    resetMargin(next.safetyMarginM);
    resetSounding(next.chartSoundingM);
    resetDock(next.dockHeightAboveMllwM);
    setVesselOn(true);
  }

  function hideVessel() {
    setVesselOn(false);
    resetDraft("");
    resetMargin("");
    resetSounding("");
    resetDock("");
  }

  const vesselDrafts = {
    draftM,
    safetyMarginM,
    chartSoundingM,
    dockHeightAboveMllwM,
  };

  return (
    <section
      className="pt-2 space-y-3 text-xs"
      data-testid="place-section-m11"
      data-preset={preset}
      aria-live="polite"
    >
      <div
        role="note"
        data-testid="m11-not-for-nav"
        className="flex items-start gap-2 rounded-md border border-amberx/40 bg-amberx/10 px-2 py-2 text-amberx"
      >
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="font-medium">{s.notForNavigation}</p>
      </div>
      <p className="text-m-fg2 font-mono" data-testid="m11-formula">
        {s.formula}
      </p>
      <p className="text-m-fg2">{s.formulaUnits}</p>
      <p className="text-m-fg2">{s.oneDatum}</p>
      <p className="text-m-fg2">{s.etopo}</p>
      <p className="text-m-fg2">{s.noSafePass}</p>
      {remote.status === "loading" ? <p className="text-m-fg2">{s.loading}</p> : null}
      {remote.status === "ready" && !remote.relayReached ? (
        <p role="alert" className="text-m-danger-fg">
          {s.relayUnavailable}
        </p>
      ) : null}
      {remote.status === "ready" ? (
        <p className="font-mono text-m-fg2" data-testid="m11-station">
          {remote.sampled
            ? `${s.sampled}: ${formatDegrees(remote.sampled.lat)}°, ${formatDegrees(remote.sampled.lon)}° · `
            : null}
          {remote.stationId ? `${s.station} ${remote.stationId}` : s.noStation}
        </p>
      ) : null}

      <div className="space-y-2" data-testid="m11-quay-form">
        <label className="block text-m-fg2" htmlFor="m11-z-quay">
          {s.quayLabel}
        </label>
        <p className="text-m-fg2">{s.quayHint}</p>
        <input
          id="m11-z-quay"
          data-testid="m11-z-quay"
          className="m-field w-full"
          value={zQuay}
          inputMode="decimal"
          onChange={(event) => setZQuay(event.target.value)}
        />
        <label className="block text-m-fg2" htmlFor="m11-datum">
          {s.datumLabel}
        </label>
        <select
          id="m11-datum"
          data-testid="m11-datum"
          className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8 w-full"
          value={datum}
          aria-describedby={datumListEmpty ? "m11-datum-empty" : undefined}
          onChange={(event) => setDatum(event.target.value)}
        >
          <option value="">{s.datumPlaceholder}</option>
          {remote.hat.planes.map((plane) => (
            <option key={plane.name} value={plane.name}>
              {plane.name}
              {plane.description ? ` — ${plane.description}` : ""}
            </option>
          ))}
        </select>
        {datumListEmpty ? (
          <p id="m11-datum-empty" data-testid="m11-datum-empty" className="text-m-fg2">
            {s.datumEmpty}
          </p>
        ) : null}
        {rejected ? (
          <p role="alert" className="text-m-danger-fg" data-testid="m11-quay-rejected">
            {s.userInputRejected}
          </p>
        ) : null}
        {stationFact && stationFact.tag !== "absent" ? (
          <p data-testid="m11-z-station">
            {s.aboveStation}: {formatValue(stationFact.value, lang)} m
          </p>
        ) : null}
      </div>

      <section
        className="space-y-2 border border-m-line rounded-md p-2"
        data-testid="m11-port-access-card"
      >
        <h4 className="text-sm font-medium">{s.cardTitle}</h4>
        <p className="text-m-fg2">{s.cardNote}</p>
        {remote.matchedName ? (
          <p className="font-medium" data-testid="m11-place-name">
            {remote.matchedName}
          </p>
        ) : null}
        <label className="block text-m-fg2" htmlFor="m11-scenario">
          {s.scenarioLabel}
        </label>
        <p className="text-m-fg2">{s.scenarioHint}</p>
        <select
          id="m11-scenario"
          data-testid="m11-scenario"
          className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
          value={scenario}
          onChange={(event) => setScenario(event.target.value)}
        >
          {M1_SCENARIOS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <ul className="space-y-2">
          {card.years.map((year) => (
            <li
              key={year.year}
              data-testid={`m11-card-${year.year}`}
              data-tag={year.tag}
              data-value={year.freeboardM ?? ""}
            >
              <div className="flex justify-between gap-2">
                <span>
                  {s.freeboard} {year.year}
                </span>
                <span className="font-mono">
                  {year.tag === "absent" ? s.tagAbsent : `${formatValue(year.freeboardM, lang)} m`}
                </span>
              </div>
              {year.tag === "absent" ? (
                <p className="text-m-fg2">{lang === "fr" ? year.reasonFr : year.reasonEn}</p>
              ) : null}
            </li>
          ))}
        </ul>
        <h5 className="text-sm font-medium">{s.servicesTitle}</h5>
        {placeKindOf(place.type) === "other" ? (
          <p className="text-m-fg2">{s.notPortOrMarina}</p>
        ) : null}
        {card.services.length === 0 ? (
          <p className="text-m-fg2" data-testid="m11-services-note">
            {lang === "fr"
              ? (card.servicesNoteFr ?? s.noServices)
              : (card.servicesNoteEn ?? s.noServices)}
          </p>
        ) : (
          card.services.map((service) => (
            <p key={service.key} data-testid={`m11-service-${service.key}`}>
              <span className="text-m-fg2">{s[SERVICE_LABEL[service.key]] ?? service.key}: </span>
              <span>{service.value}</span>
            </p>
          ))
        )}
        {!remote.placeMatched && placeKindOf(place.type) !== "other" ? (
          <p className="text-m-fg2">{s.unmatched}</p>
        ) : null}
      </section>

      <section className="space-y-2" data-testid="m11-vessel">
        <h4 className="text-sm font-medium">{s.vesselTitle}</h4>
        <p className="text-m-fg2">{s.vesselHint}</p>
        <p className="text-m-fg2">{s.vesselNotChannel}</p>
        <Button
          type="button"
          variant="ghost"
          className="text-m-fg text-xs"
          data-testid="m11-leopard-demo"
          onClick={showLeopard}
        >
          {s.applyLeopard}
        </Button>
        {vessel ? (
          <div className="space-y-2" data-testid="m11-vessel-demo">
            <p className="font-medium" data-testid="m11-demo-label">
              {s.demoLabel}
            </p>
            {[
              ["draftM", "draft", "m11-vessel-draft"],
              ["safetyMarginM", "safetyMargin", "m11-vessel-margin"],
              ["chartSoundingM", "chartSounding", "m11-vessel-sounding"],
              ["dockHeightAboveMllwM", "dockHeight", "m11-vessel-dock"],
            ].map(([field, label, testId]) => (
              <label key={field} className="block">
                <span className="text-m-fg2">{s[label]}</span>
                <input
                  data-testid={testId}
                  className="m-field w-full"
                  value={vesselDrafts[field].text}
                  inputMode="decimal"
                  onChange={vesselDrafts[field].onChange}
                />
              </label>
            ))}
            <Button
              type="button"
              variant="ghost"
              className="text-m-fg text-xs"
              onClick={hideVessel}
            >
              {s.clearVessel}
            </Button>
          </div>
        ) : null}
      </section>

      {facts.length > 0 ? (
        <ul className="space-y-2">
          {facts.map((entry) => (
            <li
              key={entry.factId}
              data-testid={`m11-fact-${entry.factId}`}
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
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="ghost"
          className="text-m-fg text-xs"
          onClick={exportMatlab}
          disabled={remote.status !== "ready"}
        >
          {s.downloadMatlab}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-m-fg text-xs"
          disabled={remote.status !== "ready"}
          onClick={() =>
            download(
              "port_access_user_input.json",
              buildPortAccessUserInputJson({
                zQuayRaw,
                datum: datum || null,
                planes: remote.hat.planes,
                vessel,
              }),
              "application/json",
            )
          }
        >
          {s.downloadJson}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-m-fg text-xs"
          onClick={() => download("port_access.csv", buildPortAccessCsv(facts), "text/csv")}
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
