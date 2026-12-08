/** Harbour offices mis-tagged as leisure=marina on OSM belong on capitaineries, not marinas. */
const HARBOUR_OFFICE_MARINA_NAME =
  /(?:^|\b)(?:port\s+authorit(?:y|ies)|harbou?r\s+(?:master|office|authorit(?:y|ies))|autorit[ée]s?\s+portuaires?|capitaineries?|direction\s+(?:des\s+)?ports)(?:\b|$)/iu;

export function isHarbourOfficeMarinaName(name: unknown): boolean {
  const text = String(name ?? "").trim();
  return text.length > 0 && HARBOUR_OFFICE_MARINA_NAME.test(text);
}
