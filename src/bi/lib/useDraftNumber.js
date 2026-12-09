import { useCallback, useState } from "react";

const DECIMAL_TEXT = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * A typed decimal. Blank stays NaN (never zero). "." and "," are both
 * decimal separators. The typed characters are not rewritten here.
 * Exponents, hex and non-finite names stay NaN.
 */
export function parseDraftNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : Number.NaN;
  if (typeof raw !== "string") return Number.NaN;
  const text = raw.trim();
  if (!DECIMAL_TEXT.test(text)) return Number.NaN;
  return Number(text.replace(/,/g, "."));
}

export function draftText(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value;
  return "";
}

/** Comma to dot, for a parser that already accepts a dot and keeps its other rules. */
export function withDecimalDot(raw) {
  return String(raw ?? "").replace(/,/g, ".");
}

export function useDraftNumber(initial = "") {
  const [text, setText] = useState(() => draftText(initial));
  const onChange = useCallback((event) => {
    if (typeof event === "string") {
      setText(event);
      return;
    }
    setText(event?.target?.value ?? "");
  }, []);
  const reset = useCallback(
    (next) => {
      setText(draftText(next === undefined ? initial : next));
    },
    [initial],
  );
  return {
    text,
    value: parseDraftNumber(text),
    setText,
    onChange,
    reset,
  };
}
