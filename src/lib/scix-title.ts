/** A piece of an ADS title. Only SUB and SUP become marks; everything else stays text. */
export interface ScixTitlePiece {
  text: string;
  mark: "plain" | "sub" | "sup";
}

const MARKUP = /<\/?\s*(sub|sup)\s*>/gi;

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
}

function push(pieces: ScixTitlePiece[], mark: ScixTitlePiece["mark"], text: string) {
  if (!text) return;
  const prev = pieces[pieces.length - 1];
  if (prev && prev.mark === mark) prev.text += text;
  else pieces.push({ text, mark });
}

/** Text-only split. Unknown tags, including script and img, stay characters. */
export function scixTitlePieces(title: string): ScixTitlePiece[] {
  const pieces: ScixTitlePiece[] = [];
  let mark: ScixTitlePiece["mark"] = "plain";
  let last = 0;
  for (const match of title.matchAll(MARKUP)) {
    const index = match.index ?? 0;
    push(pieces, mark, decodeEntities(title.slice(last, index)));
    const name = (match[1] ?? "").toLowerCase() as "sub" | "sup";
    const closing = match[0].startsWith("</");
    mark = closing ? (mark === name ? "plain" : mark) : name;
    last = index + match[0].length;
  }
  push(pieces, mark, decodeEntities(title.slice(last)));
  return pieces;
}

/** Same words as `scixTitlePieces`, with the tags removed. */
export function scixTitlePlain(title: string): string {
  return scixTitlePieces(title)
    .map((piece) => piece.text)
    .join("");
}
