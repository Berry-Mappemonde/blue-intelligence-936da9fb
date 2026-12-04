/**
 * Zoom used when the map flies to a project from the sidebar.
 *
 * The basemap carries no place labels, so a close zoom (the old floor was 10)
 * lands on a blank grey coastline with nothing to orient by, and keeping a
 * deeper current zoom made it worse. Clamp to a regional view instead: close
 * enough to see the coast the project sits on, far enough to see where it is.
 */
export const PROJECT_FLY_MIN_ZOOM = 6;
export const PROJECT_FLY_MAX_ZOOM = 8;

export function projectFlyZoom(currentZoom) {
  const z = Number.isFinite(currentZoom) ? currentZoom : PROJECT_FLY_MIN_ZOOM;
  return Math.min(PROJECT_FLY_MAX_ZOOM, Math.max(PROJECT_FLY_MIN_ZOOM, z));
}
