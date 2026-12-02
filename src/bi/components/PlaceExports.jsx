import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AI_BRIEF_MODEL_ID, limitationsFor } from "@/lib/ai-brief";
import { collectPlaceLedger } from "@/lib/ai-brief-ledger";
import { buildMatlabScript, downloadMatlabScript, MATLAB_ONLINE_URL } from "@/lib/matlab-export";

const COPY = {
  en: {
    brief: "AI brief",
    download: "Download .m",
    online: "Open in MATLAB Online",
    working: "Working…",
    model: "Model",
    unavailable: "No AI brief was returned. The place data on this card is unchanged.",
    rejected: "No AI brief was returned. The draft did not match the sourced facts.",
    invalid: "No AI brief was returned. The place facts could not be checked.",
    retry: "Retry",
    downloadFailed: "The .m script could not be prepared. The place data on this card is unchanged.",
  },
  fr: {
    brief: "Résumé IA",
    download: "Télécharger .m",
    online: "Ouvrir dans MATLAB Online",
    working: "En cours…",
    model: "Modèle",
    unavailable: "Aucun résumé IA n’a été renvoyé. Les données du lieu sur cette fiche sont inchangées.",
    rejected: "Aucun résumé IA n’a été renvoyé. Le brouillon ne correspondait pas aux faits sourcés.",
    invalid: "Aucun résumé IA n’a été renvoyé. Les faits du lieu n’ont pas pu être vérifiés.",
    retry: "Réessayer",
    downloadFailed: "Le script .m n’a pas pu être préparé. Les données du lieu sur cette fiche sont inchangées.",
  },
};
const BY_CODE = { en: { GATEWAY_UNAVAILABLE: "unavailable", VALIDATION_REJECTED: "rejected", INVALID_LEDGER: "invalid", TOO_LARGE: "invalid" }, fr: { GATEWAY_UNAVAILABLE: "unavailable", VALIDATION_REJECTED: "rejected", INVALID_LEDGER: "invalid", TOO_LARGE: "invalid" } };

export default function PlaceExports({ place, preset, lang, month }) {
  const s = COPY[lang] ?? COPY.en;
  const codes = BY_CODE[lang] ?? BY_CODE.en;
  const [briefBusy, setBriefBusy] = useState(false);
  const [brief, setBrief] = useState("");
  const [message, setMessage] = useState("");
  const [retryBrief, setRetryBrief] = useState(false);
  const mounted = useRef(true);
  const briefRun = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const failBrief = (code) => {
    const key = codes[code] ?? "unavailable";
    setBrief("");
    setRetryBrief(true);
    setMessage(s[key]);
  };
  const runBrief = async () => {
    const run = ++briefRun.current;
    setBriefBusy(true);
    setMessage("");
    setRetryBrief(false);
    try {
      const { ledger } = await collectPlaceLedger(place, preset, month, fetch);
      const response = await fetch("/api/ai-brief", { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ lang: lang === "fr" ? "fr" : "en", ledger }) });
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (briefRun.current !== run) return;
      if (!response.ok || !payload || typeof payload.brief !== "string" || !payload.brief) failBrief(payload?.error?.code);
      else { setBrief(payload.brief); setMessage(""); setRetryBrief(false); }
    } catch {
      if (briefRun.current === run) failBrief("GATEWAY_UNAVAILABLE");
    } finally {
      if (briefRun.current === run) setBriefBusy(false);
    }
  };
  const runMatlab = async () => {
    try {
      const { ledger, onLand } = await collectPlaceLedger(place, preset, month, fetch);
      const script = buildMatlabScript({ place, preset, month, generatedAt: new Date().toISOString(), facts: ledger.facts, onLand });
      const slug = String(place.id).replace(/[^a-z0-9_-]+/gi, "-").slice(0, 40) || place.type;
      downloadMatlabScript(script, `blue-intelligence-${slug}.m`);
    } catch {
      if (mounted.current) { setRetryBrief(false); setMessage(s.downloadFailed); }
    }
  };
  return (
    <section className="border-t border-m-line pt-4 space-y-3" data-testid="place-ai-matlab">
      <p className="text-xs text-m-fg2" data-testid="ai-brief-model">{s.model}: {AI_BRIEF_MODEL_ID}</p>
      <ul className="text-xs text-m-fg2 space-y-1 list-disc pl-4" data-testid="ai-brief-limits">
        {limitationsFor(lang).map((item) => <li key={item}>{item}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={briefBusy} aria-busy={briefBusy} data-testid="ai-brief-button" onClick={() => { void runBrief(); }}>{briefBusy ? s.working : s.brief}</Button>
        <Button type="button" variant="secondary" data-testid="matlab-download" onClick={() => { void runMatlab(); }}>{s.download}</Button>
        <a className="inline-flex min-h-9 items-center px-3 text-xs text-m-accent-fg hover:underline" href={MATLAB_ONLINE_URL} target="_blank" rel="noreferrer" data-testid="matlab-online">{s.online}</a>
      </div>
      {message && <div role="alert" data-testid="ai-brief-message" className="rounded-md border border-m-line bg-m-raised px-3 py-2 text-sm text-m-danger-fg space-y-2">
        <p>{message}</p>
        {retryBrief && <Button type="button" variant="secondary" disabled={briefBusy} data-testid="ai-brief-retry" onClick={() => { void runBrief(); }}>{s.retry}</Button>}
      </div>}
      {brief && <pre className="text-xs text-m-fg whitespace-pre-wrap font-sans" data-testid="ai-brief-text">{brief}</pre>}
    </section>
  );
}
