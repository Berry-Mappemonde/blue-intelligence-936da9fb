/** Official pages that name the three BVI clearance docks whose snapshot links were empty. */
export const BVI_ROAD_TOWN_JETTY_NOTICE =
  "https://gov.vg/news/bvi-ports-authority-announces-temporary-closure-road-town-jetty-building-essential-health-and";
export const BVI_IMMIGRATION_OFFICES = "https://gov.vg/department-immigration";
export const BVI_PORTS_FACILITIES = "https://bviports.org/about/facilities";

export function bviOfficialSourceUrls(name: unknown, zone: unknown): string[] | null {
  if (zone !== "British Virgin Islands" || typeof name !== "string") return null;
  if (/soper|sopher|west end/i.test(name))
    return [BVI_ROAD_TOWN_JETTY_NOTICE, BVI_IMMIGRATION_OFFICES, BVI_PORTS_FACILITIES];
  if (/great harbour|dog hole|jost van dyke/i.test(name))
    return [BVI_IMMIGRATION_OFFICES, BVI_PORTS_FACILITIES];
  if (/road town/i.test(name)) return [BVI_ROAD_TOWN_JETTY_NOTICE, BVI_PORTS_FACILITIES];
  return null;
}
