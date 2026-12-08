import { useEffect } from "react";
import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { climatologyLedgerFacts, depthLedgerFacts } from "@/lib/section-ledger";

/** Writes one module's facts after the provider's place reset. Null facts mean the source is still loading. */
export function SectionLedgerSync({ moduleId, facts }) {
  const ledger = useLandfallLedgerOptional();
  const upsertFact = ledger?.upsertFact;
  const clearModule = ledger?.clearModule;
  const signature = facts == null ? null : JSON.stringify(facts);
  useEffect(() => {
    if (signature == null || !upsertFact || !clearModule) return undefined;
    let stale = false;
    queueMicrotask(() => {
      if (stale) return;
      clearModule(moduleId);
      for (const fact of JSON.parse(signature)) upsertFact(fact);
    });
    return () => {
      stale = true;
    };
  }, [moduleId, signature, upsertFact, clearModule]);
  return null;
}

export function DepthLedgerSync(props) {
  return <SectionLedgerSync moduleId="depth" facts={depthLedgerFacts(props)} />;
}

export function ClimatologyLedgerSync({ status, point }) {
  return <SectionLedgerSync moduleId="climatology" facts={climatologyLedgerFacts(status, point)} />;
}
