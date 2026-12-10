/**
 * Resolves a project's photo URL from the available fields.
 * Normalises http→https when safe, rejects empty/invalid values.
 *
 * Supported fields (in priority order):
 * - properties.image (current catalogue field)
 * - properties.image_url
 * - properties.photo_url
 * - properties.thumbnail_url
 * - properties.cover_image
 * - properties.images[0] (if array)
 * - properties.media[0]?.url (if array of objects)
 *
 * @param {GeoJSON.Feature|GeoJSON.Feature["properties"]} project - Project feature or its properties
 * @returns {string|null} Valid HTTPS photo URL or null if none available
 */
export function resolveProjectPhotoUrl(project) {
  const props = project?.properties ?? project;
  if (!props || typeof props !== "object") return null;

  const candidates = [
    props.image,
    props.image_url,
    props.photo_url,
    props.thumbnail_url,
    props.cover_image,
    Array.isArray(props.images) ? props.images[0] : null,
    Array.isArray(props.media) ? props.media[0]?.url : null,
  ];

  for (const raw of candidates) {
    const url = normalisePhotoUrl(raw);
    if (url) return url;
  }
  return null;
}

/**
 * Normalises a raw URL value:
 * - Returns null for empty, non-string, or non-http(s) values
 * - Upgrades http:// to https:// when the host looks safe (no localhost, no private IPs)
 * - Validates URL structure
 */
function normalisePhotoUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  // Only allow http/https
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  // Reject localhost and private IPs (basic check)
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
    host === "127.0.0.1" ||
    host === "0.0.0.0"
  ) {
    return null;
  }

  // Upgrade http to https for known safe patterns (CDN, object storage, etc.)
  // We only do this when the host doesn't look like a private/internal service.
  if (url.protocol === "http:") {
    url.protocol = "https:";
  }

  return url.toString();
}

/**
 * In-memory cache for on-demand project detail fetches.
 * Key: projectId, Value: Promise<string|null> (the photo URL or null)
 */
const photoDetailCache = new Map();

/**
 * Fetches a project's detail from the server to get its photo URL.
 * Uses the existing /api/projects/runs/{runId}/geojson endpoint pattern
 * or a dedicated detail endpoint if available.
 *
 * @param {string} projectId - The project ID
 * @param {AbortSignal} [signal] - Optional abort signal for cleanup
 * @returns {Promise<string|null>} Photo URL or null
 */
export async function fetchProjectPhotoUrl(projectId, signal) {
  // Check cache first
  const cached = photoDetailCache.get(projectId);
  if (cached) return cached;

  // Create the fetch promise
  const promise = (async () => {
    try {
      // Try to fetch from the project detail endpoint
      // The catalogue uses /api/projects which returns all features.
      // For a single project detail, we check if there's a dedicated endpoint.
      // For now, we assume the catalogue already has the image field.
      // This function is a placeholder for when a detail endpoint exists.
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        signal,
        headers: { Accept: "application/json" },
      });

      if (!response.ok) return null;

      const data = await response.json();
      const photoUrl = resolveProjectPhotoUrl(data);
      return photoUrl;
    } catch {
      return null;
    }
  })();

  // Cache the promise (not just the result) to deduplicate in-flight requests
  photoDetailCache.set(projectId, promise);

  try {
    return await promise;
  } finally {
    // Keep the cached result (resolved promise) for the session
    // The Map will hold the resolved value after the promise settles
  }
}

/**
 * Clears the photo detail cache (e.g., on language change or logout).
 */
export function clearProjectPhotoCache() {
  photoDetailCache.clear();
}
