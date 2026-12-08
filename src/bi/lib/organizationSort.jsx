export function sortOrganizations(organizations = [], order = "alphabetical", lang = "en") {
  const alphabetical = (a, b) =>
    String(a.name).localeCompare(String(b.name), lang, { sensitivity: "base" });
  return [...organizations].sort((a, b) =>
    order === "most-projects"
      ? Number(b.count || 0) - Number(a.count || 0) || alphabetical(a, b)
      : alphabetical(a, b),
  );
}
