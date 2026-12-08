import { useEffect, useState } from "react";
import { expeditionCopy } from "../../i18n/ops/expedition";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { DEMO_VESSEL_LABEL, LEOPARD_46_DEMO_PRESET } from "@/lib/demo-vessel";
import { fieldkitRelayPath } from "@/lib/ai-brief-ledger";
import { harbourRows, runSaltIntrusionCompute } from "@/lib/salt-intrusion";
import { placeSnapshotQuery } from "../../lib/placeSnapshotRequests";
import { formatDegrees } from "../../lib/formatDegrees";

function placeSnapshotUrl(preset, type) {
  return `/api/place-snapshot?${new URLSearchParams(placeSnapshotQuery({ preset, type }))}`;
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

function OptionalSlot({ title, value, copy, testId }) {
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
        <p data-testid={`${testId}-pending`}>{copy.notAvailableYet}</p>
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
  const [radius, setRadius] = useState(25);
  const [intake, setIntake] = useState("");
  const [product, setProduct] = useState("");
  const [loaded, setLoaded] = useState(
    sources ? { status: "ok", ...sources } : { status: "loading" },
  );

  useEffect(() => {
    if (sources) {
      setLoaded({ status: "ok", ...sources });
      return undefined;
    }
    const controller = new AbortController();
    setLoaded({ status: "loading" });
    const fieldkitPath = fieldkitRelayPath(place, preset);
    const read = async (response) => {
      if (!response) return { ok: true, body: null };
      const body = await response.json();
      return { ok: response.ok, body };
    };
    Promise.all([
      fetch(placeSnapshotUrl(preset, "port"), { signal: controller.signal }).then(read),
      fetch(placeSnapshotUrl(preset, "marina"), { signal: controller.signal }).then(read),
      fetch(
        `/api/salt-intrusion?${new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) })}`,
        { signal: controller.signal },
      ).then(read),
      fieldkitPath
        ? fetch(fieldkitPath, { signal: controller.signal }).then(read)
        : Promise.resolve({ ok: true, body: null }),
    ])
      .then(([ports, marinas, salt, fieldkit]) => {
        if (controller.signal.aborted) return;
        setLoaded({
          status: "ok",
          ports: ports.ok ? snapshotFeatures(ports.body, "port") : [],
          marinas: marinas.ok ? snapshotFeatures(marinas.body, "marina") : [],
          truncated: Boolean(ports.body?.snapshot?.truncated || marinas.body?.snapshot?.truncated),
          salt: salt.ok ? salt.body : null,
          fieldkit: fieldkit.ok ? fieldkit.body : null,
          fieldkitCovered: Boolean(fieldkitPath),
          harbourError: !ports.ok || !marinas.ok,
          saltError: !salt.ok,
        });
      })
      .catch((error) => {
        if (!controller.signal.aborted && error.name !== "AbortError") {
          setLoaded({
            status: "error",
            ports: [],
            marinas: [],
            salt: null,
            fieldkit: null,
            fieldkitCovered: Boolean(fieldkitPath),
            harbourError: true,
            saltError: true,
            truncated: false,
          });
        }
      });
    return () => controller.abort();
  }, [sources, place, preset]);

  const harbours = harbourRows(
    place,
    [...(loaded.ports ?? []), ...(loaded.marinas ?? [])],
    Number(radius),
  );
  const salinity = loaded.salt
    ? runSaltIntrusionCompute(loaded.salt, null).salinities.find(
        (row) => row.practicalSalinity != null,
      )
    : null;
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
        {loaded.status === "loading" && <p>{copy.loading}</p>}
        {loaded.harbourError && <p role="alert">{copy.harbourError}</p>}
        {loaded.truncated && <p className="text-amberx">{copy.truncated}</p>}
        {loaded.status === "ok" && harbours.length === 0 && <p>{copy.noHarbours}</p>}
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
        {loaded.saltError && <p role="alert">{copy.saltError}</p>}
        {loaded.status === "loading" && <p>{copy.saltLoading}</p>}
        {!loaded.saltError && loaded.status === "ok" && !salinity && <p>{copy.noConductance}</p>}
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
          {loaded.fieldkitCovered === false && <p>{copy.fieldkitOutside}</p>}
          {loaded.fieldkitCovered && loaded.fieldkit?.depth?.value == null && (
            <p>{copy.fieldkitEmpty}</p>
          )}
          {loaded.fieldkit?.depth?.value != null && (
            <p>
              <span className="text-m-fg3">{copy.measured}</span> · {copy.fieldkitDepth}:{" "}
              <span className="font-mono">
                {loaded.fieldkit.depth.value} {loaded.fieldkit.depth.unit ?? ""}
              </span>
            </p>
          )}
        </div>
      </section>

      <section data-testid="demo-vessel">
        <h3 className="text-sm font-medium">{copy.vesselTitle}</h3>
        <p>{vesselPreset.vesselName}</p>
        <p data-testid="demo-vessel-label">{vesselLabel}</p>
      </section>

      <OptionalSlot title={copy.m2Title} value={stormSurge} copy={copy} testId="module-m2" />
      <OptionalSlot title={copy.m8Title} value={m8} copy={copy} testId="module-m8" />
    </div>
  );
}
