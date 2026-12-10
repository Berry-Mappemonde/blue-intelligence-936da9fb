import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  buildM6Csv,
  buildM6Matlab,
  buildM6Synthesis,
  formatLedgerNumber,
  renderWatchBriefing,
} from "@/lib/multi-hazard";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { noteModuleScope, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import { M6_STRINGS } from "../../i18n/landfall/m6";

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function rejectionText(copy, reason) {
  if (reason === "-999") return copy.sentinelFill;
  if (reason === "MM") return copy.sentinelMm;
  if (reason === "NaN") return copy.sentinelNan;
  if (reason === "unavailable") return copy.sentinelUnavailable;
  return copy.sentinelEmpty;
}

function rowStatus(copy, row) {
  if (row.status === "present") return copy.statusPresent;
  if (row.status === "stale") return copy.statusStale;
  if (row.inRegistry) return copy.moduleNotAvailable;
  return copy.statusAbsent;
}

function absentNote(copy, row) {
  return row?.inRegistry ? copy.moduleNotAvailable : copy.notInRegistry;
}

export default function MultiHazard({
  lang = "en",
  surface = "science",
  asOfUtc: propAsOfUtc = null,
  place = null,
}) {
  const copy = M6_STRINGS[lang === "fr" ? "fr" : "en"];
  const ledger = useLandfallLedgerOptional();
  const [snap, setSnap] = useState(null);

  function synthesize() {
    const facts = ledger?.facts ?? [];
    const asOfUtc = propAsOfUtc ?? new Date().toISOString();
    const language = lang === "fr" ? "fr" : "en";
    setSnap({
      asOfUtc,
      synthesis: buildM6Synthesis({ facts }, { asOfUtc }),
      briefing: renderWatchBriefing(facts, language, asOfUtc),
    });
  }

  const synthesis = snap?.synthesis ?? null;
  const scope = placeCsvScope(place);
  const previousScope = useRef("");
  useEffect(() => {
    noteModuleScope(previousScope, scope, "m6");
    if (!scope || !synthesis) return;
    const csv = buildM6Csv(synthesis);
    setPlaceModuleCsv(scope, "m6", csvHasMeasurements(csv) ? csv : null);
  }, [scope, synthesis]);

  return (
    <section
      className="pt-2 space-y-3 text-xs text-m-fg"
      data-testid="m6-panel"
      data-surface={surface}
    >
      <div
        role="note"
        data-testid="m6-not-for-nav"
        className="flex items-start gap-2 rounded-md border border-amberx/40 bg-amberx/10 px-3 py-2 text-amberx"
      >
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-medium">{copy.notForNavigation}</p>
          <p className="text-m-fg2 mt-1">{copy.notForNavigationBody}</p>
          {surface === "ops" && <p className="text-m-fg2 mt-1">{copy.officialWarning}</p>}
        </div>
      </div>
      {surface === "ops" ? (
        <h3 className="text-sm font-medium" data-testid="m6-view-title">
          {copy.viewTitle}
        </h3>
      ) : null}
      <p>{copy.intro}</p>
      <p data-testid="m6-etopo">{copy.etopoNote}</p>
      <button
        type="button"
        className="border border-m-line rounded px-2 py-1 min-h-8"
        data-testid="m6-synthesize"
        onClick={synthesize}
      >
        {copy.synthesize}
      </button>
      {!synthesis ? <p data-testid="m6-idle">{copy.idle}</p> : null}
      {synthesis && snap ? (
        <div className="space-y-3" data-testid="m6-result">
          <p data-testid="m6-clock">
            <span className="font-mono">{snap.asOfUtc}</span>
            <span className="text-m-fg2"> · {copy.clock}</span>
          </p>
          <p data-testid="m6-headline-rule">
            {lang === "fr" ? synthesis.headlineRuleFr : synthesis.headlineRuleEn}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left" data-testid="m6-table">
              <thead>
                <tr className="text-m-fg3">
                  <th>{copy.module}</th>
                  <th>{copy.status}</th>
                  <th>{copy.value}</th>
                  <th>{copy.unit}</th>
                  <th>{copy.source}</th>
                  <th>{copy.time}</th>
                  <th>{copy.licence}</th>
                  <th>{copy.kind}</th>
                  <th>{copy.rank}</th>
                </tr>
              </thead>
              <tbody>
                {synthesis.rows.map((row) => (
                  <tr
                    key={row.moduleId}
                    data-testid={`m6-row-${row.moduleId}`}
                    data-status={row.status}
                  >
                    <td>
                      {lang === "fr" ? row.labelFr : row.labelEn}
                      <span className="block font-mono text-m-fg3">{row.moduleId}</span>
                      <span className="block text-m-fg3">
                        {row.inRegistry ? copy.inRegistry : copy.notInRegistry}
                      </span>
                    </td>
                    <td>{rowStatus(copy, row)}</td>
                    <td
                      className="font-mono"
                      data-testid={`m6-value-${row.moduleId}`}
                      data-value={row.value ?? ""}
                    >
                      {row.value == null ? copy.noValue : formatLedgerNumber(row.value)}
                    </td>
                    <td className="font-mono">{row.unit ?? copy.noValue}</td>
                    <td>
                      {lang === "fr"
                        ? (row.sourceLabelFr ?? copy.noValue)
                        : (row.sourceLabelEn ?? copy.noValue)}
                      {row.sourceId ? (
                        <span className="block font-mono text-m-fg3">{row.sourceId}</span>
                      ) : null}
                      {row.sourceDoi ? (
                        <span className="block font-mono">doi:{row.sourceDoi}</span>
                      ) : null}
                    </td>
                    <td className="font-mono">{row.timestampUtc ?? copy.noValue}</td>
                    <td>
                      {row.licence ??
                        (lang === "fr" ? row.licenceReasonFr : row.licenceReasonEn) ??
                        copy.licenceMissing}
                    </td>
                    <td>
                      {row.kind === "measured"
                        ? copy.kindMeasured
                        : row.kind === "computed"
                          ? copy.kindComputed
                          : row.kind === "user_input"
                            ? copy.kindUserInput
                            : copy.noValue}
                    </td>
                    <td className="font-mono" data-testid={`m6-rank-${row.moduleId}`}>
                      {row.rank == null ? copy.notRanked : `${row.rank} ${row.rankUnit ?? ""}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section data-testid="m6-absent">
            <h4 className="font-medium">{copy.absentHeading}</h4>
            {synthesis.absentModuleIds.length === 0 ? (
              <p>{copy.noValue}</p>
            ) : (
              <ul>
                {synthesis.absentModuleIds.map((moduleId) => {
                  const row = synthesis.rows.find((item) => item.moduleId === moduleId);
                  return (
                    <li key={moduleId} data-testid={`m6-absent-${moduleId}`}>
                      <span className="font-mono">{moduleId}</span> · {absentNote(copy, row)}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section>
            <h4 className="font-medium">{copy.rejected}</h4>
            <ul data-testid="m6-rejections">
              {synthesis.rows.flatMap((row) =>
                row.rejections.map((item) => (
                  <li key={`${row.moduleId}-${item.factId}`}>
                    <span className="font-mono">{item.factId}</span> ·{" "}
                    {rejectionText(copy, item.reason)}
                  </li>
                )),
              )}
            </ul>
          </section>
          <section data-testid="m6-cascades">
            <h4 className="font-medium">{copy.cascadeHeading}</h4>
            {synthesis.cascades.length === 0 ? (
              <p>{copy.noCascade}</p>
            ) : (
              synthesis.cascades.map((link) => (
                <article
                  key={link.id}
                  data-testid={`m6-cascade-${link.id}`}
                  className="border border-m-line-soft rounded p-2 space-y-1"
                >
                  <p className="font-medium">
                    {lang === "fr" ? link.consequenceFr : link.consequenceEn}
                  </p>
                  <p>{lang === "fr" ? link.reasonFr : link.reasonEn}</p>
                  <p className="font-mono">doi:{link.doi}</p>
                </article>
              ))
            )}
          </section>
          <section data-testid="m6-ranks">
            <h4 className="font-medium">{copy.rankHeading}</h4>
            <p>{lang === "fr" ? synthesis.rankRuleFr : synthesis.rankRuleEn}</p>
            {synthesis.ranks.length === 0 ? (
              <p>{copy.noRank}</p>
            ) : (
              synthesis.ranks.map((group) => (
                <ol key={group.unit} data-testid={`m6-rank-group-${group.unit}`}>
                  {group.entries.map((entry) => (
                    <li key={entry.moduleId}>
                      {entry.rank}. <span className="font-mono">{entry.moduleId}</span> ={" "}
                      {formatLedgerNumber(entry.value)} {group.unit}
                    </li>
                  ))}
                </ol>
              ))
            )}
          </section>
          <section>
            <h4 className="font-medium">{copy.briefingHeading}</h4>
            <pre
              className="whitespace-pre-wrap font-mono text-[11px] border border-m-line rounded p-2"
              data-testid="m6-briefing"
            >
              {snap.briefing}
            </pre>
          </section>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="border border-m-line rounded px-2 py-1 min-h-8"
              onClick={() =>
                download("multi_hazard_synthesis.m", buildM6Matlab(synthesis), "text/plain")
              }
            >
              {copy.downloadMatlab}
            </button>
            <button
              type="button"
              className="border border-m-line rounded px-2 py-1 min-h-8"
              onClick={() =>
                download("multi_hazard_synthesis.csv", buildM6Csv(synthesis), "text/csv")
              }
            >
              {copy.downloadCsv}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
