import { useState } from "react";
import { captainCopy } from "../../../i18n/ops/captain-v2";
import { parseDraftNumber } from "../../../lib/useDraftNumber";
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

export function FlushHazard({ lang = "en", snapshot = null, embedded = false }) {
  const copy = captainCopy(lang);
  const [thresholdText, setThresholdText] = useState("");
  const trimmed = thresholdText.trim();
  const threshold = trimmed === "" ? null : parseDraftNumber(trimmed);
  const thresholdOk = threshold != null && Number.isFinite(threshold);
  const compared = snapshot?.fluxTPerDay != null ? snapshot.fluxTPerDay : snapshot?.proxy;
  let comparison = null;
  if (thresholdOk && compared != null && Number.isFinite(compared)) {
    comparison =
      compared > threshold
        ? copy.aboveThreshold
        : compared < threshold
          ? copy.belowThreshold
          : copy.equalThreshold;
  }
  return (
    <section className="space-y-2 text-xs text-m-fg" data-testid="captain-flush">
      <h3 className="text-sm font-medium">{copy.flushTitle}</h3>
      {embedded ? null : <NotForNavigation lang={lang} />}
      <p className="text-m-fg2">{copy.notDebris}</p>
      <p className="text-m-fg2">{copy.notShoreline}</p>
      <p className="text-m-fg2">{copy.noConversion}</p>
      {!snapshot && <p>{copy.noObservation}</p>}
      {snapshot && (
        <>
          {snapshot.siteId ? (
            <p data-testid="flush-gauge">
              {copy.gauge}: {snapshot.siteName ?? copy.noValue} ({snapshot.siteId})
              {snapshot.distanceKm != null
                ? ` · ${copy.distance} ${formatQuantity(lang, snapshot.distanceKm)} km`
                : ""}
            </p>
          ) : null}
          {snapshot.siteId ? <p className="text-m-fg2">{copy.nearestGaugeNote}</p> : null}
          <p>
            {copy.turbidity}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="flush-turbidity"
              value={snapshot.turbidity}
              reason={snapshot.turbidityReason}
              unit={snapshot.turbidityUnit ?? ""}
            />
          </p>
          <p>
            {copy.discharge}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={snapshot.dischargeM3s}
              reason={snapshot.dischargeReason}
              unit="m³/s"
            />
          </p>
          <p>
            {copy.ssc}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="flush-ssc"
              value={snapshot.sscMgPerL}
              reason={snapshot.sscReason ?? "ssc-not-in-realtime"}
              unit="mg/L"
            />
          </p>
          <p>
            {copy.proxy}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="flush-proxy"
              value={snapshot.proxy}
              reason={snapshot.proxyReason}
            />
          </p>
          <p>
            {copy.flux}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="flush-flux"
              value={snapshot.fluxTPerDay}
              reason={snapshot.fluxReason ?? "ssc-not-in-realtime"}
              unit="t/day"
            />
          </p>
          <label className="block">
            {copy.threshold}
            <input
              className="m-field mt-1"
              data-testid="flush-threshold"
              value={thresholdText}
              onChange={(event) => setThresholdText(event.target.value)}
              inputMode="decimal"
            />
          </label>
          <p className="text-m-fg2">{copy.thresholdHint}</p>
          {comparison && <p data-testid="flush-comparison">{comparison}</p>}
        </>
      )}
    </section>
  );
}
