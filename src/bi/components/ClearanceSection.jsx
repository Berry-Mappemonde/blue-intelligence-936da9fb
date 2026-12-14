import { ExternalLink, ShieldCheck } from "lucide-react";
import api from "../api";
import { SourceLine } from "../lib/SourceLine";
import { SOURCE_TIMEOUT_MS, useSource, withDeadline } from "../lib/sourceLoad";
import { publishedField, publishedHttpUrl } from "@/lib/bi-certified";
import { CertifiedClearance } from "./CertifiedFields";
import { SectionLedgerSync } from "./sectionLedger";
import { hostOf } from "./hostOf";
import {
  CLEARANCE_STRINGS,
  clearanceLedgerModel,
  formatCheckedDate,
  realTitleOf,
  titleOf,
} from "./clearanceShared";

function SourceList({ items, testId, lang }) {
  return (
    <ul className="space-y-0.5" data-testid={testId}>
      {items.map((rec) => (
        <li key={rec.url}>
          <a
            href={rec.url}
            target="_blank"
            rel="noreferrer"
            className="group flex items-start gap-2 rounded-md px-2 py-1 -mx-2 hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
          >
            <span className="min-w-0 flex-1">
              {realTitleOf(rec) ? (
                <>
                  <span className="block text-[13px] leading-5 text-m-fg first-letter:uppercase truncate">
                    {realTitleOf(rec)}
                  </span>
                  <span className="block text-[12px] leading-4 text-m-fg3 truncate">
                    {hostOf(rec.url)}
                  </span>
                </>
              ) : (
                <span className="block text-[13px] leading-5 text-m-fg truncate" title={rec.url}>
                  {titleOf(rec, lang)}
                </span>
              )}
            </span>
            <ExternalLink
              className="size-3.5 mt-1 shrink-0 text-m-fg3 group-hover:text-m-fg2"
              aria-hidden="true"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

function useClearanceFiche(props) {
  const mrgid = Number(props?.mrgid);
  const valid = Number.isInteger(mrgid) && mrgid > 0;
  const [state, retry] = useSource(valid ? String(mrgid) : null, (signal, show) => {
    const bounded = withDeadline(signal, SOURCE_TIMEOUT_MS);
    api
      .get(`/poe/zones/${mrgid}`, { signal: bounded.signal })
      .then(({ data }) => {
        if (!signal.aborted) show({ status: "ok", data });
      })
      .catch(() => {
        if (signal.aborted) return;
        show({ status: "error", data: null });
      })
      .finally(() => bounded.clear());
  });
  if (!valid) return { status: "none", data: null, retry: () => {} };
  return { status: state.status, data: state.data ?? null, retry };
}

/** Writes clearance facts while the science section is unmounted (Shore Watchroom). */
export function ClearanceLedgerSync({ props }) {
  const fiche = useClearanceFiche(props);
  return (
    <SectionLedgerSync
      moduleId="clearance"
      facts={clearanceLedgerModel(props, fiche).ledgerFacts}
    />
  );
}

/**
 * The first section of a port of entry's card: what we know about clearing in
 * here, with the official sources and when they were checked. Nothing is
 * paraphrased or invented; procedures stay on the official pages.
 */
export default function ClearanceSection({ props, lang = "en" }) {
  const c = CLEARANCE_STRINGS[lang] || CLEARANCE_STRINGS.en;
  const fiche = useClearanceFiche(props);
  const { country, ports, entry, hidden, ledgerFacts } = clearanceLedgerModel(props, fiche);
  const place = [props?.city, country].filter(Boolean).join(", ");
  const evidenceUrl = publishedHttpUrl(publishedField(props, "official_evidence.url"));
  const checked = formatCheckedDate(props?.extracted_at, lang);

  return (
    <section
      className="rounded-lg border border-m-line bg-m-panel p-4 space-y-4"
      data-testid="place-clearance"
      aria-labelledby="clearance-title"
    >
      <SectionLedgerSync moduleId="clearance" facts={ledgerFacts} />
      <div className="flex items-start gap-3">
        <ShieldCheck className="size-5 mt-0.5 shrink-0 text-m-accent-fg" aria-hidden="true" />
        <div className="min-w-0">
          <h3 id="clearance-title" className="text-[15px] leading-5 font-semibold text-m-fg">
            {c.title}
          </h3>
          <p className="text-[13px] leading-5 text-m-fg2">
            {c.official}
            {place ? ` · ${place}` : ""}
          </p>
          {checked && (
            <p
              className="text-[12px] leading-4 text-m-fg3 mt-0.5 tabular-nums"
              data-testid="clearance-checked"
            >
              {c.checked(checked)}
            </p>
          )}
        </div>
      </div>
      <CertifiedClearance properties={props} lang={lang} />
      {ports.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-[12px] leading-4 font-medium text-m-fg3">{c.portSources}</h4>
          <SourceList items={ports} testId="clearance-port-sources" lang={lang} />
        </div>
      )}
      {ports.length === 0 && entry.length === 0 && !evidenceUrl && fiche.status !== "loading" && (
        <p className="text-[13px] text-m-fg2" data-testid="clearance-none">
          {c.noSources}
        </p>
      )}
      {(fiche.status === "loading" || fiche.status === "error") && (
        <SourceLine
          text={fiche.status === "error" ? c.error : c.loading}
          retryLabel={c.retry}
          onRetry={fiche.status === "error" ? fiche.retry : undefined}
          testId={fiche.status === "error" ? "clearance-error" : "clearance-status"}
        />
      )}
      {entry.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-[12px] leading-4 font-medium text-m-fg3">
            {c.entrySources(country)}
          </h4>
          <SourceList items={entry} testId="clearance-entry-sources" lang={lang} />
        </div>
      )}
      {(ports.length > 0 || entry.length > 0) && (
        <p className="text-[12px] leading-4 text-m-fg3">{c.note}</p>
      )}
      {hidden > 0 && fiche.status !== "loading" && (
        <p className="text-[12px] leading-4 text-m-fg3" data-testid="clearance-hidden">
          {c.hidden(hidden)}
        </p>
      )}
    </section>
  );
}
