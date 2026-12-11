import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  buildCopernicusCdseNotebookJson,
  buildNasaEarthaccessNotebookJson,
} from "@/lib/eo-repro-notebooks";
import { AI_BRIEF_MODEL_ID, limitationsFor } from "@/lib/ai-brief";
import { collectPlaceLedger } from "@/lib/ai-brief-ledger";
import { getTsunamiPanelState } from "@/lib/tsunami-export-state";
import {
  buildMatlabScript,
  downloadMatlabScript,
  matlabDownloadName,
  MATLAB_ONLINE_URL,
} from "@/lib/matlab-export";
import { buildPlaceCsvBundle } from "@/lib/place-csv-bundle";
import { placeCsvScope, readPlaceModuleCsvs } from "@/lib/place-module-csv";
import { placeExportCopy } from "../i18n/place-exports";
import { rankForJourneyContext } from "@bi/lib/journeyRelevance";
import { useExpeditionRoute } from "@bi/lib/expeditionRoute";

import { PublishedAiDisclosure } from "./CertifiedFields";
import { EXPORT_BUTTON_CLASS } from "./exportButtonClass";

const COPY = {
  en: {
    brief: "AI brief",
    download: "Download .m",
    working: "Working…",
    model: "Model",
    unavailable: "No AI brief was returned. The place data on this card is unchanged.",
    rejected: "No AI brief was returned. The draft did not match the sourced facts.",
    invalid: "No AI brief was returned. The place facts could not be checked.",
    retry: "Retry",
    downloadFailed:
      "The .m script could not be prepared. The place data on this card is unchanged.",
    policy:
      "Blue Intelligence uses Lovable AI Gateway (google/gemini-3.8-flash) as the primary provider. NVIDIA NIM (Nemotron) is the automatic server-side fallback when Lovable AI credits are unavailable. Both drafts go through the same fail-closed grounding validation.",
    lovable: "Lovable AI Gateway",
    nvidia: "NVIDIA NIM",
    fallback: "NVIDIA NIM fallback",
  },
  fr: {
    brief: "Résumé IA",
    download: "Télécharger .m",
    working: "En cours…",
    model: "Modèle",
    unavailable:
      "Aucun résumé IA n’a été renvoyé. Les données du lieu sur cette fiche sont inchangées.",
    rejected:
      "Aucun résumé IA n’a été renvoyé. Le brouillon ne correspondait pas aux faits sourcés.",
    invalid: "Aucun résumé IA n’a été renvoyé. Les faits du lieu n’ont pas pu être vérifiés.",
    retry: "Réessayer",
    downloadFailed:
      "Le script .m n’a pas pu être préparé. Les données du lieu sur cette fiche sont inchangées.",
    policy:
      "Blue Intelligence utilise Lovable AI Gateway (google/gemini-3.8-flash) comme fournisseur principal. NVIDIA NIM (Nemotron) est le repli automatique côté serveur lorsque les crédits Lovable AI sont indisponibles. Les deux brouillons passent par la même validation de grounding, fermée en cas d’échec.",
    lovable: "Lovable AI Gateway",
    nvidia: "NVIDIA NIM",
    fallback: "repli NVIDIA NIM",
  },
};
const SAFE_MODEL = /^[A-Za-z0-9._:@/-]{1,160}$/;
const BY_CODE = {
  en: {
    GATEWAY_UNAVAILABLE: "unavailable",
    VALIDATION_REJECTED: "rejected",
    INVALID_LEDGER: "invalid",
    TOO_LARGE: "invalid",
  },
  fr: {
    GATEWAY_UNAVAILABLE: "unavailable",
    VALIDATION_REJECTED: "rejected",
    INVALID_LEDGER: "invalid",
    TOO_LARGE: "invalid",
  },
};

function downloadZip(filename, bytes) {
  const blob = new Blob([bytes], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function PlaceExports({ place, placeProps, preset, lang, month }) {
  const s = COPY[lang] ?? COPY.en;
  const exportCopy = placeExportCopy(lang);
  const codes = BY_CODE[lang] ?? BY_CODE.en;
  const [briefBusy, setBriefBusy] = useState(false);
  const [brief, setBrief] = useState("");
  const [message, setMessage] = useState("");
  const [retryBrief, setRetryBrief] = useState(false);
  const [shownModel, setShownModel] = useState(AI_BRIEF_MODEL_ID);
  const [usedProvider, setUsedProvider] = useState("");
  const [usedFallback, setUsedFallback] = useState(false);
  const mounted = useRef(true);
  const briefRun = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    briefRun.current += 1;
    setBrief("");
    setMessage("");
    setRetryBrief(false);
    setShownModel(AI_BRIEF_MODEL_ID);
    setUsedProvider("");
    setUsedFallback(false);
  }, [place.id]);
  const clearUsage = () => {
    setShownModel(AI_BRIEF_MODEL_ID);
    setUsedProvider("");
    setUsedFallback(false);
  };
  const failBrief = (code) => {
    const key = codes[code] ?? "unavailable";
    setBrief("");
    setRetryBrief(true);
    clearUsage();
    setMessage(s[key]);
  };
  const { route: expeditionRoute } = useExpeditionRoute();

  const runBrief = async () => {
    const run = ++briefRun.current;
    setBriefBusy(true);
    setMessage("");
    setRetryBrief(false);
    try {
      const { ledger } = await collectPlaceLedger(place, preset, month, fetch);

      // Order facts by journey relevance for the AI brief context
      // Primary tier sources first, then contextual, then out_of_domain (summarized as out of coverage)
      const journeyRanking = place
        ? rankForJourneyContext({
            lat: place.lat,
            lon: place.lon,
            stopId: place.stopId,
            placeType: place.type,
            month,
            opsView: "science", // AI brief uses Science view context
            vesselDraftM: undefined,
            signalStates: {},
            routeGeoJson: expeditionRoute,
          })
        : null;

      const sourceTier = new Map();
      if (journeyRanking) {
        journeyRanking.sources.forEach((s) => sourceTier.set(s.id, s.tier));
        journeyRanking.modules.forEach((m) => sourceTier.set(m.id, m.tier));
      }

      const tierOrder = { primary: 0, contextual: 1, out_of_domain: 2 };
      const sortedFacts = [...ledger.facts].sort((a, b) => {
        const tierA = sourceTier.get(a.sourceId) ?? "contextual";
        const tierB = sourceTier.get(b.sourceId) ?? "contextual";
        return tierOrder[tierA] - tierOrder[tierB];
      });

      const sortedLedger = { ...ledger, facts: sortedFacts };

      const response = await fetch("/api/ai-brief", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ lang: lang === "fr" ? "fr" : "en", ledger: sortedLedger }),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (briefRun.current !== run) return;
      if (!response.ok || !payload || typeof payload.brief !== "string" || !payload.brief)
        failBrief(payload?.error?.code);
      else {
        const reported = typeof payload.model === "string" ? payload.model.trim() : "";
        setShownModel(SAFE_MODEL.test(reported) ? reported : AI_BRIEF_MODEL_ID);
        setUsedProvider(
          payload.provider === "nvidia-nim" || payload.provider === "lovable-ai-gateway"
            ? payload.provider
            : "",
        );
        setUsedFallback(payload.fallback_used === true);
        setBrief(payload.brief);
        setMessage("");
        setRetryBrief(false);
      }
    } catch {
      if (briefRun.current === run) failBrief("GATEWAY_UNAVAILABLE");
    } finally {
      if (briefRun.current === run) setBriefBusy(false);
    }
  };
  const runMatlab = async () => {
    try {
      const { ledger, onLand } = await collectPlaceLedger(place, preset, month, fetch);
      const tsunami = getTsunamiPanelState(place.id)?.matlab ?? null;
      const script = buildMatlabScript({
        place,
        preset,
        month,
        generatedAt: new Date().toISOString(),
        facts: ledger.facts,
        onLand,
        ...(tsunami ? { tsunami } : {}),
      });
      downloadMatlabScript(script, matlabDownloadName(place));
    } catch {
      if (mounted.current) {
        setRetryBrief(false);
        setMessage(s.downloadFailed);
      }
    }
  };
  const runCsvZip = () => {
    try {
      const built = buildPlaceCsvBundle({
        placeName: place.name,
        generatedAt: new Date().toISOString(),
        csvByModule: readPlaceModuleCsvs(placeCsvScope(place)),
      });
      downloadZip(built.filename, built.zip);
    } catch {
      if (mounted.current) {
        setRetryBrief(false);
        setMessage(exportCopy.zipFailed);
      }
    }
  };
  const downloadNotebook = (build, filename) => {
    const text = build({
      placeName: place.name,
      lat: place.lat,
      lon: place.lon,
      generatedAtUtc: new Date().toISOString(),
    });
    const url = URL.createObjectURL(new Blob([text], { type: "application/x-ipynb+json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <section className="border-t border-m-line pt-4 space-y-3" data-testid="place-ai-matlab">
      <p
        className="text-xs text-m-fg2"
        data-testid="ai-brief-model"
        data-provider={usedProvider}
        data-fallback-used={usedFallback ? "true" : "false"}
      >
        {s.model}: {shownModel}
        {usedFallback
          ? ` (${s.fallback})`
          : usedProvider === "nvidia-nim"
            ? ` (${s.nvidia})`
            : usedProvider === "lovable-ai-gateway"
              ? ` (${s.lovable})`
              : ""}
      </p>
      <p className="text-xs text-m-fg2" data-testid="ai-brief-policy">
        {s.policy}
      </p>
      <PublishedAiDisclosure properties={placeProps} lang={lang} />
      <ul className="text-xs text-m-fg2 space-y-1 list-disc pl-4" data-testid="ai-brief-limits">
        {limitationsFor(lang).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={briefBusy}
          aria-busy={briefBusy}
          data-testid="ai-brief-button"
          onClick={() => {
            void runBrief();
          }}
        >
          {briefBusy ? s.working : s.brief}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={EXPORT_BUTTON_CLASS}
          data-testid="matlab-download"
          onClick={() => {
            void runMatlab();
          }}
        >
          {s.download}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={EXPORT_BUTTON_CLASS}
          data-testid="place-csv-zip"
          onClick={runCsvZip}
        >
          {exportCopy.allCsv}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={EXPORT_BUTTON_CLASS}
          onClick={() =>
            downloadNotebook(buildCopernicusCdseNotebookJson, "copernicus_cdse_repro.ipynb")
          }
        >
          Copernicus CDSE (.ipynb)
        </Button>
        <Button
          type="button"
          variant="secondary"
          className={EXPORT_BUTTON_CLASS}
          onClick={() =>
            downloadNotebook(buildNasaEarthaccessNotebookJson, "nasa_earthaccess_repro.ipynb")
          }
        >
          NASA Earthdata (.ipynb)
        </Button>
      </div>
      <p className="text-xs text-m-fg2" data-testid="place-csv-hint">
        {exportCopy.allCsvHint}
      </p>
      <a
        className="inline-flex min-h-9 items-center text-xs text-m-accent-fg hover:underline"
        href={MATLAB_ONLINE_URL}
        target="_blank"
        rel="noreferrer"
        data-testid="matlab-online"
      >
        {exportCopy.matlabOnline}
      </a>{" "}
      <span className="text-xs text-m-fg2" data-testid="matlab-sign-in">
        {exportCopy.matlabSignIn}
      </span>
      {message && (
        <div
          role="alert"
          data-testid="ai-brief-message"
          className="rounded-md border border-m-line bg-m-raised px-3 py-2 text-sm text-m-danger-fg space-y-2"
        >
          <p>{message}</p>
          {retryBrief && (
            <Button
              type="button"
              variant="secondary"
              disabled={briefBusy}
              data-testid="ai-brief-retry"
              onClick={() => {
                void runBrief();
              }}
            >
              {s.retry}
            </Button>
          )}
        </div>
      )}
      {brief && (
        <pre
          className="text-xs text-m-fg whitespace-pre-wrap font-sans"
          data-testid="ai-brief-text"
        >
          {brief}
        </pre>
      )}
    </section>
  );
}
