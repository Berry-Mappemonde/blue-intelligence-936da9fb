import { captainCopy } from "../../../i18n/ops/captain-v2";
import { NotForNavigation } from "./Banner";

function formatQuantity(lang, value) {
  if (value == null || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
    maximumFractionDigits: 4,
  }).format(value);
}

function Quantity({ lang, copy, value, reason, testId, unit }) {
  const shown = formatQuantity(lang, value);
  const label = reason ? (copy.reasons[reason] ?? reason) : copy.noValue;
  return (
    <span data-testid={testId} data-tag={shown == null ? "absent" : "value"}>
      {shown == null ? `${copy.noValue} · ${label}` : `${shown}${unit ? ` ${unit}` : ""}`}
    </span>
  );
}

export function SwellPanel({ lang = "en", snapshot = null, embedded = false }) {
  const copy = captainCopy(lang);
  return (
    <section className="space-y-2 text-xs text-m-fg" data-testid="captain-swell">
      <h3 className="text-sm font-medium">{copy.swellTitle}</h3>
      {embedded ? null : <NotForNavigation lang={lang} />}
      {!snapshot && <p>{copy.noObservation}</p>}
      {snapshot && (
        <>
          <p className="text-m-fg2">{copy.periodNote}</p>
          <p>
            {copy.station}: {snapshot.stationName ?? copy.noValue}{" "}
            {snapshot.stationId ? `(${snapshot.stationId})` : ""}
          </p>
          <p>
            {copy.waveHeight}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="swell-wave-height"
              value={snapshot.waveHeightM}
              reason={snapshot.waveHeightReason}
              unit="m"
            />
          </p>
          <p>
            {copy.dominantPeriod}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={snapshot.periodS}
              reason={snapshot.periodReason}
              unit="s"
            />
          </p>
          <p>
            {copy.swellHeight}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="swell-height"
              value={snapshot.swellHeightM}
              reason={snapshot.swellHeightReason}
              unit="m"
            />
          </p>
          <p>
            {copy.swellPeriod}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={snapshot.swellPeriodS}
              reason={snapshot.swellPeriodReason}
              unit="s"
            />
          </p>
          <p>
            {copy.steepness}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={snapshot.steepness}
              reason={snapshot.steepnessReason}
            />{" "}
            {snapshot.steepnessRaw ? (
              <span data-testid="steepness-raw">{snapshot.steepnessRaw}</span>
            ) : null}
          </p>
          <p>
            {copy.specWaveHeight}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="spec-wave-height"
              value={snapshot.specWaveHeightM}
              reason={snapshot.specWaveHeightReason}
              unit="m"
            />
          </p>
          <p>
            {copy.derivedPower}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="swell-power"
              value={snapshot.powerKwPerM}
              reason={snapshot.powerReason ?? "power-missing"}
              unit="kW/m"
            />
          </p>
        </>
      )}
    </section>
  );
}
