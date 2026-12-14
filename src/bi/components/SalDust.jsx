import { useEffect, useMemo, useState } from "react";
import capeL15Text from "@/lib/fixtures/aeronet-cape-san-juan-2026-nd-l15.txt?raw";
import capeL20Text from "@/lib/fixtures/aeronet-cape-san-juan-2026-nd-l20.txt?raw";
import pargueraL15Text from "@/lib/fixtures/aeronet-la-parguera-2026-nd-l15.txt?raw";
import pargueraL20Text from "@/lib/fixtures/aeronet-la-parguera-2026-nd-l20.txt?raw";
import retroText from "@/lib/fixtures/aeronet-ragged-point-2020-06-l20.txt?raw";
import barbadosText from "@/lib/fixtures/aeronet-barbados-2026-1101-1204-l15.txt?raw";
import camsJson from "@/lib/fixtures/cams-aq-sanjuan-2026-12-04.json";
import provenance from "@/lib/fixtures/sal-dust-provenance.json";
import { distanceKm, parseAeronetDaily, parseCams } from "@/lib/sal-dust";
import { buildAeronetCsv, buildCamsCsv, buildSalDustMatlab } from "@/lib/sal-dust-export";
import { salDustCopy } from "../i18n/landfall/sal-dust";
import { OpenMeteoAttribution } from "./OpenMeteoAttribution";
import NotForNavigationBanner from "./NotForNavigationBanner";
import { startSalDust } from "../salDustJob";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { formatDegrees } from "../lib/formatDegrees";
import { sourceErrorText } from "../lib/sourceErrorText";
import { parseDraftNumber } from "../lib/useDraftNumber";
import { SourceLine } from "../lib/SourceLine";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";

const ND_WINDOW = { start: "2026-11-01", end: "2026-12-31" };
const JUNE_WINDOW = { start: "2020-06-01", end: "2020-06-30" };
const FEATURED = "2026-12-04T00:00";
const NEARBY = ["Ragged_Point", "Barbados"];

const recorded = {
  capeL15: parseAeronetDaily(capeL15Text, ND_WINDOW),
  capeL20: parseAeronetDaily(capeL20Text, ND_WINDOW),
  pargueraL15: parseAeronetDaily(pargueraL15Text, ND_WINDOW),
  pargueraL20: parseAeronetDaily(pargueraL20Text, ND_WINDOW),
  retro: parseAeronetDaily(retroText, JUNE_WINDOW),
  barbados: parseAeronetDaily(barbadosText, { start: "2026-11-01", end: "2026-12-04" }),
  cams: parseCams(camsJson, null),
};

function showNum(value, missing) {
  return value == null || !Number.isFinite(value) ? missing : String(value);
}

function reasonText(copy, code) {
  if (!code) return "";
  return copy[`reason_${code}`] || code;
}

function parseVd(text) {
  if (!String(text).trim()) return { vd: null, invalid: false };
  const value = parseDraftNumber(text);
  if (!Number.isFinite(value) || value < 0) return { vd: null, invalid: true };
  return { vd: value, invalid: false };
}

function localLabel(timeUtc, lang) {
  try {
    return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
      timeZone: "America/Puerto_Rico",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(timeUtc));
  } catch {
    return null;
  }
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function concatCsv(first, second) {
  const extra = second.trimEnd().split("\n").slice(1).join("\n");
  return `${first.trimEnd()}\n${extra}\n`;
}

function seriesInput(id, site, parsed, window) {
  return {
    id,
    site,
    windowStart: window.start,
    windowEnd: window.end,
    days: parsed.rows.map((row) => ({
      date: row.date,
      aod440: row.aod440,
      angstrom440_870: row.angstrom440_870,
    })),
  };
}

function hourInputs(hours) {
  return hours.map((hour) => ({
    id: hour.timeUtc || hour.rawTime,
    timeUtc: hour.timeUtc,
    dustUgM3: hour.dustUgM3,
  }));
}

function roleLabel(copy, role) {
  if (role === "forecast") return copy.forecast;
  if (role === "at_or_before_fetch") return copy.modelHour;
  return copy.unlabelledHour;
}

function EpisodeCell({ copy, episode, reason }) {
  if (episode === true) return <span className="text-m-fg">{copy.episodeYes}</span>;
  if (episode === false) return <span className="text-m-fg2">{copy.episodeNo}</span>;
  return (
    <span className="text-m-fg2">
      {copy.episodeUnknown}
      {reason ? ` · ${reasonText(copy, reason)}` : ""}
    </span>
  );
}

function DayTable({ copy, rows, screenDays, testIdForDate }) {
  const byDate = new Map((screenDays || []).map((day) => [day.date, day]));
  return (
    <div className="max-h-52 overflow-auto border border-m-line-soft rounded">
      <table className="w-full text-left text-[11px]">
        <thead className="text-m-fg3">
          <tr>
            <th className="px-2 py-1 font-medium">Date</th>
            <th className="px-2 py-1 font-medium">{copy.aod440}</th>
            <th className="px-2 py-1 font-medium">{copy.angstrom}</th>
            <th className="px-2 py-1 font-medium">{copy.episodeHeading}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const flagged = byDate.get(row.date);
            return (
              <tr
                key={`${row.site}-${row.date}`}
                data-testid={testIdForDate?.(row.date)}
                className="border-t border-m-line-soft"
              >
                <td className="px-2 py-1 font-mono">
                  {row.date}
                  {row.outsideRequestedWindow ? ` · ${copy.outsideWindow}` : ""}
                </td>
                <td className="px-2 py-1 font-mono">
                  {showNum(row.aod440, copy.missing)}
                  {row.aod440Reason ? ` · ${reasonText(copy, row.aod440Reason)}` : ""}
                </td>
                <td className="px-2 py-1 font-mono">
                  {showNum(row.angstrom440_870, copy.missing)}
                  {row.angstromReason ? ` · ${reasonText(copy, row.angstromReason)}` : ""}
                </td>
                <td className="px-2 py-1">
                  {flagged ? (
                    <EpisodeCell copy={copy} episode={flagged.episode} reason={flagged.reason} />
                  ) : (
                    copy.loading
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Counts({ copy, screen }) {
  if (!screen) return <p className="text-[11px] text-m-fg2">{copy.loading}</p>;
  return (
    <p className="text-[11px] text-m-fg2" data-testid={`sal-${screen.id}-counts`}>
      <span data-testid={`sal-${screen.id}-episode-count`}>
        {copy.episodeCount}: {screen.episodeCount}
      </span>
      {" · "}
      {copy.notEpisodeCount}: {screen.notEpisodeCount}
      {" · "}
      {copy.unclassifiedCount}: {screen.unclassifiedCount}
    </p>
  );
}

function GapList({ copy, absentDays, testId }) {
  if (absentDays == null) return null;
  if (!absentDays.length) return <p className="text-[11px] text-m-fg2">{copy.gapsNone}</p>;
  return (
    <details className="text-[11px] text-m-fg2">
      <summary>
        {copy.gaps}: {absentDays.length}
      </summary>
      <p className="font-mono break-words mt-1" data-testid={testId}>
        {absentDays.join(", ")}
      </p>
    </details>
  );
}

export default function SalDust({ place, lang }) {
  const copy = salDustCopy(lang);
  const ledger = useLandfallLedgerOptional();
  const [vdText, setVdText] = useState("");
  const vdState = parseVd(vdText);
  const [recordedScreen, setRecordedScreen] = useState(null);
  const [liveScreen, setLiveScreen] = useState(null);
  const [workerError, setWorkerError] = useState(false);
  const [liveAttempt, setLiveAttempt] = useState(0);
  const [live, setLive] = useState({
    status: "loading",
    cape15: null,
    cape20: null,
    par15: null,
    par20: null,
    cams: null,
    error: "",
  });
  const [nearby, setNearby] = useState({});
  const featured = recorded.cams.hours.find((hour) => hour.timeUtc?.startsWith(FEATURED)) ?? null;
  const featuredLocal = featured?.timeUtc ? localLabel(featured.timeUtc, lang) : null;

  const recordedJob = useMemo(
    () => ({
      series: [
        seriesInput("capeL15", "Cape_San_Juan", recorded.capeL15, ND_WINDOW),
        seriesInput("pargueraL15", "La_Parguera", recorded.pargueraL15, ND_WINDOW),
        seriesInput("retro", "Ragged_Point", recorded.retro, JUNE_WINDOW),
      ],
      hours: hourInputs(recorded.cams.hours),
      vdMPerS: vdState.invalid ? Number.NaN : vdState.vd,
    }),
    [vdState.vd, vdState.invalid],
  );

  useEffect(() => {
    const run = startSalDust(recordedJob);
    let alive = true;
    run.promise
      .then((result) => {
        if (alive) setRecordedScreen(result);
      })
      .catch((error) => {
        if (alive && error?.message !== "CANCELLED") setWorkerError(true);
      });
    return () => {
      alive = false;
      run.cancel();
    };
  }, [recordedJob]);

  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const jobs = [
      ["cape15", "/api/aeronet?site=Cape_San_Juan&level=1.5&season=2026-nd"],
      ["cape20", "/api/aeronet?site=Cape_San_Juan&level=2.0&season=2026-nd"],
      ["par15", "/api/aeronet?site=La_Parguera&level=1.5&season=2026-nd"],
      ["par20", "/api/aeronet?site=La_Parguera&level=2.0&season=2026-nd"],
      [
        "cams",
        `/api/cams-aq?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`,
      ],
    ];
    setLive({
      status: "loading",
      cape15: null,
      cape20: null,
      par15: null,
      par20: null,
      cams: null,
      error: "",
    });
    Promise.all(
      jobs.map(async ([key, path]) => {
        const response = await fetch(path, {
          signal: bounded.signal,
          headers: { Accept: "application/json" },
        });
        const body = await response.json().catch(() => null);
        return [key, response.ok ? body : { error: body?.error?.code || "UPSTREAM_OUTAGE" }];
      }),
    )
      .then((entries) => {
        if (controller.signal.aborted) return;
        const next = {
          status: "ok",
          cape15: null,
          cape20: null,
          par15: null,
          par20: null,
          cams: null,
          error: "",
        };
        for (const [key, body] of entries) next[key] = body;
        if (entries.some(([, body]) => body?.error))
          next.error = entries.find(([, body]) => body?.error)?.[1]?.error || "UPSTREAM_OUTAGE";
        setLive(next);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLive((prev) => ({
          ...prev,
          status: "error",
          error: bounded.signal.aborted ? "TIMEOUT" : "UPSTREAM_OUTAGE",
        }));
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [place.lat, place.lon, liveAttempt]);

  const liveJob = useMemo(() => {
    const series = [];
    if (live.cape15?.rows)
      series.push(seriesInput("liveCape", "Cape_San_Juan", live.cape15, ND_WINDOW));
    if (live.par15?.rows)
      series.push(seriesInput("liveParguera", "La_Parguera", live.par15, ND_WINDOW));
    const hours = Array.isArray(live.cams?.hours) ? hourInputs(live.cams.hours) : [];
    return { series, hours, vdMPerS: vdState.invalid ? Number.NaN : vdState.vd };
  }, [live.cape15, live.par15, live.cams, vdState.vd, vdState.invalid]);

  useEffect(() => {
    if (!liveJob.series.length && !liveJob.hours.length) return undefined;
    const run = startSalDust(liveJob);
    let alive = true;
    run.promise
      .then((result) => {
        if (alive) setLiveScreen(result);
      })
      .catch(() => {
        if (alive) setLiveScreen(null);
      });
    return () => {
      alive = false;
      run.cancel();
    };
  }, [liveJob]);

  const recordedSeries = (id) => recordedScreen?.series?.find((entry) => entry.id === id) ?? null;
  const featuredResult =
    recordedScreen?.hours?.find((hour) => hour.timeUtc?.startsWith(FEATURED)) ?? null;
  const capeCounts = recordedSeries("capeL15");
  const retroCounts = recordedSeries("retro");

  const upsertFact = ledger?.upsertFact;
  const clearModule = ledger?.clearModule;
  useEffect(() => {
    if (!upsertFact || !clearModule || !featured) return undefined;
    const en = salDustCopy("en");
    const fr = salDustCopy("fr");
    const source = {
      id: "open-meteo-cams-recorded",
      labelEn: "Open-Meteo Air Quality / CAMS (recorded snapshot)",
      labelFr: "Open-Meteo qualité de l’air / CAMS (instantané enregistré)",
      url: provenance.files.camsSanJuan.sourceUrl,
    };
    const facts = [
      [
        "sal:cams:dust",
        en.dust,
        fr.dust,
        featured.dustUgM3,
        recorded.cams.units.dust || null,
        "measured",
      ],
      [
        "sal:cams:pm25",
        en.pm25,
        fr.pm25,
        featured.pm2_5UgM3,
        recorded.cams.units.pm2_5 || null,
        "measured",
      ],
      [
        "sal:cams:pm10",
        en.pm10,
        fr.pm10,
        featured.pm10UgM3,
        recorded.cams.units.pm10 || null,
        "measured",
      ],
      [
        "sal:cams:aod",
        en.aod550,
        fr.aod550,
        featured.aod550,
        recorded.cams.units.aerosol_optical_depth || null,
        "measured",
      ],
    ];
    for (const [factId, labelEn, labelFr, value, unit, kind] of facts) {
      upsertFact({
        moduleId: "sal-dust",
        factId,
        labelEn,
        labelFr,
        value,
        unit,
        kind: value == null ? "unavailable" : kind,
        source,
        timestampUtc: featured.timeUtc,
        caveatEn: en.recordedNote,
        caveatFr: fr.recordedNote,
      });
    }
    if (featuredResult) {
      upsertFact({
        moduleId: "sal-dust",
        factId: "sal:cams:iron",
        labelEn: en.ironLabel,
        labelFr: fr.ironLabel,
        value: featuredResult.ironUgM3,
        unit: recorded.cams.units.dust || null,
        kind: featuredResult.ironUgM3 == null ? "unavailable" : "computed",
        source: {
          id: "duce-tindale-1991",
          labelEn: "Duce & Tindale (1991) assumption",
          labelFr: "Hypothèse Duce et Tindale (1991)",
          doi: "10.4319/lo.1991.36.8.1715",
        },
        timestampUtc: featured.timeUtc,
        caveatEn: en.ironAssumption,
        caveatFr: fr.ironAssumption,
        doi: "10.4319/lo.1991.36.8.1715",
      });
      upsertFact({
        moduleId: "sal-dust",
        factId: "sal:cams:flux",
        labelEn: en.fluxLabel,
        labelFr: fr.fluxLabel,
        value: featuredResult.fluxUgM2S,
        unit: featuredResult.fluxUgM2S == null ? null : "µg/m²/s",
        kind: featuredResult.fluxUgM2S == null ? "unavailable" : "computed",
        source,
        timestampUtc: featured.timeUtc,
        caveatEn: en.vdAssumption,
        caveatFr: fr.vdAssumption,
      });
    }
    return () => clearModule("sal-dust");
  }, [upsertFact, clearModule, featured, featuredResult]);

  async function loadNearby(site) {
    setNearby((prev) => ({ ...prev, [site]: { status: "loading", body: null } }));
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    try {
      const response = await fetch(`/api/aeronet?site=${site}&level=1.5&season=2026-nd`, {
        signal: bounded.signal,
        headers: { Accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      setNearby((prev) => ({ ...prev, [site]: { status: response.ok ? "ok" : "error", body } }));
    } catch {
      setNearby((prev) => ({ ...prev, [site]: { status: "error", body: null } }));
    } finally {
      bounded.clear();
    }
  }

  const capeMeta = {
    sourceUrl: provenance.files.capeL15.sourceUrl,
    retrievedAt: provenance.retrievedAt,
  };
  const parMeta = {
    sourceUrl: provenance.files.pargueraL15.sourceUrl,
    retrievedAt: provenance.retrievedAt,
  };
  const retroMeta = {
    sourceUrl: provenance.files.ragged2020.sourceUrl,
    retrievedAt: provenance.retrievedAt,
  };
  const camsMeta = {
    sourceUrl: provenance.files.camsSanJuan.sourceUrl,
    retrievedAt: provenance.retrievedAt,
  };
  const siteDistance = (parsed) => {
    const row = parsed.rows.find((item) => item.latitude != null && item.longitude != null);
    if (!row) return null;
    const km = distanceKm(place.lat, place.lon, row.latitude, row.longitude);
    return km == null ? null : { km, latitude: row.latitude, longitude: row.longitude };
  };

  return (
    <section
      className="pt-2 space-y-3 text-xs text-m-fg"
      data-testid="place-section-sal-dust"
      lang={lang === "fr" ? "fr" : "en"}
    >
      <NotForNavigationBanner lang={lang} testId="sal-not-for-navigation" />
      <div data-testid="sal-limits" className="space-y-1 text-m-fg2">
        <h4 className="text-m-fg font-medium">{copy.limitsHeading}</h4>
        <p>{copy.lowDecember}</p>
        <p>{copy.salSeasonNote}</p>
        <p>{copy.aodProductsDiffer}</p>
        <p>{copy.uncertainty}</p>
        <p>{copy.turbidity}</p>
        <p>{copy.referenceNotPlace}</p>
      </div>

      <div className="space-y-2">
        <h4 className="font-medium">{copy.recordedHeading}</h4>
        <p className="text-m-fg2">{copy.recordedNote}</p>
        <p className="text-m-fg2">
          {copy.retrieved}: {provenance.retrievedAt}
        </p>
        <p className="text-[11px] text-m-fg3">
          {copy.citationAeronet} {copy.citationOpenMeteo}
        </p>
        <OpenMeteoAttribution lang={lang} testId="open-meteo-attribution-sal" />
        {featured && (
          <div
            className="border border-m-line rounded p-2 space-y-1"
            data-testid="sal-cams-hour-2026-12-04T00:00"
          >
            <p className="font-medium">{copy.featuredHour}</p>
            {featuredLocal && (
              <p className="text-m-fg2">
                {copy.derivedLocal}: {featuredLocal}
              </p>
            )}
            <p>
              <span className="text-m-fg3">{copy.measured}. </span>
              {copy.dust}:{" "}
              <span className="font-mono" data-testid="sal-dust-value">
                {showNum(featured.dustUgM3, copy.missing)}
              </span>{" "}
              {recorded.cams.units.dust || copy.unitMissing}
            </p>
            <p>
              {copy.pm25}:{" "}
              <span className="font-mono" data-testid="sal-pm25-value">
                {showNum(featured.pm2_5UgM3, copy.missing)}
              </span>{" "}
              {recorded.cams.units.pm2_5 || copy.unitMissing}
            </p>
            <p>
              {copy.pm10}:{" "}
              <span className="font-mono" data-testid="sal-pm10-value">
                {showNum(featured.pm10UgM3, copy.missing)}
              </span>{" "}
              {recorded.cams.units.pm10 || copy.unitMissing}
            </p>
            <p>
              {copy.aod550}:{" "}
              <span className="font-mono" data-testid="sal-aod-value">
                {showNum(featured.aod550, copy.missing)}
              </span>{" "}
              {recorded.cams.units.aerosol_optical_depth || copy.unitMissing}
            </p>
            <p className="text-m-fg2">{roleLabel(copy, featured.role)}</p>
            <p className="text-m-fg2">
              {copy.camsCell}: {showNum(recorded.cams.cell.latitude, copy.missing)},{" "}
              {showNum(recorded.cams.cell.longitude, copy.missing)}
            </p>
          </div>
        )}
        <div className="space-y-1" data-testid="sal-deposition">
          <h4 className="font-medium">{copy.depositionHeading}</h4>
          <p className="font-mono">{copy.depositionFormula}</p>
          <label className="block text-m-fg2">
            {copy.vdLabel}
            <input
              data-testid="sal-vd"
              className="mt-1 block bg-m-raised border border-m-line rounded px-2 min-h-8 text-m-fg"
              inputMode="decimal"
              value={vdText}
              onChange={(event) => setVdText(event.target.value)}
            />
          </label>
          <p className="text-m-fg2">
            {copy.vdAssumption} {copy.userAssumption}. {copy.unitCmHint}
          </p>
          {vdState.invalid && <p role="alert">{copy.vdInvalid}</p>}
          <p data-testid="sal-flux-recorded">
            {copy.fluxLabel} ({copy.derived}):{" "}
            {featuredResult ? showNum(featuredResult.fluxUgM2S, copy.missing) : copy.loading}
            {featuredResult?.fluxReason ? ` · ${reasonText(copy, featuredResult.fluxReason)}` : ""}
          </p>
          {!vdState.invalid && vdState.vd == null && <p>{copy.fluxUnset}</p>}
          {featured?.dustUgM3 === 0 && vdState.vd != null && <p>{copy.dustZero}</p>}
          <h4 className="font-medium">{copy.ironHeading}</h4>
          <p className="text-m-fg2">{copy.ironAssumption}</p>
          <p data-testid="sal-iron-recorded">
            {copy.ironLabel} ({copy.derived}):{" "}
            {featuredResult ? showNum(featuredResult.ironUgM3, copy.missing) : copy.loading}{" "}
            {featuredResult?.ironUgM3 != null ? recorded.cams.units.dust || "" : ""}
          </p>
        </div>
        {workerError && <p role="alert">{copy.workerFailed}</p>}
      </div>

      <div className="space-y-2">
        <h4 className="font-medium">
          {copy.sitesHeading} · Cape_San_Juan · {copy.level15}
        </h4>
        <p className="text-m-fg2">{copy.episodeRule}</p>
        <Counts copy={copy} screen={capeCounts} />
        <GapList copy={copy} absentDays={capeCounts?.absentDays} testId="sal-cape-gaps" />
        {siteDistance(recorded.capeL15) && (
          <p className="text-m-fg2">
            {copy.derivedDistance}: {siteDistance(recorded.capeL15).km.toFixed(1)} km (
            {copy.roundedDistance}). {recorded.capeL15.rows[0]?.latitude},{" "}
            {recorded.capeL15.rows[0]?.longitude}
          </p>
        )}
        <DayTable copy={copy} rows={recorded.capeL15.rows} screenDays={capeCounts?.days} />
        <p data-testid="sal-cape-l20">
          {copy.level20}: {recorded.capeL20.status === "no-data" ? copy.level20Empty : copy.noData}
        </p>
      </div>

      <div className="space-y-2">
        <h4 className="font-medium">La_Parguera · {copy.level15}</h4>
        <Counts copy={copy} screen={recordedSeries("pargueraL15")} />
        <DayTable
          copy={copy}
          rows={recorded.pargueraL15.rows}
          screenDays={recordedSeries("pargueraL15")?.days}
        />
        <p>
          {copy.level20}:{" "}
          {recorded.pargueraL20.status === "no-data" ? copy.level20Empty : copy.noData}
        </p>
      </div>

      <div className="space-y-2">
        <h4 className="font-medium">{copy.retrospectiveHeading}</h4>
        <p className="text-m-fg2">{copy.retrospectiveNote}</p>
        <Counts copy={copy} screen={retroCounts} />
        <DayTable
          copy={copy}
          rows={recorded.retro.rows}
          screenDays={retroCounts?.days}
          testIdForDate={(date) => (date === "2020-06-21" ? "sal-retro-day-2020-06-21" : undefined)}
        />
      </div>

      <div className="space-y-2">
        <h4 className="font-medium">{copy.nearbyHeading}</h4>
        <p className="text-m-fg2">{copy.nearbyNote}</p>
        <p data-testid="sal-barbados-recorded">
          Barbados · {copy.recordedHeading}:{" "}
          {recorded.barbados.rows.length
            ? recorded.barbados.rows.length
            : `${copy.noData} · ${copy.reason_no_table}`}
        </p>
        <p className="text-m-fg3 break-all">
          {copy.source}: {provenance.files.barbados2026.sourceUrl}
        </p>
        {NEARBY.map((site) => (
          <div key={site} className="space-y-1">
            <button type="button" className="underline text-m-fg2" onClick={() => loadNearby(site)}>
              {copy.loadSite}: {site}
            </button>
            {nearby[site]?.status === "loading" && <p>{copy.loading}</p>}
            {nearby[site]?.status === "error" && (
              <p>
                {copy.unavailable}.{" "}
                {sourceErrorText(
                  nearby[site].body?.error?.code || nearby[site].body?.error || "UPSTREAM_OUTAGE",
                  lang,
                )}
              </p>
            )}
            {nearby[site]?.status === "ok" && (
              <p>
                {site}: {nearby[site].body?.rows?.length ?? 0} · {nearby[site].body?.status}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-1" data-testid="sal-live">
        <h4 className="font-medium">{copy.liveHeading}</h4>
        <p className="text-m-fg2">{copy.liveNote}</p>
        <p className="text-m-fg2">
          {copy.livePlace}: {formatDegrees(place.lat)}, {formatDegrees(place.lon)}
        </p>
        {live.status === "loading" && !live.error && (
          <SourceLine text={copy.loading} testId="sal-live-loading" />
        )}
        {live.error && (
          <SourceLine
            text={`${copy.unavailable}. ${sourceErrorText(live.error, lang)}`}
            retryLabel={copy.retry}
            onRetry={() => setLiveAttempt((value) => value + 1)}
            testId="sal-live-error"
          />
        )}
        {live.cams?.status === "ok" && (
          <p data-testid="sal-live-cams">
            {copy.camsCell}: {showNum(live.cams.cell?.latitude, copy.missing)},{" "}
            {showNum(live.cams.cell?.longitude, copy.missing)}
            {" · "}
            {copy.queried}: {formatDegrees(live.cams.queried?.lat)},{" "}
            {formatDegrees(live.cams.queried?.lon)}
            {" · "}
            {live.cams.hours?.length ?? 0}
          </p>
        )}
        {live.cape20?.status === "no-data" && <p data-testid="sal-live-l20">{copy.level20Empty}</p>}
        {live.cape15?.rows && (
          <p data-testid="sal-live-cape">
            {copy.level15}: {live.cape15.rows.length}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="underline"
          onClick={() => downloadText("sal_dust.m", buildSalDustMatlab(), "text/plain")}
        >
          {copy.exportMatlab}
        </button>
        <button
          type="button"
          className="underline"
          onClick={() =>
            downloadText(
              "sal_aeronet_daily.csv",
              concatCsv(
                buildAeronetCsv(recorded.capeL15.rows, capeMeta),
                buildAeronetCsv(recorded.pargueraL15.rows, parMeta),
              ),
              "text/csv",
            )
          }
        >
          {copy.exportAeronet}
        </button>
        <button
          type="button"
          className="underline"
          onClick={() =>
            downloadText(
              "sal_cams_hourly.csv",
              buildCamsCsv(recorded.cams.hours, camsMeta, recorded.cams.units),
              "text/csv",
            )
          }
        >
          {copy.exportCams}
        </button>
        <button
          type="button"
          className="underline"
          onClick={() =>
            downloadText(
              "sal_aeronet_ragged_point_2020-06_l20.csv",
              buildAeronetCsv(recorded.retro.rows, retroMeta),
              "text/csv",
            )
          }
        >
          {copy.exportRetro}
        </button>
      </div>
      <p className="text-[11px] text-m-fg3">
        {copy.citationKim} {copy.citationIron} {copy.citationJickells} {copy.citationProspero}
      </p>
      {recorded.capeL15.contact && (
        <p className="text-[11px] text-m-fg3">
          {copy.contact}: {recorded.capeL15.contact}
        </p>
      )}
    </section>
  );
}
