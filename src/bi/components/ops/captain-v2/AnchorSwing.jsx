import { useState } from "react";
import { anchorSwingRadiusM, angleDeltaDeg, speedRatio } from "@/lib/sediment-budget";
import { captainCopy } from "../../../i18n/ops/captain-v2";
import { parseDraftNumber } from "../../../lib/useDraftNumber";
import { OpenMeteoAttribution } from "../../OpenMeteoAttribution";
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

export function AnchorSwing({ lang = "en", snapshot = null, embedded = false }) {
  const copy = captainCopy(lang);
  const [rodeText, setRodeText] = useState("");
  const rode = rodeText.trim() === "" ? null : parseDraftNumber(rodeText);
  const radius = anchorSwingRadiusM(Number.isFinite(rode) ? rode : null);
  const adcp = snapshot?.adcpMps;
  const marine = snapshot?.marineMps;
  const usesAdcp = adcp != null && Number.isFinite(adcp);
  const current = usesAdcp ? adcp : marine;
  const currentDir = usesAdcp ? snapshot?.adcpDirDeg : snapshot?.marineDirDeg;
  const ratio = speedRatio(snapshot?.windMps ?? null, current ?? null);
  let ratioReason = null;
  if (snapshot && ratio == null) {
    if (snapshot.windMps == null) ratioReason = snapshot.windReason ?? "wind-missing";
    else if (current == null)
      ratioReason = usesAdcp ? snapshot.adcpReason : (snapshot.marineReason ?? "current-missing");
    else if (!(current > 0)) ratioReason = "current-zero";
    else ratioReason = "current-missing";
  }
  const delta = angleDeltaDeg(snapshot?.windDirDeg ?? null, currentDir ?? null);
  return (
    <section className="space-y-2 text-xs text-m-fg" data-testid="captain-anchor">
      <h3 className="text-sm font-medium">{copy.anchorTitle}</h3>
      {embedded ? null : <NotForNavigation lang={lang} />}
      <p className="text-m-fg2">
        {copy.notDepth} {copy.etopoNotUsed}
      </p>
      {!snapshot && <p>{copy.noObservation}</p>}
      {snapshot && (
        <>
          <p>
            {copy.wind}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-wind"
              value={snapshot.windMps}
              reason={snapshot.windReason}
              unit="m/s"
            />{" "}
            ·{" "}
            <Quantity
              lang={lang}
              copy={copy}
              value={snapshot.windDirDeg}
              reason={snapshot.windDirReason}
              unit="degT"
            />
          </p>
          <p>
            {copy.adcp}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-adcp"
              value={snapshot.adcpMps}
              reason={snapshot.adcpReason ?? "not-published"}
              unit="m/s"
            />
          </p>
          <p>
            {copy.marineCurrent}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-marine"
              value={snapshot.marineMps}
              reason={snapshot.marineReason}
              unit="m/s"
            />{" "}
            {snapshot.marineRaw != null && (
              <span>
                ({formatQuantity(lang, snapshot.marineRaw)} {snapshot.marineUnit})
              </span>
            )}
          </p>
          <p className="text-m-fg2">{copy.ratioShowsBoth}</p>
          <p>
            {copy.ratio}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-ratio"
              value={ratio}
              reason={ratioReason}
            />
          </p>
          {ratio != null && (
            <p className="text-m-fg2">{usesAdcp ? copy.ratioUsesAdcp : copy.ratioUsesMarine}</p>
          )}
          <p>
            {copy.angleDelta}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-angle"
              value={delta}
              reason={delta == null ? "not-measured" : null}
              unit="deg"
            />
          </p>
          <label className="block">
            {copy.rode}
            <input
              className="m-field mt-1"
              data-testid="anchor-rode"
              value={rodeText}
              onChange={(event) => setRodeText(event.target.value)}
              inputMode="decimal"
            />
          </label>
          <p className="text-m-fg2">{copy.rodeHint}</p>
          <p>
            {copy.swingRadius}:{" "}
            <Quantity
              lang={lang}
              copy={copy}
              testId="anchor-radius"
              value={radius}
              reason={radius == null ? "empty" : null}
              unit="m"
            />
          </p>
        </>
      )}
      <OpenMeteoAttribution lang={lang} testId="open-meteo-attribution-anchor" />
    </section>
  );
}
