const PARTS = [
  { key: "source", label: "poePartSource", color: "#fbbf24" },
  { key: "reading", label: "poePartReading", color: "#38bdf8" },
  { key: "map", label: "poePartMap", color: "#2dd4bf" },
  { key: "external", label: "poePartExternal", color: "#a78bfa" },
];

export function breakdownModel(parts, reasons, reasonsEn, lang) {
  const entries = PARTS.map((p) => ({
    ...p,
    value: Math.max(0, Number(parts?.[p.key]) || 0),
  })).filter((p) => p.value > 0);
  return {
    entries,
    total: entries.reduce((sum, p) => sum + p.value, 0),
    // Les raisons sont produites en français ; l'API en fournit la traduction.
    list: lang === "en" ? reasonsEn || [] : reasons || [],
  };
}
