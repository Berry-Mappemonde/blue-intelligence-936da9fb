// Display-layer key for organisation names. Raw project counts stay on
// Blue Intelligence get_funders; this file only folds case, accents, spaces
// and punctuation so the menu can group those spellings.

export function organizationKey(value) {
  if (value == null) return "";
  return (
    String(value)
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      // "&" and the fullwidth "＆" are the word "and", not noise. A modifier
      // letter such as the Hawaiian ʻokina is not a base letter, so it folds
      // away. The katakana long-vowel marks stay, so those names do not merge.
      .replace(/[&\uFF06]/g, " and ")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+|\p{Lm}/gu, (match) =>
        match === "\u30FC" || match === "\uFF70" ? match : "",
      )
  );
}

// Equal counts keep the spelling that sorts first in English. The label is
// always one of the catalogue names. Menu order stays in sortOrganizations.
function preferSpelling(candidate, current, candidateCount, currentCount) {
  if (candidateCount !== currentCount) return candidateCount > currentCount;
  return candidate.localeCompare(current, "en", { sensitivity: "variant" }) < 0;
}

export function groupOrganizations(organizations = []) {
  const groups = new Map();
  for (const row of organizations) {
    const name = row?.name == null ? "" : String(row.name);
    const parsed = Number(row?.count);
    const count = Number.isFinite(parsed) ? parsed : 0;
    const id = organizationKey(name);
    let group = groups.get(id);
    if (!group) {
      group = { spellings: new Map(), count: 0 };
      groups.set(id, group);
    }
    group.count += count;
    group.spellings.set(name, (group.spellings.get(name) || 0) + count);
  }
  return [...groups.values()].map((group) => {
    let name;
    let frequency;
    for (const [spelling, spellingCount] of group.spellings) {
      if (name === undefined || preferSpelling(spelling, name, spellingCount, frequency)) {
        name = spelling;
        frequency = spellingCount;
      }
    }
    return { name, count: group.count };
  });
}
