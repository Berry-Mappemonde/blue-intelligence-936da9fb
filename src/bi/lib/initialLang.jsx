// English is the default; a stored "bi.lang" choice (from the FR/EN toggle) overrides it.
export function readStoredLang(
  storage = typeof localStorage === "undefined" ? undefined : localStorage,
) {
  try {
    const v = storage?.getItem("bi.lang");
    if (v === "fr" || v === "en") return v;
  } catch (_) {
    /* storage disabled */
  }
  return "en";
}
