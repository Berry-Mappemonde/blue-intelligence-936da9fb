export const SDB_FORBIDDEN = "SDB_FORBIDDEN";

const SATELLITE_BATHYMETRY = /\bsdb(?:100m|[_-]|Depth|\b)|satellite[-_\s]+derived|BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001/i;

export function mentionsSatelliteDerivedBathymetry(value: unknown): boolean {
  if (typeof value === "string") return SATELLITE_BATHYMETRY.test(value);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, item]) =>
      SATELLITE_BATHYMETRY.test(key) || mentionsSatelliteDerivedBathymetry(item),
    );
  }
  return false;
}
