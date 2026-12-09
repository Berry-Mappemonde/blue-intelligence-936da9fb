import { useLandfallLedgerOptional } from "@/lib/landfall-ledger";
import { renderStory } from "@/lib/story-mode";
import { STORY_I18N } from "../../i18n/ops/story";

/** A sentence's text, with its official sources as real links when it has any. */
function SentenceBody({ sentence }) {
  if (!Array.isArray(sentence.parts)) return sentence.text;
  return sentence.parts.map((part, index) =>
    part.type === "link" ? (
      <a
        key={`${index}:${part.href}`}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer"
        title={part.href}
        className="text-m-fg underline decoration-m-fg3 underline-offset-2 hover:decoration-m-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
        data-testid="story-link"
        data-fact-id={part.factId}
      >
        {part.label}
      </a>
    ) : (
      part.text
    ),
  );
}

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
      labelEn: fact.labelEn,
      labelFr: fact.labelFr,
      sourceEn: fact.source?.labelEn,
      sourceFr: fact.source?.labelFr,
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
          <SentenceBody sentence={sentence} />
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
