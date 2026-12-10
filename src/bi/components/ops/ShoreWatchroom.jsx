import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { opsViewById } from "../../registry/opsViews";
import {
  SHORE_MODULES,
  shoreFactsByModule,
  shoreSectionState,
  shoreValueText,
} from "@/lib/shore-watchroom";
import { SHORE_I18N } from "../../i18n/ops/shore";
import { isOfficialPortCard } from "../placeShellShared";

const KIND_KEY = {
  measured: "kindMeasured",
  computed: "kindComputed",
  user_input: "kindUserInput",
  unavailable: "kindUnavailable",
};

const TITLE_KEY = {
  clearance: "clearanceTitle",
  depth: "depthTitle",
  climatology: "climatologyTitle",
};

function FactValue({ fact, text }) {
  const href =
    fact.kind !== "unavailable" && typeof fact.value === "string" && /^https?:\/\//.test(fact.value)
      ? fact.value
      : null;
  if (!href) {
    return (
      <span className="font-mono text-right" data-testid="shore-fact-value">
        {text}
      </span>
    );
  }
  return (
    <a
      className="font-mono text-right text-m-accent-fg break-all"
      data-testid="shore-fact-value"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {text}
    </a>
  );
}

function FactRow({ fact, lang, copy }) {
  const language = lang === "fr" ? "fr" : "en";
  const text = shoreValueText(fact, language);
  const sourceLabel = language === "fr" ? fact.source.labelFr : fact.source.labelEn;
  const caveat = language === "fr" && fact.caveatFr ? fact.caveatFr : fact.caveatEn || null;
  return (
    <li
      data-testid="shore-fact"
      data-fact-id={fact.factId}
      data-kind={fact.kind}
      className="space-y-0.5"
    >
      <div className="flex justify-between gap-3 text-xs">
        <span>{language === "fr" ? fact.labelFr : fact.labelEn}</span>
        <FactValue fact={fact} text={text} />
      </div>
      <div className="text-[11px] text-m-fg3">
        {copy[KIND_KEY[fact.kind]]}
        {" · "}
        {fact.source.url ? (
          <a href={fact.source.url} target="_blank" rel="noreferrer" className="text-m-accent-fg">
            {sourceLabel}
          </a>
        ) : (
          sourceLabel
        )}
      </div>
      {caveat ? <div className="text-[11px] text-m-fg3">{caveat}</div> : null}
      {fact.timestampUtc ? (
        <div className="text-[11px] text-m-fg3 tabular-nums">
          {copy.time} {fact.timestampUtc}
        </div>
      ) : null}
      {fact.doi ? <div className="text-[11px] text-m-fg3">DOI {fact.doi}</div> : null}
    </li>
  );
}

export default function ShoreWatchroom({
  lang = "en",
  place,
  depthStatus = "loading",
  climateStatus = "loading",
}) {
  const language = lang === "fr" ? "fr" : "en";
  const copy = SHORE_I18N[language];
  const shell = opsViewById("shore");
  const ledger = useLandfallLedgerOptional();
  const grouped = shoreFactsByModule(ledger?.facts ?? []);
  const intro = language === "fr" ? shell?.shellBodyFr : shell?.shellBodyEn;

  return (
    <section
      className="rounded-md border border-m-line bg-m-raised/30 p-4 space-y-3"
      data-testid="ops-view-shore"
      aria-label={copy.title}
    >
      <h3 className="text-sm font-medium">{copy.title}</h3>
      <p className="text-xs text-m-fg2 leading-5" data-testid="shore-intro">
        {intro || copy.intro}
      </p>
      {SHORE_MODULES.map((moduleId) => {
        const facts = grouped[moduleId];
        const state = shoreSectionState(moduleId, facts, {
          // A Science point or a Climatology cell is not a port: say so instead
          // of waiting for clearance facts that never come.
          placeType: place && isOfficialPortCard(place) ? "port" : "other",
          depthStatus,
          climateStatus,
        });
        return (
          <div
            key={moduleId}
            className="space-y-1 border-t border-m-line pt-2"
            data-testid={`shore-section-${moduleId}`}
          >
            <h4 className="text-xs font-medium">{copy[TITLE_KEY[moduleId]]}</h4>
            {state === "not-a-port" ? (
              <p className="text-xs text-m-fg2" data-testid="shore-clearance-not-port">
                {copy.notAPort}
              </p>
            ) : null}
            {state === "loading" ? (
              <p className="text-xs text-m-fg2" data-testid={`shore-loading-${moduleId}`}>
                {copy.loading}
              </p>
            ) : null}
            {state === "empty" ? (
              <p className="text-xs text-m-fg2" data-testid={`shore-empty-${moduleId}`}>
                {copy.empty}
              </p>
            ) : null}
            {state === "facts" ? (
              <ul className="space-y-2">
                {facts.map((fact) => (
                  <FactRow key={fact.factId} fact={fact} lang={language} copy={copy} />
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
