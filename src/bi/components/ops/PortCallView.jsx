import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { obisBbox } from "@/lib/bi-relay-policy";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import {
  assemblePortCall,
  buildPortCallCsv,
  buildPortCallMatlab,
  portCallFactToLedger,
} from "@/lib/port-call";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { noteModuleScope, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import AccordionSection from "../../AccordionSection";
import { portCallCopy } from "../../i18n/ops/port-call";
import { SourceLine } from "../../lib/SourceLine";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../../lib/sourceLoad";
import { sourceErrorText } from "../../lib/sourceErrorText";

import { CertifiedClearance, MarinaDetails, OfficeDetails } from "../CertifiedFields";
import { reasonText } from "./portCallShared";
import { isOfficialPortCard } from "../placeShellShared";

function formatKm(lang, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 2 }).format(value)} km`;
}

function formatSeconds(lang, value) {
  return `${new Intl.NumberFormat(lang === "fr" ? "fr" : "en", { maximumFractionDigits: 3 }).format(value)} s`;
}

function fishingText(copy, reason) {
  if (reason === "inside_mpa") return copy.insideMpa;
  if (reason === "mpa_unchecked") return copy.mpaUnchecked;
  return copy.checklistOnly;
}

async function readJson(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) return { ok: false, status: response.status, body: null };
  return { ok: true, status: response.status, body: await response.json() };
}

/** One Escale read. A slow read stops on its own and does not cancel the others. */
function readBounded(url, parent) {
  const bounded = withDeadline(parent, SOURCE_TIMEOUT_MS);
  return readJson(url, bounded.signal)
    .catch((error) => ({
      ok: false,
      status: 0,
      body: null,
      // The deadline aborts only this read. A parent abort is a place change.
      reason:
        bounded.signal.aborted && !parent.aborted
          ? "timeout"
          : error instanceof SyntaxError
            ? "not_json"
            : "upstream_outage",
    }))
    .finally(() => bounded.clear());
}

function missedReason(result) {
  if (result.ok) return null;
  if (result.reason) return result.reason;
  if (!result.status) return "timeout";
  return `http_${result.status}`;
}

function cardError(results) {
  const reasons = results.map((result) => missedReason(result));
  if (reasons.every((reason) => reason === "timeout")) return "TIMEOUT";
  if (reasons.some((reason) => reason === "upstream_outage")) return "NETWORK";
  if (reasons.every((reason) => reason === "not_json")) return "PARSE_FAILURE";
  return "UPSTREAM_OUTAGE";
}

function startPortCall(input) {
  return new Promise((resolve, reject) => {
    const local = () => {
      try {
        resolve(assemblePortCall(input));
      } catch (error) {
        reject(error);
      }
    };
    if (typeof Worker === "undefined") {
      setTimeout(local, 0);
      return;
    }
    try {
      const worker = new Worker(new URL("../../workers/portCall.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) resolve(event.data.result);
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

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function FamilyList({ copy, lang, families, pois }) {
  return (
    <div className="space-y-2">
      <p className="text-m-fg3">{copy.radiusFood}</p>
      <p className="text-m-fg3">{copy.derivedDistance}</p>
      {(families ?? []).map((family) => (
        <div key={family.family} data-testid={`portcall-family-${family.family}`}>
          {!family.available ? (
            <p role="status" data-reason={family.reason}>
              {copy.unavailable}: {reasonText(copy, family.reason)}
            </p>
          ) : null}
          {pois &&
          family.available &&
          pois.filter((poi) => poi.family === family.family).length === 0 ? (
            <p className="text-m-fg2">{copy.noResults}</p>
          ) : null}
        </div>
      ))}
      <ul className="space-y-2">
        {(pois ?? []).map((poi) => (
          <li
            key={poi.factId}
            data-testid="portcall-poi"
            data-fact-id={poi.factId}
            className="border border-m-line-soft rounded-md p-2"
          >
            <p className="font-medium">{poi.name}</p>
            <p>
              {copy.distance}: {formatKm(lang, poi.distanceKm)}
              {poi.tag ? ` · ${poi.tag}` : ""}
            </p>
            {poi.openingHours ? (
              <p>
                {copy.openingHours}: {poi.openingHours}
              </p>
            ) : null}
            <p>
              <a href={poi.osmUrl} target="_blank" rel="noreferrer">
                {copy.osmLink}
              </a>
              {poi.website ? (
                <>
                  {" · "}
                  <a href={poi.website} target="_blank" rel="noreferrer">
                    {copy.website}
                  </a>
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PortCallView({ place, placeProps, lang = "en" }) {
  const copy = portCallCopy(lang);
  const ledger = useLandfallLedgerOptional();
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;
  const [revision, setRevision] = useState(0);
  const [load, setLoad] = useState({ status: "loading" });
  const [model, setModel] = useState(null);
  const tpSignature = useMemo(
    () =>
      JSON.stringify(
        (ledger?.facts ?? [])
          .filter(
            (fact) =>
              fact.moduleId === "m8" ||
              String(fact.factId).includes("wave-period") ||
              String(fact.factId).endsWith(":tp-s") ||
              fact.factId === "m8:tp",
          )
          .map((fact) => [fact.factId, fact.value, fact.kind, fact.unit]),
      ),
    [ledger],
  );

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setLoad({ status: "loading" });
    setModel(null);
    const [west, south, east, north] = obisBbox(place.lat, place.lon);
    const point = `lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`;
    const language = lang === "fr" ? "fr" : "en";
    const signal = controller.signal;
    Promise.all([
      readBounded(`/api/overpass?${point}&group=food`, signal),
      readBounded(`/api/overpass?${point}&group=spa`, signal),
      readBounded(`/api/overpass?${point}&group=sights`, signal),
      readBounded(`/api/macrostrat?${point}`, signal),
      readBounded(`/api/wikipedia?${point}&lang=${language}`, signal),
      readBounded(`/api/obis?${point}`, signal),
      readBounded(`/api/inaturalist?${point}&lang=${language}`, signal),
      readBounded(`/api/amp?bbox=${west},${south},${east},${north}`, signal),
    ]).then((results) => {
      if (!live || signal.aborted) return;
      const [food, spa, sights, macro, wiki, obis, plants, amp] = results;
      if (!results.some((result) => result.ok)) {
        setLoad({
          status: "error",
          error: cardError(results),
        });
        return;
      }
      setLoad({
        status: "ready",
        food: food.ok ? food.body : null,
        spa: spa.ok ? spa.body : null,
        sights: sights.ok ? sights.body : null,
        macro: macro.ok ? macro.body : null,
        wiki: wiki.ok ? wiki.body : null,
        obis: obis.ok ? obis.body : null,
        plants: plants.ok ? plants.body : null,
        amp: amp.ok ? amp.body : null,
        foodError: missedReason(food),
        spaError: missedReason(spa),
        sightsError: missedReason(sights),
        macroError: missedReason(macro),
        wikiError: missedReason(wiki),
        obisError: missedReason(obis),
        plantsError: missedReason(plants),
        ampError: missedReason(amp),
      });
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [place.lat, place.lon, lang, revision]);

  useEffect(() => {
    if (load.status !== "ready") return undefined;
    let live = true;
    const families = [
      ...(load.food?.families ?? []),
      ...(load.spa?.families ?? []),
      ...(load.sights?.families ?? []),
    ];
    const input = {
      lat: place.lat,
      lon: place.lon,
      families,
      lithology: load.macro?.available ? (load.macro.units ?? []) : [],
      wiki: load.wiki?.available ? (load.wiki.items ?? []) : [],
      plants: load.plants?.available ? (load.plants.results ?? []) : [],
      redlist: load.obis?.redlist?.available ? (load.obis.redlist.results ?? []) : [],
      occurrences: load.obis?.occurrences?.available ? (load.obis.occurrences.results ?? []) : [],
      mpa: load.amp,
      mpaUnavailable: !load.amp,
      tpFacts: ledgerRef.current?.facts ?? [],
      macrostratUrl: load.macro?.sourceUrl ?? null,
    };
    startPortCall(input)
      .then((next) => {
        if (live) setModel(next);
      })
      .catch(() => {
        if (live) setModel(null);
      });
    return () => {
      live = false;
    };
  }, [load, place.lat, place.lon, tpSignature]);

  const scope = placeCsvScope(place);
  const previousScope = useRef("");
  useEffect(() => {
    noteModuleScope(previousScope, scope, "port-call");
    if (!scope || !model) return;
    const csv = buildPortCallCsv(model.facts);
    setPlaceModuleCsv(scope, "port-call", csvHasMeasurements(csv) ? csv : null);
  }, [scope, model]);

  useEffect(() => {
    const api = ledgerRef.current;
    if (!api || !model) return;
    const next = model.facts.map(portCallFactToLedger);
    const previous = api.facts.filter((fact) => fact.moduleId === "portcall");
    const signature = (facts) =>
      facts
        .map((fact) => `${fact.factId}\t${fact.value}\t${fact.kind}`)
        .sort()
        .join("\n");
    if (signature(previous) === signature(next)) return;
    api.clearModule("portcall");
    for (const fact of next) api.upsertFact(fact);
  }, [model]);

  const interval = model?.metronome?.intervalS;
  const showMetronome = typeof interval === "number" && Number.isFinite(interval) && interval > 0;

  return (
    <section className="space-y-3 text-xs" data-testid="portcall-view" aria-label={copy.title}>
      <div
        role="note"
        data-testid="portcall-not-for-nav"
        className="flex items-start gap-2 rounded-md border border-amberx/40 bg-amberx/10 px-3 py-2 text-amberx"
      >
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-medium">{copy.notForNavigation}</p>
          <p className="text-m-fg2 mt-1">{copy.notForNavigationBody}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{copy.title}</h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-m-fg"
          onClick={() => setRevision((value) => value + 1)}
          aria-label={copy.retry}
          title={copy.retry}
        >
          <RefreshCw />
        </Button>
      </div>
      {isOfficialPortCard(place) && placeProps && (
        <CertifiedClearance properties={placeProps} lang={lang} />
      )}
      {place.bridgeKind === "capitainerie" ? (
        <OfficeDetails properties={placeProps} lang={lang} showContact />
      ) : (
        place.type === "marina" && <MarinaDetails properties={placeProps} lang={lang} />
      )}
      {load.status === "loading" || load.status === "error" ? (
        <SourceLine
          text={
            load.status === "error" ? sourceErrorText(load.error || "TIMEOUT", lang) : copy.loading
          }
          retryLabel={copy.retry}
          onRetry={load.status === "error" ? () => setRevision((value) => value + 1) : undefined}
          testId="portcall-load-status"
        />
      ) : null}
      <AccordionSection
        id="portcall-chef"
        title={copy.chefTitle}
        hint={copy.chefHint}
        lang={lang}
        defaultOpen
        sourceBadge="OSM · OBIS"
        testId="portcall-chef"
      >
        {load.foodError ? (
          <p role="status">
            {copy.unavailable}: {reasonText(copy, load.foodError)}
          </p>
        ) : null}
        <FamilyList copy={copy} lang={lang} families={load.food?.families} pois={model?.food} />
        <div className="mt-3 space-y-2" data-testid="portcall-species">
          <h4 className="font-medium">{copy.speciesTitle}</h4>
          <p className="text-m-fg3">{copy.bboxNote}</p>
          {load.obisError || (load.obis && load.obis.available === false) ? (
            <p role="status" data-reason={load.obis?.reason ?? load.obisError}>
              {copy.unavailable}: {reasonText(copy, load.obis?.reason ?? load.obisError)}
            </p>
          ) : null}
          {load.obis?.redlist?.partial ||
          load.obis?.checklist?.partial ||
          load.obis?.occurrences?.partial ? (
            <p data-testid="portcall-obis-partial">{copy.partial}</p>
          ) : null}
          <ul className="space-y-2">
            {(model?.species ?? []).map((species) => (
              <li
                key={species.factId}
                data-testid="portcall-species-row"
                data-fact-id={species.factId}
                data-fishing-reason={species.fishingReason}
                data-category={species.category ?? ""}
              >
                <p className="font-medium">{species.scientificName}</p>
                <p>
                  {copy.category}: {species.category ?? "—"}
                  {species.records != null ? ` · ${copy.records}: ${species.records}` : ""}
                </p>
                <p data-license={species.license ?? ""}>
                  {copy.licence}:{" "}
                  {species.license ? (
                    <a href={species.license} target="_blank" rel="noreferrer">
                      {species.license}
                    </a>
                  ) : (
                    copy.licenceMissing
                  )}
                </p>
                <p>
                  {fishingText(copy, species.fishingReason)}
                  {species.mpaName ? ` (${species.mpaName})` : ""}
                </p>
                <p>
                  <a href={species.sourceUrl} target="_blank" rel="noreferrer">
                    {copy.source}
                  </a>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </AccordionSection>
      <AccordionSection
        id="portcall-spa"
        title={copy.spaTitle}
        hint={copy.spaHint}
        lang={lang}
        defaultOpen
        sourceBadge="Tp · Macrostrat · iNat"
        testId="portcall-spa"
      >
        <p data-testid="portcall-not-medical">{copy.notMedicalAdvice}</p>
        <p>{copy.osmNotCertification}</p>
        {showMetronome ? (
          <div
            data-testid="portcall-metronome"
            data-interval-s={interval}
            style={{ animationDuration: `${interval}s` }}
            className="rounded-md border border-m-line px-2 py-2"
          >
            <p className="font-medium">{copy.metronomeLabel}</p>
            <p>
              {copy.metronomePace} {formatSeconds(lang, interval)}
            </p>
          </div>
        ) : (
          <p data-testid="portcall-metronome-absent">
            {copy.metronomeAbsent} {reasonText(copy, model?.metronome?.reason)}
          </p>
        )}
        {model?.metronome?.openMeteo ? (
          <p data-testid="portcall-open-meteo">
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              {copy.openMeteoAttribution}
            </a>
            {" · "}
            {copy.openMeteoLicense}
          </p>
        ) : null}
        {load.spaError ? (
          <p role="status">
            {copy.unavailable}: {reasonText(copy, load.spaError)}
          </p>
        ) : null}
        <FamilyList copy={copy} lang={lang} families={load.spa?.families} pois={model?.spaPois} />
        <div className="mt-3 space-y-2" data-testid="portcall-lithology">
          <h4 className="font-medium">{copy.lithologyTitle}</h4>
          {load.macroError || (load.macro && load.macro.available === false) ? (
            <p role="status">
              {copy.unavailable}: {reasonText(copy, load.macro?.reason ?? load.macroError)}
            </p>
          ) : null}
          <ul className="space-y-2">
            {(model?.lithology ?? []).map((unit) => (
              <li
                key={`${unit.mapId ?? "map"}-${unit.sourceId ?? "src"}`}
                data-testid="portcall-lith-unit"
                data-lith={unit.lith ?? ""}
                data-strat={unit.stratName ?? ""}
              >
                <p className="font-medium">{unit.name ?? "—"}</p>
                <p>
                  {copy.lithology}: {unit.lith ?? copy.emptyField}
                </p>
                <p>
                  {copy.stratigraphy}: {unit.stratName ?? copy.emptyField}
                </p>
                <p>
                  {copy.citation}: {unit.citation ?? reasonText(copy, unit.citationReason)}
                </p>
                {load.macro?.sourceUrl ? (
                  <p>
                    <a href={load.macro.sourceUrl} target="_blank" rel="noreferrer">
                      {copy.source}
                    </a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-3 space-y-2" data-testid="portcall-plants">
          <h4 className="font-medium">{copy.plantsTitle}</h4>
          {load.plants?.partial ? <p>{copy.partial}</p> : null}
          {load.plantsError || (load.plants && load.plants.available === false) ? (
            <p role="status">
              {copy.unavailable}: {reasonText(copy, load.plants?.reason ?? load.plantsError)}
            </p>
          ) : null}
          <ul className="space-y-2">
            {(model?.plants ?? []).map((plant) => (
              <li
                key={plant.taxonId}
                data-testid="portcall-plant"
                data-fact-id={`portcall:plantae:${plant.taxonId}`}
              >
                <p className="font-medium">
                  {plant.name}
                  {plant.commonName ? ` · ${plant.commonName}` : ""}
                </p>
                <p>
                  {copy.observations}: {plant.count ?? "—"}
                </p>
                <p>
                  {copy.licence}: {plant.photoLicense ?? reasonText(copy, plant.photoLicenseReason)}
                </p>
                <p>
                  <a
                    href={`https://www.inaturalist.org/taxa/${plant.taxonId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {copy.source}
                  </a>
                  {plant.wikipediaUrl ? (
                    <>
                      {" · "}
                      <a href={plant.wikipediaUrl} target="_blank" rel="noreferrer">
                        {copy.wikipediaLink}
                      </a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </AccordionSection>
      <AccordionSection
        id="portcall-sights"
        title={copy.sightsTitle}
        lang={lang}
        defaultOpen
        sourceBadge="Wikipedia · OSM"
        testId="portcall-sights"
      >
        <p className="text-m-fg3">{copy.radiusWiki}</p>
        {load.sightsError ? (
          <p role="status">
            {copy.unavailable}: {reasonText(copy, load.sightsError)}
          </p>
        ) : null}
        {load.wikiError || (load.wiki && load.wiki.available === false) ? (
          <p role="status">
            {copy.unavailable}: {reasonText(copy, load.wiki?.reason ?? load.wikiError)}
          </p>
        ) : null}
        {load.wiki?.dropped ? (
          <p>
            {copy.dropped}: {load.wiki.dropped}
          </p>
        ) : null}
        <ul className="space-y-2">
          {(model?.sights ?? []).map((sight) => (
            <li key={sight.factId} data-testid="portcall-sight" data-fact-id={sight.factId}>
              <p className="font-medium">{sight.title}</p>
              <p>{sight.summary}</p>
              <p>
                {copy.distance}: {formatKm(lang, sight.distanceKm)}
              </p>
              <p>
                <a href={sight.url} target="_blank" rel="noreferrer">
                  {sight.source === "wikipedia" ? copy.wikipediaLink : copy.osmLink}
                </a>
              </p>
            </li>
          ))}
        </ul>
      </AccordionSection>
      {model ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() => download("port-call.csv", buildPortCallCsv(model.facts), "text/csv")}
          >
            {copy.exportCsv}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-m-fg text-xs"
            onClick={() =>
              download(
                "port_call_export.m",
                buildPortCallMatlab(model.metronome.intervalS),
                "text/plain",
              )
            }
          >
            {copy.exportMatlab}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
