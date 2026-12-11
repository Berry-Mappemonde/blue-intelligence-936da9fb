/**
 * Returns the value as a URL string only when it parses as an absolute
 * http(s) URL, otherwise null. The scheme is never rewritten. The result is
 * the parsed href, so quotes and angle brackets come back percent-encoded.
 *
 * @param {unknown} raw
 * @returns {string|null}
 */
export function safeHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.href;
}

/**
 * Resolves a project's photo URL from the project record itself.
 * The catalogue publishes a single photo field, `image`. Nothing is fetched.
 *
 * @param {GeoJSON.Feature|GeoJSON.Feature["properties"]} project - Project feature or its properties
 * @returns {string|null} The record's http(s) photo URL, or null if there is none
 */
export function resolveProjectPhotoUrl(project) {
  const props = project?.properties ?? project;
  if (!props || typeof props !== "object") return null;
  return safeHttpUrl(props.image);
}
