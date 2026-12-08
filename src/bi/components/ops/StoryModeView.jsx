import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { renderStory } from "@/lib/story-mode";
import { STORY_I18N } from "../../i18n/ops/story";

export default function StoryModeView({ lang = "en" }) {
  const copy = STORY_I18N[lang === "fr" ? "fr" : "en"];
  const ledger = useLandfallLedgerOptional();
  const sentences = renderStory(
    (ledger?.facts ?? []).map((fact) => ({
      factId: fact.factId,
      value: fact.value,
      unit: fact.unit,
      kind: fact.kind,
      uncertainty: fact.uncertainty,
    })),
    lang === "fr" ? "fr" : "en",
  );

  return (
    <section
      className="rounded-md border border-m-line bg-m-raised/30 p-4 space-y-3"
      data-testid="story-mode"
      aria-label={copy.title}
    >
      <h3 className="text-sm font-medium">{copy.title}</h3>
      <p className="text-xs text-m-fg2">{copy.readOnly}</p>
      <p className="text-xs text-m-fg2">{copy.citation}</p>
      {sentences.length === 0 ? (
        <p className="text-sm text-m-fg2" data-testid="story-empty">
          {copy.empty}
        </p>
      ) : null}
      {sentences.map((sentence) => (
        <p
          key={`${sentence.factIds.join(" ")}:${sentence.text}`}
          className="text-sm leading-6"
          data-testid="story-sentence"
          data-fact-ids={sentence.factIds.join(" ")}
        >
          {sentence.text}
        </p>
      ))}
      <p
        className="text-xs text-m-fg2 border-t border-m-line-soft pt-2"
        data-testid="story-scientific-limit"
      >
        {copy.scientificLimit}
      </p>
    </section>
  );
}
