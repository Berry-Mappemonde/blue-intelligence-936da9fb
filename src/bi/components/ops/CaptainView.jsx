import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captainV2FromSediment } from "@/lib/captain-v2-view";
import { readCoopsBundle } from "@/lib/compound-flood";
import { DEMO_VESSEL_PRESET_ID, demoVesselFromPreset, validateDemoVessel } from "@/lib/demo-vessel";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { resolvePreset } from "@/lib/places";
import {
  buildCaptainFacts,
  captainFactToLedger,
  clearanceEvent,
  underKeelClearance,
} from "@/lib/tide-window";
import { CAPTAIN_STRINGS } from "../../i18n/ops/captain";
import { useDraftNumber } from "../../lib/useDraftNumber";
import { AnchorSwingCard, FlushHazardCard, SwellCard } from "./captain-v2";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { formatUtc } from "../../lib/formatUtc";
import { findNearestHarbormaster } from "../../../lib/bi-bridges";
import { MarinaDetails, OfficeDetails } from "../CertifiedFields";
import { readSourceCache, writeSourceCache } from "../../lib/sourceCache";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../../lib/sourceLoad";
import { publishedText } from "../certifiedFieldsShared";
import { PLACE_STRINGS } from "../placeShellShared";

function formatMeters(value, lang) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 3 }).format(value)} m`;
}

export default function CaptainView({
  place,
  placeProps,
  lang = "en",
  preset = "world",
  capitaineries = place.capitaineries,
  officesLoaded = place.officesLoaded !== false,
  officesFailed = place.officesFailed === true,
}) {
  const s = CAPTAIN_STRINGS[lang] ?? CAPTAIN_STRINGS.en;
  const ledger = useLandfallLedgerOptional();
  const [revision, setRevision] = useState(0);
  const draftM = useDraftNumber(demoVesselFromPreset().draftM);
  const safetyMarginM = useDraftNumber(demoVesselFromPreset().safetyMarginM);
  const chartSoundingM = useDraftNumber(demoVesselFromPreset().chartSoundingM);
  const dockHeightAboveMllwM = useDraftNumber(demoVesselFromPreset().dockHeightAboveMllwM);
  const vessel = useMemo(
    () => ({
      draftM: draftM.value,
      safetyMarginM: safetyMarginM.value,
      chartSoundingM: chartSoundingM.value,
      dockHeightAboveMllwM: dockHeightAboveMllwM.value,
    }),
    [draftM.value, safetyMarginM.value, chartSoundingM.value, dockHeightAboveMllwM.value],
  );
  const coopsKey = `captain:coops:${place.lat},${place.lon}`;
  const sedimentKey = `captain:sediment:${place.lat},${place.lon}:${resolvePreset(preset)}`;
  const [load, setLoad] = useState(
    () => readSourceCache(coopsKey) ?? { status: "loading", bundle: null },
  );
  const [sediment, setSediment] = useState(
    () => readSourceCache(sedimentKey) ?? { status: "loading", cards: null },
  );
  const presetId = resolvePreset(preset);
  const harbormaster = useMemo(
    () => findNearestHarbormaster(place, capitaineries, 5),
    [place, capitaineries],
  );

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const hit = revision === 0 ? readSourceCache(coopsKey) : undefined;
    if (revision > 0) setLoad({ status: "loading", bundle: null });
    else if (hit) setLoad(hit);
    const publish = (next) => {
      writeSourceCache(coopsKey, next);
      if (!controller.signal.aborted) setLoad(next);
    };
    fetch(`/api/coops?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`, {
      signal: bounded.signal,
    })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body) => {
        publish({ status: "ready", bundle: readCoopsBundle(body) });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (readSourceCache(coopsKey)?.status === "ready") return;
        publish({ status: "ready", bundle: null });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, revision, coopsKey]);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const hit = revision === 0 ? readSourceCache(sedimentKey) : undefined;
    if (revision > 0) setSediment({ status: "loading", cards: null });
    else if (hit) setSediment(hit);
    const publish = (next) => {
      writeSourceCache(sedimentKey, next);
      if (!controller.signal.aborted) setSediment(next);
    };
    const params = new URLSearchParams({
      lat: String(place.lat),
      lon: String(place.lon),
      preset: presetId,
    });
    fetch(`/api/sediment-budget?${params}`, { signal: bounded.signal })
      .then(async (response) => {
        let body = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (controller.signal.aborted) return;
        const payload = response.ok ? body : { error: body?.error ?? { code: "UPSTREAM_OUTAGE" } };
        publish({ status: "ready", cards: captainV2FromSediment(payload) });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (readSourceCache(sedimentKey)?.status === "ready") return;
        publish({ status: "ready", cards: captainV2FromSediment(null) });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, presetId, revision, sedimentKey]);

  const validation = validateDemoVessel(vessel);
  const vesselPreset = demoVesselFromPreset();
  const edited =
    validation.ok &&
    (vessel.draftM !== vesselPreset.draftM ||
      vessel.safetyMarginM !== vesselPreset.safetyMarginM ||
      vessel.chartSoundingM !== vesselPreset.chartSoundingM ||
      vessel.dockHeightAboveMllwM !== vesselPreset.dockHeightAboveMllwM);
  const event = useMemo(
    () =>
      load.bundle
        ? clearanceEvent(
            {
              timeUtc: load.bundle.waterLevel?.timeUtc ?? null,
              valueM: load.bundle.waterLevel?.valueM ?? null,
            },
            load.bundle.predictions,
          )
        : null,
    [load.bundle],
  );
  const clearance =
    validation.ok && event
      ? underKeelClearance({
          chartSoundingM: vessel.chartSoundingM,
          tideM: event.tideM,
          draftM: vessel.draftM,
          marginM: vessel.safetyMarginM,
          negativeSurgeM: event.negativeSurgeM,
        })
      : null;
  const facts = useMemo(
    () =>
      validation.ok
        ? buildCaptainFacts({
            vessel,
            event,
            tideReason: load.bundle ? null : "coops_unavailable",
          })
        : [],
    [validation.ok, vessel, event, load.bundle],
  );
  const clearModule = ledger?.clearModule;
  const upsertFact = ledger?.upsertFact;

  useEffect(() => {
    if (!clearModule || !upsertFact) return;
    clearModule("captain");
    if (!validation.ok) return;
    for (const entry of facts) upsertFact(captainFactToLedger(entry));
  }, [clearModule, upsertFact, validation.ok, facts]);

  function restoreDemo() {
    const next = demoVesselFromPreset();
    draftM.reset(next.draftM);
    safetyMarginM.reset(next.safetyMarginM);
    chartSoundingM.reset(next.chartSoundingM);
    dockHeightAboveMllwM.reset(next.dockHeightAboveMllwM);
  }

  const fields = [
    [draftM, s.draft, "captain-draft"],
    [safetyMarginM, s.margin, "captain-margin"],
    [chartSoundingM, s.chartSounding, "captain-chart-sounding"],
    [dockHeightAboveMllwM, s.dockHeight, "captain-dock-height"],
  ];

  const tag = (kind) => {
    if (kind === "user_input") return s.userInputTag;
    if (kind === "measured") return s.measuredTag;
    if (kind === "derived") return s.derivedTag;
    return s.absentTag;
  };

  return (
    <section
      className="space-y-3 text-xs"
      data-testid="captain-view"
      data-vessel={DEMO_VESSEL_PRESET_ID}
    >
      <NotForNavigationBanner lang={lang} detail={s.notForNavigationBody} />
      {place.type === "marina" && place.bridgeKind !== "capitainerie" && (
        <MarinaDetails properties={placeProps} lang={lang} />
      )}
      {harbormaster ? (
        <section
          className="space-y-1 rounded-md border border-m-line p-3"
          data-testid="captain-harbormaster"
        >
          <h3 className="text-sm font-medium">
            {lang === "fr" ? "Capitainerie à proximité (≤ 5 km)" : "Nearby harbour office (≤ 5 km)"}
          </h3>
          <p>
            {harbormaster.unnamed
              ? (PLACE_STRINGS[lang] ?? PLACE_STRINGS.en).unnamed.capitainerie
              : harbormaster.name}{" "}
            · {harbormaster.distanceKm.toLocaleString(lang, { minimumFractionDigits: 2 })} km
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2">
            <dt>VHF</dt>
            <dd>
              {publishedText(harbormaster.record, "canal_vhf", lang) ?? harbormaster.vhf ?? "—"}
            </dd>
            <dt>{lang === "fr" ? "Téléphone" : "Phone"}</dt>
            <dd>
              {publishedText(harbormaster.record, "telephone", lang) ?? harbormaster.phone ?? "—"}
            </dd>
            <dt>Source</dt>
            <dd>{harbormaster.source}</dd>
          </dl>
          <OfficeDetails properties={harbormaster.record} lang={lang} />
        </section>
      ) : officesFailed ? (
        <p className="text-m-fg2" role="status" data-testid="captain-offices-unavailable">
          {s.officesUnavailable}
        </p>
      ) : officesLoaded ? (
        <p className="text-m-fg2" data-testid="captain-harbormaster-none">
          {s.noNearbyOffice}
        </p>
      ) : null}
      <fieldset className="space-y-2 border border-m-line rounded-md p-3">
        <legend className="px-1 text-sm font-medium" data-testid="captain-demo-label">
          {edited ? s.editedUserInput : s.demoUserInput}
        </legend>
        <p className="text-m-fg3">{s.userInputTag}</p>
        {fields.map(([field, label, testId]) => (
          <label key={testId} className="flex flex-col gap-1 text-m-fg2">
            {label}
            <input
              className="m-field font-mono"
              data-testid={testId}
              inputMode="decimal"
              value={field.text}
              onChange={field.onChange}
            />
          </label>
        ))}
        {!validation.ok ? (
          <p role="alert" className="text-m-danger-fg">
            {s.invalid}
          </p>
        ) : null}
        <Button type="button" variant="ghost" className="text-m-fg text-xs" onClick={restoreDemo}>
          {s.reset}
        </Button>
      </fieldset>
      <div data-testid="captain-tide-window" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{s.windowTitle}</h3>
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
        {load.status === "loading" ? <p className="text-m-fg2">{s.loading}</p> : null}
        {load.status === "ready" && !load.bundle ? (
          <p role="alert" className="text-m-danger-fg">
            {s.unavailable}
          </p>
        ) : null}
        {load.bundle?.predictions?.length ? (
          <ul className="space-y-1">
            {load.bundle.predictions.map((sample, index) => (
              <li
                key={`${sample.timeUtc ?? "t"}-${index}`}
                className="flex justify-between gap-2 tabular-nums"
              >
                <span>
                  {sample.kind === "H" ? s.high : sample.kind === "L" ? s.low : s.windowTitle}
                </span>
                <span>
                  <time dateTime={sample.timeUtc ?? undefined} title={sample.timeUtc ?? undefined}>
                    {formatUtc(sample.timeUtc, lang)}
                  </time>{" "}
                  · {formatMeters(sample.heightM, lang)}
                </span>
              </li>
            ))}
          </ul>
        ) : load.status === "ready" && load.bundle ? (
          <p className="text-m-fg2">{s.noTides}</p>
        ) : null}
      </div>
      <div className="space-y-1 border-t border-m-line-soft pt-2" data-testid="captain-ukc">
        <p className="text-m-fg2">{s.formula}</p>
        <p className="flex justify-between gap-2">
          <span>{s.observed}</span>
          <span className="font-mono">{formatMeters(load.bundle?.waterLevel?.valueM, lang)}</span>
        </p>
        <p className="flex justify-between gap-2">
          <span>{s.surge}</span>
          <span className="font-mono">
            {event ? formatMeters(event.negativeSurgeM, lang) : s.absentTag}
          </span>
        </p>
        <p className="flex justify-between gap-2 font-medium">
          <span>{s.clearance}</span>
          <span className="font-mono" data-testid="captain-clearance-value">
            {clearance?.ok ? formatMeters(clearance.clearanceM, lang) : s.absentTag}
          </span>
        </p>
        {!clearance?.ok ? <p className="text-m-fg2">{s.clearanceAbsent}</p> : null}
        <p className="text-m-fg3">{s.etopoRejected}</p>
      </div>
      {validation.ok ? (
        <ul className="space-y-1">
          {facts
            .filter((entry) => entry.tag !== "absent")
            .map((entry) => (
              <li
                key={entry.factId}
                data-testid={`captain-fact-${entry.factId}`}
                data-tag={entry.tag}
                className="flex justify-between gap-2 text-m-fg2"
              >
                <span>{lang === "fr" ? entry.labelFr : entry.labelEn}</span>
                <span className="font-mono">
                  {formatMeters(entry.value, lang)} · {tag(entry.tag)}
                </span>
              </li>
            ))}
          {facts.some((entry) => entry.tag === "absent") ? (
            <li className="text-m-fg2" data-testid="captain-facts-absent">
              {s.notComputed}
              {s.colon}
              {facts
                .filter((entry) => entry.tag === "absent")
                .map((entry, index) => (
                  <span
                    key={entry.factId}
                    data-testid={`captain-fact-${entry.factId}`}
                    data-tag="absent"
                  >
                    {index ? " · " : ""}
                    {lang === "fr" ? entry.labelFr : entry.labelEn}
                  </span>
                ))}
              .
            </li>
          ) : null}
        </ul>
      ) : null}
      <div data-testid="captain-v2" className="space-y-3 border-t border-m-line-soft pt-2">
        {sediment.status === "loading" ? (
          <p data-testid="captain-v2-loading">{s.v2Loading}</p>
        ) : null}
        {sediment.cards ? (
          <>
            <SwellCard lang={lang} snapshot={sediment.cards.swell} embedded />
            <FlushHazardCard lang={lang} snapshot={sediment.cards.flush} embedded />
            <AnchorSwingCard lang={lang} snapshot={sediment.cards.anchor} embedded />
          </>
        ) : null}
      </div>
    </section>
  );
}
