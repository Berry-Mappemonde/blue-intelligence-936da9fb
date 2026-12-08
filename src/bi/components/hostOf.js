/** Hostname without a leading www. Invalid URLs: "string" → String(url), "empty" → url || "". */
export function hostOf(url, invalid = "string") {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (_) {
    return invalid === "empty" ? url || "" : String(url);
  }
}
