/**
 * Spec MapLibre de l'overlay hebdomadaire tippecanoe
 * (`-L projects|marinas|anchorages|capitaineries|amp|poe|route`).
 */
export const BI_OVERLAY_SOURCE_ID = "bi-weekly";

export const OVERLAY_LAYER_COLORS = {
  projects: "#06b6d4",
  marinas: "#ef4444",
  anchorages: "#f97316",
  capitaineries: "#7dd3fc",
  amp: "#22c55e",
  poe: "#d97706",
  route: "#38bdf8",
};

/** A PMTiles v3 archive starts with the 7 ASCII bytes "PMTiles". */
export function looksLikePmtiles(bytes) {
  if (!bytes || bytes.length < 7) return false;
  return String.fromCharCode(...Array.from(bytes.slice(0, 7))) === "PMTiles";
}

const archiveChecks = new Map();
/**
 * Checks the first bytes before handing the URL to MapLibre. When the relay
 * serves something else (an HTML page while the weekly file is missing), the
 * overlay stays off instead of throwing "Wrong magic number" on every load.
 */
export function checkPmtilesArchive(url, fetcher = typeof fetch === "function" ? fetch : null) {
  if (!fetcher) return Promise.resolve(false);
  if (!archiveChecks.has(url)) {
    archiveChecks.set(
      url,
      fetcher(url, { headers: { Range: "bytes=0-6" } })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => looksLikePmtiles(buf ? new Uint8Array(buf) : null))
        .catch(() => false),
    );
  }
  return archiveChecks.get(url);
}

export function overlayUrlFromEnv() {
  return "/tiles/bi-overlay/current.pmtiles";
}

export function absoluteOverlayUrl(raw, origin) {
  const url = raw || overlayUrlFromEnv();
  if (!url.startsWith("/tiles/") || url.startsWith("//") || url.includes("\\"))
    throw new Error("BI overlays must use same-origin tile relays");
  const base = origin || (typeof window !== "undefined" ? window.location.origin : "");
  if (!base) return url;
  return new URL(url, `${base.replace(/\/$/, "")}/`).href;
}

export function overlayPmtilesHref(raw, origin) {
  const abs = absoluteOverlayUrl(raw, origin);
  if (abs.startsWith("pmtiles://")) return abs;
  return `pmtiles://${abs}`;
}

export function overlayStyle(pmtilesHref) {
  return {
    version: 8,
    name: "Blue Intelligence overlay",
    sources: {
      [BI_OVERLAY_SOURCE_ID]: {
        type: "vector",
        url: pmtilesHref,
      },
    },
    layers: [
      {
        id: "bi-overlay-route",
        type: "line",
        source: BI_OVERLAY_SOURCE_ID,
        "source-layer": "route",
        paint: {
          "line-color": OVERLAY_LAYER_COLORS.route,
          "line-width": 2,
          "line-opacity": 0.75,
        },
      },
      {
        id: "bi-overlay-amp",
        type: "fill",
        source: BI_OVERLAY_SOURCE_ID,
        "source-layer": "amp",
        paint: {
          "fill-color": OVERLAY_LAYER_COLORS.amp,
          "fill-opacity": 0.18,
        },
      },
      ...["projects", "marinas", "anchorages", "capitaineries", "poe"].map((id) => ({
        id: `bi-overlay-${id}`,
        type: "circle",
        source: BI_OVERLAY_SOURCE_ID,
        "source-layer": id,
        paint: {
          "circle-radius": 3,
          "circle-color": OVERLAY_LAYER_COLORS[id],
          "circle-opacity": 0.85,
          "circle-stroke-width": 0.6,
          "circle-stroke-color": "#0f172a",
        },
      })),
    ],
  };
}
