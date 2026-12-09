/**
 * Header count for a list panel: "938 areas", or "212 of 938 areas" while a
 * search or filter is narrowing the list, so the number always matches the rows.
 */
export function listCount(t, { matched, total, noun, filtering }) {
  const n = (value) => (typeof t.num === "function" ? t.num(value) : String(value));
  if (!filtering) return `${n(total)} ${noun}`;
  return `${t("listCountOf").replace("{shown}", n(matched)).replace("{total}", n(total))} ${noun}`;
}
