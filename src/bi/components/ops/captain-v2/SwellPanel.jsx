import { captainCopy } from "../../../i18n/ops/captain-v2";
import { formatUtc } from "../../../lib/formatUtc";
import { NotForNavigation } from "./Banner";

// Reasons that only say "the buoy sent nothing here". A row or group with only
// these reads as plain "no value" instead of naming the reason on every line.
const PLAIN_MISSING = new Set(["ndbc-missing", "empty", "missing", "non-numeric"]);

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
}

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function formatQuantity(lang, value, unit) {
  const shown = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
    maximumFractionDigits: 4,
  }).format(value);
  return unit ? `${shown} ${unit}` : shown;
}

function reasonLabel(copy, reason) {
  return copy.reasons[reason] ?? copy.reasons.missing;
}

function isPlain(reason) {
  return reason == null || PLAIN_MISSING.has(reason);
}

/** Steepness is published as a category word (VERY_STEEP …). Show it in plain words, never the raw token. */
function steepnessItem(lang, copy, snapshot) {
  const base = { key: "steepness", label: copy.steepness, testId: "swell-steepness" };
  if (isNumber(snapshot.steepness))
    return { ...base, shown: formatQuantity(lang, snapshot.steepness) };
  const raw = snapshot.steepnessRaw;
  if (raw && copy.steepnessWords[raw]) return { ...base, shown: copy.steepnessWords[raw] };
  if (raw && raw !== "N/A") return { ...base, shown: null, reason: "unknown-category" };
  return { ...base, shown: null, reason: snapshot.steepnessReason };
}

function quantityItem(lang, key, label, value, reason, unit, testId) {
  return {
    key,
    label,
    testId,
    shown: isNumber(value) ? formatQuantity(lang, value, unit) : null,
    reason,
  };
}

function missingText(copy, items) {
  const parts = items.map((item) => {
    if (item.reason === "unknown-category") return `${item.label} (${copy.steepnessUnknown})`;
    return isPlain(item.reason) ? item.label : `${item.label} (${reasonLabel(copy, item.reason)})`;
  });
  return `${copy.notReported}${copy.colon}${parts.join(" · ")}.`;
}

function emptyText(copy, items, plainSentence, becauseLabel) {
  const reasons = [
    ...new Set(items.map((item) => item.reason).filter((reason) => !isPlain(reason))),
  ];
  if (!reasons.length) return plainSentence;
  return `${becauseLabel}${copy.colon}${reasons.map((reason) => (reason === "unknown-category" ? copy.steepnessUnknown : reasonLabel(copy, reason))).join("; ")}.`;
}

/**
 * One source row (realtime report or spectrum file). Values it has are listed with
 * the row's time. Missing values collapse into one line. A row with no values is one sentence.
 */
function SourceGroup({ testId, title, time, items, empty, copy }) {
  const shown = items.filter((item) => item.shown != null);
  const missing = items.filter((item) => item.shown == null);
  if (!shown.length) {
    return (
      <p data-testid={`${testId}-empty`} data-tag="absent">
        {empty}
      </p>
    );
  }
  return (
    <div className="space-y-1" data-testid={testId}>
      <p className="text-m-fg2">
        {title} · {time ?? copy.timeUnknown}
      </p>
      {shown.map((item) => (
        <p key={item.key}>
          {item.label}:{" "}
          <span data-testid={item.testId} data-tag="value">
            {item.shown}
          </span>
        </p>
      ))}
      {missing.length ? (
        <p className="text-m-fg2" data-testid={`${testId}-missing`}>
          {missingText(copy, missing)}
        </p>
      ) : null}
    </div>
  );
}

export function SwellPanel({ lang = "en", snapshot = null, embedded = false }) {
  const copy = captainCopy(lang);
  const body = snapshot ? (
    <SwellBody lang={lang} copy={copy} snapshot={snapshot} />
  ) : (
    <p>{copy.noObservation}</p>
  );
  return (
    <section className="space-y-2 text-xs text-m-fg" data-testid="captain-swell">
      <h3 className="text-sm font-medium">{copy.swellTitle}</h3>
      {embedded ? null : <NotForNavigation lang={lang} />}
      {body}
    </section>
  );
}

function SwellBody({ lang, copy, snapshot }) {
  const latestTime = snapshot.latestTime ? formatUtc(snapshot.latestTime, lang) : null;
  const specTime = snapshot.specTime ? formatUtc(snapshot.specTime, lang) : null;
  const latest = [
    quantityItem(
      lang,
      "wave",
      copy.waveHeight,
      snapshot.waveHeightM,
      snapshot.waveHeightReason,
      "m",
      "swell-wave-height",
    ),
    quantityItem(
      lang,
      "period",
      copy.dominantPeriod,
      snapshot.periodS,
      snapshot.periodReason,
      "s",
      "swell-period",
    ),
  ];
  const spec = [
    quantityItem(
      lang,
      "spec",
      copy.specWaveHeight,
      snapshot.specWaveHeightM,
      snapshot.specWaveHeightReason,
      "m",
      "spec-wave-height",
    ),
    quantityItem(
      lang,
      "swellHeight",
      copy.swellHeight,
      snapshot.swellHeightM,
      snapshot.swellHeightReason,
      "m",
      "swell-height",
    ),
    quantityItem(
      lang,
      "swellPeriod",
      copy.swellPeriod,
      snapshot.swellPeriodS,
      snapshot.swellPeriodReason,
      "s",
      "swell-period-spec",
    ),
    steepnessItem(lang, copy, snapshot),
  ];
  const anyValue = [...latest, ...spec].some((item) => item.shown != null);
  if (!anyValue && !snapshot.stationId && !snapshot.stationName) {
    const reason = snapshot.waveHeightReason;
    return (
      <p data-testid="swell-unavailable" data-tag="absent">
        {isPlain(reason)
          ? `${copy.swellUnavailable}.`
          : `${copy.swellUnavailable}${copy.colon}${reasonLabel(copy, reason)}.`}
      </p>
    );
  }
  const latestHasValue = latest.some((item) => item.shown != null);
  const power = isNumber(snapshot.powerKwPerM)
    ? formatQuantity(lang, snapshot.powerKwPerM, "kW/m")
    : null;
  const distance = isNumber(snapshot.stationDistanceKm)
    ? new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 1 }).format(
        snapshot.stationDistanceKm,
      )
    : null;
  return (
    <>
      <p data-testid="swell-station">
        {copy.station}: {snapshot.stationName ?? copy.noValue}
        {snapshot.stationId ? ` (${snapshot.stationId})` : ""}
        {distance ? ` · ${fill(copy.stationDistance, { km: distance })}` : ""}
      </p>
      <SourceGroup
        testId="swell-latest"
        title={copy.latestTitle}
        time={latestTime}
        items={latest}
        copy={copy}
        empty={emptyText(
          copy,
          latest,
          latestTime ? fill(copy.latestEmptyAt, { time: latestTime }) : copy.latestEmpty,
          copy.latestEmptyBecause,
        )}
      />
      {power ? (
        <>
          <p>
            {copy.derivedPower}:{" "}
            <span data-testid="swell-power" data-tag="value">
              {power}
            </span>
          </p>
          <p className="text-m-fg2">{copy.periodNote}</p>
        </>
      ) : latestHasValue ? (
        <p className="text-m-fg2" data-testid="swell-power-absent">
          {copy.powerNeedsBoth}
        </p>
      ) : null}
      <SourceGroup
        testId="swell-spectrum"
        title={copy.specTitle}
        time={specTime}
        items={spec}
        copy={copy}
        empty={emptyText(
          copy,
          spec,
          specTime ? fill(copy.specEmptyAt, { time: specTime }) : copy.specEmpty,
          copy.specEmptyBecause,
        )}
      />
    </>
  );
}
