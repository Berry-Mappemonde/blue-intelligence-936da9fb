import { useState, useMemo } from "react";
import { expeditionCopy } from "../../i18n/ops/expedition";
import { journeyRelevanceCopy } from "../../i18n/ops/journey-relevance";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { DEMO_VESSEL_LABEL, LEOPARD_46_DEMO_PRESET } from "@/lib/demo-vessel";
import { fieldkitRelayPath } from "@/lib/ai-brief-ledger";
import { harbourRows, runSaltIntrusionCompute } from "@/lib/salt-intrusion";
import {
  BUNDLED_AFTER_MS,
  cachedPlaceSnapshot,
  readBundledPlaceSnapshot,
  requestPlaceSnapshot,
} from "../../lib/placeSnapshotRequests";
import { PLACE_STRINGS, snapshotSummary, snapshotTooltip } from "../placeShellShared";
import { formatDegrees } from "../../lib/formatDegrees";
import { SOURCE_TIMEOUT_MS, SourceLine, useSource, withDeadline } from "../../lib/sourceLoad";
import { rankForJourneyContext } from "../../lib/journeyRelevance";
import { useExpeditionRoute } from "../../lib/expeditionRoute";
import JourneyRelevanceBadge from "../JourneyRelevanceBadge";

export { SOURCE_TIMEOUT_MS };

async function readJson(url, signal) {
  const deadline = withDeadline(signal, SOURCE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: deadline.signal });
    const body = await response.json();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return body;
  } finally {
    deadline.clear();
  }
}

function snapshotFeatures(body, type) {
  const features = Array.isArray(body?.features) ? body.features : [];
  return features.flatMap((feature) => {
    const properties = feature?.properties ?? {};
    const lat = Number(properties.lat);
    const lon = Number(properties.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || properties.id == null) return [];
    return [
      { id: String(properties.id), name: String(properties.name || properties.id), type, lat, lon },
    ];
  });
}

function placesState(data, type, liveLoading) {
  return {
    status: "ok",
    features: snapshotFeatures(data, type),
    snapshot: liveLoading ? { ...data.snapshot, liveLoading: true } : data.snapshot,
  };
}

/**
 * Same source as the map lists (usePlaces): the live snapshot (reused if the map
 * already loaded it), with the copy shipped with the app shown after
 * BUNDLED_AFTER_MS. Past SOURCE_TIMEOUT_MS the offline copy gets Retry, but the
 * live request keeps going and replaces it if it lands.
 */
function loadPlaces(preset, type, signal, show) {
  const cached = cachedPlaceSnapshot({ preset, type });
  if (cached) {
    show(placesState(cached, type, false));
    return;
  }
  let liveSettled = false;
  let bundled = null;
  const readBundled = () =>
    (bundled ??= (() => {
      const deadline = withDeadline(signal, SOURCE_TIMEOUT_MS);
      return readBundledPlaceSnapshot(preset, type, deadline.signal).finally(deadline.clear);
    })());
  const showBundled = (liveLoading) =>
    readBundled().then(
      (data) => {
        if (!liveSettled) show(placesState(data, type, liveLoading));
      },
      () => {
        if (!liveSettled && !liveLoading) show({ status: "error" });
      },
    );
  const early = setTimeout(() => showBundled(true), BUNDLED_AFTER_MS);
  const late = setTimeout(() => showBundled(false), SOURCE_TIMEOUT_MS);
  const stopTimers = () => {
    clearTimeout(early);
    clearTimeout(late);
  };
  signal.addEventListener("abort", stopTimers, { once: true });
  requestPlaceSnapshot({ preset, type }, signal).then(
    (data) => {
      liveSettled = true;
      stopTimers();
      show(placesState(data, type, false));
    },
    () => {
      if (signal.aborted) return;
      liveSettled = true;
      stopTimers();
      readBundled().then(
        (data) => show(placesState(data, type, false)),
        () => show({ status: "error" }),
      );
    },
  );
}

function loadJson(url, signal, show) {
  readJson(url, signal).then(
    (data) => show({ status: "ok", data }),
    () => show({ status: "error" }),
  );
}

function fixedSources(sources) {
  return {
    ports: sources.harbourError
      ? { status: "error" }
      : { status: "ok", features: sources.ports ?? [], snapshot: { truncated: sources.truncated } },
    marinas: sources.harbourError
      ? { status: "error" }
      : { status: "ok", features: sources.marinas ?? [], snapshot: null },
    salt: sources.saltError ? { status: "error" } : { status: "ok", data: sources.salt },
    fieldkit: sources.fieldkitCovered
      ? { status: "ok", data: sources.fieldkit }
      : { status: "outside" },
  };
}

/** Loading, error, or "offline copy" line for one place list; nothing when the live list is in. */
function PlacesStatus({ state, label, loadingText, errorText, copy, places, onRetry, testId }) {
  if (state.status === "loading") return <SourceLine text={loadingText} testId={testId} />;
  if (state.status === "error") {
    return (
      <SourceLine text={errorText} retryLabel={copy.retry} onRetry={onRetry} testId={testId} />
    );
  }
  const snapshot = state.snapshot;
  if (snapshot?.storageScope !== "bundled") return null;
  return (
    <SourceLine
      text={`${label} · ${snapshotSummary(snapshot, places)}`}
      title={snapshotTooltip(snapshot, places)}
      retryLabel={copy.retry}
      // While the live list is still on its way, Retry would only cancel it.
      onRetry={snapshot.liveLoading ? undefined : onRetry}
      testId={testId}
    />
  );
}

function moduleReady(value) {
  return (
    !!value &&
    value.status === "available" &&
    typeof value.value === "number" &&
    Number.isFinite(value.value) &&
    typeof value.unit === "string" &&
    typeof value.source === "string" &&
    typeof value.label === "string"
  );
}

function OptionalSlot({ title, value, testId, pending }) {
  const ready = moduleReady(value);
  return (
    <section className="space-y-1" data-testid={testId}>
      <h3 className="text-sm font-medium">{title}</h3>
      {ready ? (
        <p>
          <span className="text-m-fg3">{value.source}</span> · {value.label}:{" "}
          <span className="font-mono">
            {value.value} {value.unit}
          </span>
        </p>
      ) : (
        <p data-testid={`${testId}-pending`}>{pending}</p>
      )}
    </section>
  );
}

export default function ExpeditionLeadView({
  lang,
  place,
  preset,
  stormSurge,
  m8,
  sources,
  vessel,
}) {
  const copy = expeditionCopy(lang);
  const jrCopy = journeyRelevanceCopy(lang);
  const [radius, setRadius] = useState(25);
  const [intake, setIntake] = useState("");
  const [product, setProduct] = useState("");
  const places = PLACE_STRINGS[lang] ?? PLACE_STRINGS.en;
  const live = !sources;
  const { route } = useExpeditionRoute();
  const fieldkitPath = fieldkitRelayPath(place, preset);
  const saltUrl = `/api/salt-intrusion?${new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) })}`;
  const [livePorts, retryPorts] = useSource(live ? `${preset}:port` : null, (signal, show) =>
    loadPlaces(preset, "port", signal, show),
  );
  const [liveMarinas, retryMarinas] = useSource(live ? `${preset}:marina` : null, (signal, show) =>
    loadPlaces(preset, "marina", signal, show),
  );
  const [liveSalt, retrySalt] = useSource(live ? saltUrl : null, (signal, show) =>
    loadJson(saltUrl, signal, show),
  );
  const [liveFieldkit, retryFieldkit] = useSource(
    live && fieldkitPath ? fieldkitPath : null,
    (signal, show) => loadJson(fieldkitPath, signal, show),
  );
  const loaded = sources
    ? fixedSources(sources)
    : {
        ports: livePorts,
        marinas: liveMarinas,
        salt: liveSalt,
        fieldkit: fieldkitPath ? liveFieldkit : { status: "outside" },
      };

  // Journey relevance ranking for expedition view
  const journeyRanking = useMemo(() => {
    const signalStates = {};
    // We don't have full signal states here, but we can use what we know
    if (loaded.salt.status === "ok") signalStates.salt = "measured";
    else if (loaded.salt.status === "error") signalStates.salt = "unavailable";
    else signalStates.salt = "pending";

    if (loaded.fieldkit.status === "ok") signalStates["floodnet-nyc"] = "measured";
    else if (loaded.fieldkit.status === "error") signalStates["floodnet-nyc"] = "unavailable";
    else if (loaded.fieldkit.status === "outside") signalStates["floodnet-nyc"] = "empty";
    else signalStates["floodnet-nyc"] = "pending";

    return rankForJourneyContext({
      lat: place.lat,
      lon: place.lon,
      stopId: place.stopId,
      placeType: place.type,
      month: new Date().getMonth() + 1, // Current month
      opsView: "expedition",
      vesselDraftM: vessel?.draftM ?? 1.8, // Default to demo vessel draft
      signalStates,
      routeGeoJson: route,
    });
  }, [
    place.lat,
    place.lon,
    place.stopId,
    place.type,
    loaded.salt.status,
    loaded.fieldkit.status,
    vessel?.draftM,
    route,
  ]);

  const topSources = useMemo(() => {
    if (!journeyRanking) return [];
    // Combine modules and sources, sort by tier and score, take top 4
    const all = [
      ...journeyRanking.modules.map((m) => ({ ...m, type: "module" })),
      ...journeyRanking.sources.map((s) => ({ ...s, type: "source" })),
    ];
    const tierOrder = { primary: 0, contextual: 1, out_of_domain: 2 };
    all.sort((a, b) => tierOrder[a.tier] - tierOrder[b.tier] || b.score - a.score);
    return all.slice(0, 4);
  }, [journeyRanking]);

  const harbours = harbourRows(
    place,
    [...(loaded.ports.features ?? []), ...(loaded.marinas.features ?? [])],
    Number(radius),
  );
  const harboursSettled = loaded.ports.status === "ok" && loaded.marinas.status === "ok";
  const truncated = Boolean(loaded.ports.snapshot?.truncated || loaded.marinas.snapshot?.truncated);
  const saltData = loaded.salt.status === "ok" ? loaded.salt.data : null;
  const salinity = saltData
    ? runSaltIntrusionCompute(saltData, null).salinities.find(
        (row) => row.practicalSalinity != null,
      )
    : null;
  const fieldkit = loaded.fieldkit.status === "ok" ? loaded.fieldkit.data : null;
  const intakeNumber = intake.trim() === "" ? null : Number(intake);
  const vesselPreset = vessel ?? LEOPARD_46_DEMO_PRESET;
  const vesselLabel =
    lang === "fr"
      ? (vesselPreset.labelFr ?? DEMO_VESSEL_LABEL.fr)
      : (vesselPreset.labelEn ?? DEMO_VESSEL_LABEL.en);

  return (
    <div className="space-y-4 text-xs" data-testid="expedition-lead">
      <NotForNavigationBanner lang={lang} emphasis />
      <header className="space-y-1">
        <h3 className="text-sm font-medium">{copy.title}</h3>
        <p className="text-m-fg2">{copy.intro}</p>
      </header>

      <section className="space-y-2" data-testid="safe-haven">
        <h3 className="text-sm font-medium">{copy.safeHavenTitle}</h3>
        <p className="text-m-fg2">{copy.safeHavenBody}</p>
        <label className="block text-m-fg2">
          {copy.radius}
          <input
            className="m-field mt-1"
            type="number"
            min="1"
            max="200"
            step="1"
            value={radius}
            onChange={(event) => setRadius(event.target.value)}
            data-testid="haven-radius"
          />
        </label>
        <PlacesStatus
          state={loaded.ports}
          label={copy.ports}
          loadingText={copy.portsLoading}
          errorText={copy.portsError}
          copy={copy}
          places={places}
          onRetry={retryPorts}
          testId="haven-ports-status"
        />
        <PlacesStatus
          state={loaded.marinas}
          label={copy.marinas}
          loadingText={copy.marinasLoading}
          errorText={copy.marinasError}
          copy={copy}
          places={places}
          onRetry={retryMarinas}
          testId="haven-marinas-status"
        />
        {truncated && <p className="text-amberx">{copy.truncated}</p>}
        {harboursSettled && harbours.length === 0 && <p>{copy.noHarbours}</p>}
        <ul className="space-y-2">
          {harbours.map((harbour) => (
            <li
              key={`${harbour.type}-${harbour.id}`}
              data-testid={`haven-${harbour.type}-${harbour.id}`}
            >
              <p className="font-medium">
                {harbour.name} · {harbour.type === "port" ? copy.port : copy.marina}
              </p>
              <p className="font-mono text-m-fg2">
                {copy.coordinates}: {formatDegrees(harbour.lat)}°, {formatDegrees(harbour.lon)}°
              </p>
              <p>
                <span className="text-m-fg3">{copy.distance}</span>: {harbour.distanceKm.toFixed(2)}{" "}
                km
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2" data-testid="watermaker-audit">
        <h3 className="text-sm font-medium">{copy.watermakerTitle}</h3>
        <p className="text-m-fg2">{copy.watermakerBody}</p>
        {loaded.salt.status !== "ok" && (
          <SourceLine
            text={loaded.salt.status === "error" ? copy.saltError : copy.saltLoading}
            retryLabel={copy.retry}
            onRetry={loaded.salt.status === "error" ? retrySalt : undefined}
            testId="watermaker-salt-status"
          />
        )}
        {loaded.salt.status === "ok" && !salinity && <p>{copy.noConductance}</p>}
        {salinity && (
          <p data-testid="watermaker-salinity">
            <span className="text-m-fg3">{copy.derived}</span> ·{" "}
            {salinity.practicalSalinity.toFixed(3)} · {salinity.siteId}
          </p>
        )}
        <label className="block text-m-fg2">
          {copy.intakeThreshold}
          <input
            className="m-field mt-1"
            type="number"
            min="0"
            max="42"
            step="0.1"
            value={intake}
            onChange={(event) => setIntake(event.target.value)}
            data-testid="intake-threshold"
          />
        </label>
        <label className="block text-m-fg2">
          {copy.productThreshold}
          <input
            className="m-field mt-1"
            type="number"
            min="0"
            step="1"
            value={product}
            onChange={(event) => setProduct(event.target.value)}
            data-testid="product-threshold"
          />
        </label>
        <p className="text-m-fg3">
          {product.trim() === "" ? copy.thresholdUnset : `${copy.productThreshold}: ${product}`}
        </p>
        {salinity && intakeNumber != null && Number.isFinite(intakeNumber) && (
          <p data-testid="watermaker-comparison">
            {salinity.practicalSalinity >= intakeNumber ? copy.atOrAbove : copy.below}
          </p>
        )}
        {salinity && (intakeNumber == null || !Number.isFinite(intakeNumber)) && (
          <p>{copy.thresholdUnset}</p>
        )}
        <div data-testid="fieldkit-audit">
          <h4 className="font-medium">{copy.fieldkitTitle}</h4>
          {loaded.fieldkit.status === "outside" && <p>{copy.fieldkitOutside}</p>}
          {(loaded.fieldkit.status === "loading" || loaded.fieldkit.status === "error") && (
            <SourceLine
              text={loaded.fieldkit.status === "error" ? copy.fieldkitError : copy.fieldkitLoading}
              retryLabel={copy.retry}
              onRetry={loaded.fieldkit.status === "error" ? retryFieldkit : undefined}
              testId="fieldkit-status"
            />
          )}
          {loaded.fieldkit.status === "ok" && fieldkit?.depth?.value == null && (
            <p>{copy.fieldkitEmpty}</p>
          )}
          {fieldkit?.depth?.value != null && (
            <p>
              <span className="text-m-fg3">{copy.measured}</span> · {copy.fieldkitDepth}:{" "}
              <span className="font-mono">
                {fieldkit.depth.value} {fieldkit.depth.unit ?? ""}
              </span>
            </p>
          )}
        </div>
      </section>

      {journeyRanking && topSources.length > 0 && (
        <section className="space-y-2" data-testid="top-sources-leg">
          <h3 className="text-sm font-medium">
            {lang === "fr" ? "Sources clés pour ce tronçon" : "Top sources for this leg"}
          </h3>
          <p className="text-m-fg2 text-xs">
            {lang === "fr"
              ? "Les 4 modules/sources les plus pertinents pour cette étape d'expédition, avec leur justification terrain."
              : "The 4 most relevant modules/sources for this expedition leg, with their ground-truth justifications."}
          </p>
          <ul className="space-y-1.5">
            {topSources.map((entry) => (
              <li
                key={`${entry.type}-${entry.id}`}
                className="flex items-start gap-2 p-2 rounded border border-m-line bg-m-shell/40"
              >
                <JourneyRelevanceBadge entry={entry} lang={lang} />
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">
                    {lang === "fr" ? entry.labelFr : entry.labelEn}
                    <span className="ml-2 text-[10px] font-normal text-m-fg3">
                      (
                      {entry.type === "module"
                        ? lang === "fr"
                          ? "module"
                          : "module"
                        : lang === "fr"
                          ? "source"
                          : "source"}
                      )
                    </span>
                  </p>
                  <p className="text-[11px] text-m-fg2 truncate">
                    Score: {entry.score}/100 · {entry.reasons[lang].slice(0, 2).join(" · ")}
                    {entry.reasons[lang].length > 2 && " …"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section data-testid="demo-vessel">
        <h3 className="text-sm font-medium">{copy.vesselTitle}</h3>
        <p>{vesselPreset.vesselName}</p>
        <p data-testid="demo-vessel-label">{vesselLabel}</p>
      </section>

      <OptionalSlot
        title={copy.m2Title}
        value={stormSurge}
        testId="module-m2"
        pending={copy.m2Pending}
      />
      <OptionalSlot title={copy.m8Title} value={m8} testId="module-m8" pending={copy.m8Pending} />
    </div>
  );
}
