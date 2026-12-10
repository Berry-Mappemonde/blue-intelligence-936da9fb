// Apostrophes and the Tahitian/Tongan okina. "Pape'ete" and "Nukuʻalofa" stay findable.
const APOSTROPHES = /['’‘`´ʼʻ]/g;

// Letters that do not decompose to a base letter plus a mark.
const EXTRA_LETTERS = [
  [/ß/g, "ss"],
  [/æ/g, "ae"],
  [/œ/g, "oe"],
  [/ø/g, "o"],
  [/ł/g, "l"],
  [/đ/g, "d"],
  [/ð/g, "d"],
  [/ı/g, "i"],
];

/** Case, accent, apostrophe and hyphen folding for search. Does not create a place name. */
export function foldSearchText(value) {
  let text = String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(APOSTROPHES, "")
    .toLowerCase();
  for (const [pattern, replacement] of EXTRA_LETTERS) text = text.replace(pattern, replacement);
  // Hyphens become spaces on both the query and the name, so "pointe a pitre" matches.
  return text.replace(/-+/g, " ").replace(/\s+/g, " ").trim();
}

/** Name, town and zone shown on a port row. Notes and URLs stay out of the search. */
export function portSearchHaystack(feature) {
  const properties = feature?.properties ?? {};
  return [properties.name, properties.city, properties.zone_name]
    .filter((value) => typeof value === "string" && value.trim() !== "")
    .join(" ");
}
