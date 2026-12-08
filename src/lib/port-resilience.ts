// M11 maritime infrastructure resilience: quay freeboard on one datum.
//
// F = Z_quay - (HAT + eta_T + dSLR(t) - v_up*dt)
//
// Z_quay is an explicit user input with a mandatory datum. It is never copied
// from a measurement or from the Leopard 46 demo vessel.
// HAT is Highest Astronomical Tide on the station datum (STND).
// eta_T is a tide-free anomaly from an M2/M1 ledger fact when one is present.
// dSLR(t) is the committed AR6 median (or percentile) at year t. Missing years
// are absent and are not interpolated.
// v_up is GNSS vertical land motion, positive upward, converted mm/yr → m/yr.
// dt is t − 2005, the same AR6 baseline center used by M1.
//
// ETOPO is rejected as channel depth, berth depth, and safe pass. This module
// does not compute under-keel clearance or any navigable depth.
import sanJuanDatums from "./fixtures/coops-datums-9755371.json";
import {
  AR6_BASELINE_CENTER_YEAR,
  AR6_SOURCE,
  M1_SCENARIOS,
  ar6Slice,
  type M1Scenario,
} from "./compound-flood";
import { DEMO_VESSEL_PRESET_ID, type DemoVesselInput } from "./demo-vessel";
import {
  ICESAT2_FORBIDDEN,
  mentionsIcesat2,
  mentionsSatelliteDerivedBathymetry,
  SDB_FORBIDDEN,
} from "./bathymetry-source";
import type { LandfallFactKind, LedgerFact } from "./landfall-ledger";

export const M11_MODULE_ID = "m11" as const;
export const FREEBOARD_FORMULA = "F = Z_quay - (HAT + eta_T + dSLR(t) - v_up*dt)";
export const M11_YEARS = [2026, 2050, 2100] as const;
export const M11_CARD_SCENARIO: M1Scenario = "SSP2-4.5";
export const SAN_JUAN_COOPS_STATION_ID = "9755371";
export const ETOPO_FORBIDDEN_FOR_PORT_ACCESS = "ETOPO_FORBIDDEN";
export const SERVICE_KEYS = ["berth", "supply", "tech", "shore"] as const;
export const M11_DEMO_LABEL = {
  en: "Demo user input — Leopard 46",
  fr: "Entrée utilisateur de démo — Leopard 46",
} as const;
export const M11_NOT_FOR_NAV = {
  en: "Not for navigation",
  fr: "Ne pas utiliser pour la navigation",
} as const;

export type M11Year = (typeof M11_YEARS)[number];
export type ServiceKey = (typeof SERVICE_KEYS)[number];
export type M11Tag = "measured" | "derived" | "absent" | "user_input";
export type DatumReason = "OK" | "DATUM_MISSING" | "DATUM_TABLE_ABSENT" | "DATUM_UNKNOWN";
export type PlaceKind = "port" | "marina" | "other";
export type CollectionState = "ok" | "unavailable" | "not_applicable";

export interface M11Source {
  id: string;
  labelEn: string;
  labelFr: string;
  url?: string;
  doi?: string;
}

export interface M11Fact {
  moduleId: typeof M11_MODULE_ID;
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  tag: M11Tag;
  provenanceEn: string;
  provenanceFr: string;
  uncertainty: number | null;
  source: M11Source;
}

export interface DatumPlane {
  name: string;
  description: string | null;
  metersAboveStation: number;
}

export interface ParsedHatDatums {
  units: string | null;
  epoch: string | null;
  hatDate: string | null;
  hatM: number | null;
  hatReason: string | null;
  planes: DatumPlane[];
}

export interface HatForStation {
  hatM: number | null;
  hatAbsentReason: string | null;
  planes: DatumPlane[];
  epoch: string | null;
  hatDate: string | null;
}

export interface ServiceItem {
  key: ServiceKey;
  items: string[];
}

export interface PlaceServices {
  matched: boolean;
  name: string | null;
  services: ServiceItem[];
  placeKind: PlaceKind;
}

export interface ModuleFactRef {
  factId: string;
  value: number | string | null;
  unit?: string | null;
  kind?: string;
  tag?: string;
}

export interface EtaPick {
  valueM: number | null;
  factId: string | null;
}

export interface QuayResolution {
  zQuayM: number | null;
  zQuayReason: string | null;
  canonicalDatum: string | null;
  datumReason: DatumReason;
  datumOffsetM: number | null;
  zOnStationM: number | null;
  accepted: boolean;
}

export interface ChannelDepthResult {
  ok: false;
  code:
    | typeof ETOPO_FORBIDDEN_FOR_PORT_ACCESS
    | typeof SDB_FORBIDDEN
    | typeof ICESAT2_FORBIDDEN
    | "NOT_A_CHANNEL_DEPTH";
  depthM: null;
  berthDepthM: null;
  safePassM: null;
  reasonEn: string;
  reasonFr: string;
}

export interface BuildM11Input {
  zQuayRaw: unknown;
  datum: string | null;
  hatM: number | null;
  hatAbsentReason: string | null;
  hatEpoch: string | null;
  hatDate: string | null;
  planes: readonly DatumPlane[];
  etaM: number | null;
  etaFactId: string | null;
  stationId: string | null;
  vUpMmPerYr: number | null;
  vUpSigmaMmPerYr: number | null;
  services: readonly ServiceItem[];
  placeKind: PlaceKind;
  placeMatched: boolean;
  collectionState: CollectionState;
  vessel: DemoVesselInput | null;
  channelProbe: object | null;
}

export interface PortAccessYearCard {
  year: M11Year;
  scenario: M1Scenario;
  freeboardM: number | null;
  tag: M11Tag;
  reasonEn: string | null;
  reasonFr: string | null;
}

export interface PortAccessCard {
  scenario: M1Scenario;
  years: PortAccessYearCard[];
  services: { key: string; value: string }[];
  servicesNoteEn: string | null;
  servicesNoteFr: string | null;
}

const ELEVATION_DATUMS = new Set([
  "STND",
  "MHHW",
  "MHW",
  "DTL",
  "MTL",
  "MSL",
  "MLW",
  "MLLW",
  "NAVD88",
  "NGVD29",
  "PRVD02",
  "IGLD85",
  "CRD",
  "LWD",
]);

const ETA_PRIORITY = ["m2:eta-total-m", "m1:eta-t", "m1:eta-t-m"] as const;

const QUAY_USER_SOURCE: M11Source = {
  id: "user-input",
  labelEn: "User input",
  labelFr: "Entrée utilisateur",
};
const VESSEL_SOURCE: M11Source = {
  id: "user-input",
  labelEn: M11_DEMO_LABEL.en,
  labelFr: M11_DEMO_LABEL.fr,
};
const COOPS_SOURCE: M11Source = {
  id: "noaa-coops",
  labelEn: "NOAA CO-OPS",
  labelFr: "NOAA CO-OPS",
  url: "https://api.tidesandcurrents.noaa.gov/",
};
const GNSS_SOURCE: M11Source = {
  id: "unavco-gnss",
  labelEn: "EarthScope GNSS (UNAVCO)",
  labelFr: "GNSS EarthScope (UNAVCO)",
};
const PORT_SOURCE: M11Source = {
  id: "bi-poe-ports",
  labelEn: "Blue Intelligence ports of entry",
  labelFr: "Ports d’entrée Blue Intelligence",
};
const MARINA_SOURCE: M11Source = {
  id: "bi-marinas",
  labelEn: "Blue Intelligence marinas (OpenStreetMap)",
  labelFr: "Marinas Blue Intelligence (OpenStreetMap)",
};
const POLICY_SOURCE: M11Source = {
  id: "port-access-policy",
  labelEn: "Port-access rule",
  labelFr: "Règle d’accès portuaire",
};

const VESSEL_FIELDS = [
  ["draftM", "m11:vessel-draft", "Vessel draft", "Tirant d’eau du navire"],
  [
    "safetyMarginM",
    "m11:vessel-safety-margin",
    "Vessel safety margin",
    "Marge de sécurité du navire",
  ],
  ["chartSoundingM", "m11:vessel-chart-sounding", "Vessel chart sounding", "Sonde carte du navire"],
  [
    "dockHeightAboveMllwM",
    "m11:vessel-dock-height",
    "Vessel dock height above MLLW",
    "Hauteur de quai du navire au-dessus de MLLW",
  ],
] as const;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** -999, MM, NaN and blank become null with an explicit reason. Finite numbers pass. */
export function parseUserMetres(raw: unknown): { valueM: number | null; reason: string | null } {
  if (raw == null) return { valueM: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { valueM: null, reason: "not_a_number" };
    if (raw === -999) return { valueM: null, reason: "sentinel" };
    return { valueM: raw, reason: null };
  }
  if (typeof raw !== "string") return { valueM: null, reason: "not_a_number" };
  const text = raw.trim();
  if (text === "") return { valueM: null, reason: "empty" };
  if (text.toUpperCase() === "MM") return { valueM: null, reason: "missing" };
  if (text.toLowerCase() === "nan") return { valueM: null, reason: "not_a_number" };
  if (text === "-999" || text === "-999.0" || text === "-999.00") {
    return { valueM: null, reason: "sentinel" };
  }
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return { valueM: null, reason: "not_a_number" };
  if (parsed === -999) return { valueM: null, reason: "sentinel" };
  return { valueM: parsed, reason: null };
}

function metersFactor(
  units: string | null,
): { factor: number; reason: string | null } | { factor: null; reason: string } {
  const name = (units ?? "").trim().toLowerCase();
  if (name === "meters" || name === "meter" || name === "m" || name === "metric") {
    return { factor: 1, reason: null };
  }
  if (name === "feet" || name === "foot" || name === "ft" || name === "english") {
    return { factor: 0.3048, reason: "converted_from_feet" };
  }
  return { factor: null, reason: "unrecognized_units" };
}

function textField(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** NOAA datums document: elevation planes on STND, plus HAT when published. Ranges such as GT are not planes. */
export function parseHatDatums(body: unknown): ParsedHatDatums {
  const root = record(body);
  if (!root || !Array.isArray(root["datums"])) {
    return {
      units: null,
      epoch: null,
      hatDate: null,
      hatM: null,
      hatReason: "unreadable_datums",
      planes: [],
    };
  }
  const units = textField(root["units"]);
  const scale = metersFactor(units);
  const epoch = textField(root["epoch"]);
  const hatDate = textField(root["HATdate"]);
  const allowed = new Set(ELEVATION_DATUMS);
  const orthometric = textField(root["OrthometricDatum"]);
  if (orthometric) allowed.add(orthometric.toUpperCase());
  const planes: DatumPlane[] = [];
  if (scale.factor != null) {
    for (const item of root["datums"]) {
      const row = record(item);
      const name = textField(row?.["name"]);
      if (!name || !allowed.has(name.toUpperCase())) continue;
      const parsed = parseUserMetres(row?.["value"]);
      if (parsed.valueM == null) continue;
      planes.push({
        name: name.toUpperCase() === name ? name : name.toUpperCase(),
        description: textField(row?.["description"]),
        metersAboveStation: parsed.valueM * scale.factor,
      });
    }
    for (const [name, dateKey] of [
      ["HAT", "HATdate"],
      ["LAT", "LATdate"],
    ] as const) {
      const parsed = parseUserMetres(root[name]);
      if (parsed.valueM == null) continue;
      planes.push({
        name,
        description:
          dateKey === "HATdate" ? "Highest Astronomical Tide" : "Lowest Astronomical Tide",
        metersAboveStation: parsed.valueM * scale.factor,
      });
    }
  }
  const hat = parseUserMetres(root["HAT"]);
  if (scale.factor == null) {
    return { units, epoch, hatDate, hatM: null, hatReason: scale.reason, planes: [] };
  }
  return {
    units,
    epoch,
    hatDate,
    hatM: hat.valueM == null ? null : hat.valueM * scale.factor,
    hatReason: hat.reason ?? scale.reason,
    planes,
  };
}

export function sanJuanRecordedDatums(): ParsedHatDatums {
  return parseHatDatums(sanJuanDatums);
}

/**
 * Live CO-OPS datums relay publishes MHHW, MLLW and GT only.
 * HAT for station 9755371 comes from the recorded NOAA document.
 * Any other station, or a relay that did not answer, stays absent.
 */
export function hatForCoopsStation(stationId: string | null, relayReached: boolean): HatForStation {
  if (!relayReached) {
    return {
      hatM: null,
      hatAbsentReason: "relay_unavailable",
      planes: [],
      epoch: null,
      hatDate: null,
    };
  }
  if (stationId == null) {
    return { hatM: null, hatAbsentReason: "no_station", planes: [], epoch: null, hatDate: null };
  }
  if (stationId !== SAN_JUAN_COOPS_STATION_ID) {
    return {
      hatM: null,
      hatAbsentReason: "station_not_san_juan",
      planes: [],
      epoch: null,
      hatDate: null,
    };
  }
  const parsed = sanJuanRecordedDatums();
  return {
    hatM: parsed.hatM,
    hatAbsentReason: parsed.hatM == null ? (parsed.hatReason ?? "unreadable_datums") : null,
    planes: parsed.planes,
    epoch: parsed.epoch,
    hatDate: parsed.hatDate,
  };
}

export function resolveQuayInput(
  zQuayRaw: unknown,
  datum: string | null,
  planes: readonly DatumPlane[],
): QuayResolution {
  const parsed = mentionsIcesat2(zQuayRaw)
    ? { valueM: null, reason: ICESAT2_FORBIDDEN }
    : mentionsSatelliteDerivedBathymetry(zQuayRaw)
      ? { valueM: null, reason: SDB_FORBIDDEN }
      : mentionsEtopo(zQuayRaw)
        ? { valueM: null, reason: ETOPO_FORBIDDEN_FOR_PORT_ACCESS }
        : parseUserMetres(zQuayRaw);
  const named = (datum ?? "").trim();
  let datumReason: DatumReason = "OK";
  let canonicalDatum: string | null = null;
  let datumOffsetM: number | null = null;
  if (!named) datumReason = "DATUM_MISSING";
  else if (planes.length === 0) datumReason = "DATUM_TABLE_ABSENT";
  else {
    const plane = planes.find((item) => item.name.toUpperCase() === named.toUpperCase());
    if (!plane) datumReason = "DATUM_UNKNOWN";
    else {
      canonicalDatum = plane.name;
      datumOffsetM = plane.metersAboveStation;
    }
  }
  const zOk = parsed.valueM != null && parsed.reason == null;
  const datumOk = datumReason === "OK" && canonicalDatum != null && datumOffsetM != null;
  return {
    zQuayM: parsed.valueM,
    zQuayReason: parsed.reason,
    canonicalDatum,
    datumReason,
    datumOffsetM,
    zOnStationM:
      zOk && datumOk && parsed.valueM != null && datumOffsetM != null
        ? parsed.valueM + datumOffsetM
        : null,
    accepted: zOk && datumOk,
  };
}

export function quayFreeboardM(input: {
  zQuayOnStationM: number;
  hatM: number;
  etaTM: number;
  dslrM: number;
  vUpMmPerYr: number;
  year: number;
  baselineYear?: number;
}): number | null {
  const baseline = input.baselineYear ?? AR6_BASELINE_CENTER_YEAR;
  const terms = [
    input.zQuayOnStationM,
    input.hatM,
    input.etaTM,
    input.dslrM,
    input.vUpMmPerYr,
    input.year,
    baseline,
  ];
  if (terms.some((value) => typeof value !== "number" || !Number.isFinite(value))) return null;
  const dt = input.year - baseline;
  const vUpMPerYr = input.vUpMmPerYr / 1000;
  return input.zQuayOnStationM - (input.hatM + input.etaTM + input.dslrM - vUpMPerYr * dt);
}

export function etaFromModuleFacts(facts: readonly ModuleFactRef[]): EtaPick {
  for (const id of ETA_PRIORITY) {
    const fact = facts.find((entry) => entry.factId === id);
    if (!fact) continue;
    if (fact.tag === "absent" || fact.kind === "unavailable") continue;
    if (fact.unit != null && fact.unit !== "m") continue;
    const parsed = parseUserMetres(fact.value);
    if (parsed.valueM == null || parsed.reason != null) continue;
    return { valueM: parsed.valueM, factId: id };
  }
  return { valueM: null, factId: null };
}

function serviceItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (text !== "") items.push(text);
  }
  return items;
}

/** Keep only berth, supply, tech and shore when svc[q] is a non-empty list. */
export function presentServices(
  properties: Record<string, unknown> | null | undefined,
): ServiceItem[] {
  const svc = record(properties?.["svc"]);
  if (!svc) return [];
  const found: ServiceItem[] = [];
  for (const key of SERVICE_KEYS) {
    const items = serviceItems(svc[key]);
    if (items.length > 0) found.push({ key, items });
  }
  return found;
}

export function placeKindOf(type: string | null | undefined): PlaceKind {
  return type === "port" || type === "marina" ? type : "other";
}

function sameId(value: unknown, id: string): boolean {
  return (typeof value === "string" || typeof value === "number") && String(value) === id;
}

export function servicesForPlace(
  place: { id: string; type?: string | null },
  collection: unknown,
): PlaceServices {
  const placeKind = placeKindOf(place.type);
  if (placeKind === "other") return { matched: false, name: null, services: [], placeKind };
  const root = record(collection);
  const list = root && Array.isArray(root["features"]) ? root["features"] : [];
  for (const feature of list) {
    const properties = record(record(feature)?.["properties"]);
    if (!properties) continue;
    const matched =
      sameId(properties["id"], place.id) ||
      sameId(properties["osm_id"], place.id) ||
      sameId(properties["site_id"], place.id);
    if (!matched) continue;
    const name = textField(properties["name"]);
    return { matched: true, name, services: presentServices(properties), placeKind };
  }
  return { matched: false, name: null, services: [], placeKind };
}

function mentionsEtopo(value: unknown): boolean {
  if (typeof value === "string") return /etopo/i.test(value);
  if (Array.isArray(value)) return value.some((item) => mentionsEtopo(item));
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, item]) => /etopo/i.test(key) || mentionsEtopo(item));
  }
  return false;
}

/** ETOPO, ICESat-2 and SDB are hard rejections for navigable depth. */
export function assessChannelDepth(input: object | null): ChannelDepthResult {
  if (input != null && mentionsEtopo(input)) {
    return {
      ok: false,
      code: ETOPO_FORBIDDEN_FOR_PORT_ACCESS,
      depthM: null,
      berthDepthM: null,
      safePassM: null,
      reasonEn:
        "ETOPO is rejected as channel depth, berth depth, and safe pass. No navigable depth is computed.",
      reasonFr:
        "ETOPO est rejeté comme profondeur de chenal, profondeur de poste et passage sûr. Aucune profondeur navigable n’est calculée.",
    };
  }
  if (mentionsIcesat2(input)) {
    return {
      ok: false,
      code: ICESAT2_FORBIDDEN,
      depthM: null,
      berthDepthM: null,
      safePassM: null,
      reasonEn: "ICESat-2 ATL24 is forbidden for channel depth, berth depth, and safe pass.",
      reasonFr:
        "ICESat-2 ATL24 est interdit pour la profondeur de chenal, la profondeur de poste et le passage sûr.",
    };
  }
  if (mentionsSatelliteDerivedBathymetry(input)) {
    return {
      ok: false,
      code: SDB_FORBIDDEN,
      depthM: null,
      berthDepthM: null,
      safePassM: null,
      reasonEn:
        "Satellite-derived bathymetry is forbidden for channel depth, berth depth, and safe pass.",
      reasonFr:
        "La bathymétrie dérivée de données satellitaires est interdite pour la profondeur de chenal, la profondeur de poste et le passage sûr.",
    };
  }
  return {
    ok: false,
    code: "NOT_A_CHANNEL_DEPTH",
    depthM: null,
    berthDepthM: null,
    safePassM: null,
    reasonEn:
      "No channel depth, berth depth, or safe pass is computed. A port record is not a hydrographic survey, and ETOPO is forbidden.",
    reasonFr:
      "Aucune profondeur de chenal, profondeur de poste ou passage sûr n’est calculée. Une fiche de port n’est pas un levé hydrographique, et ETOPO est interdit.",
  };
}

export function m11Kind(tag: M11Tag): LandfallFactKind {
  if (tag === "measured") return "measured";
  if (tag === "derived") return "computed";
  if (tag === "user_input") return "user_input";
  return "unavailable";
}

export function m11FactToLedger(entry: M11Fact): LedgerFact {
  return {
    moduleId: entry.moduleId,
    factId: entry.factId,
    labelEn: entry.labelEn,
    labelFr: entry.labelFr,
    value: entry.tag === "absent" ? null : entry.value,
    unit: entry.unit,
    kind: m11Kind(entry.tag),
    source: entry.source,
    ...(entry.source.doi ? { doi: entry.source.doi } : {}),
    uncertainty: entry.uncertainty,
    caveatEn: entry.provenanceEn,
    caveatFr: entry.provenanceFr,
  };
}

function show(value: number): string {
  const text = Number(value.toPrecision(12)).toString();
  return text === "-0" ? "0" : text;
}

function makeFact(entry: M11Fact): M11Fact {
  if (entry.tag === "absent" && entry.value !== null) {
    throw new Error(`Absent fact ${entry.factId} cannot carry a value`);
  }
  return entry;
}

function datumCopy(reason: DatumReason): { en: string; fr: string } {
  if (reason === "DATUM_MISSING") {
    return {
      en: "DATUM_MISSING. Quay elevation without a datum is rejected and is not published as a height.",
      fr: "DATUM_MISSING. Une altitude de quai sans référence est rejetée et n’est pas publiée comme hauteur.",
    };
  }
  if (reason === "DATUM_TABLE_ABSENT") {
    return {
      en: "DATUM_TABLE_ABSENT. This station has no published elevation planes, so the quay cannot be shifted onto one datum.",
      fr: "DATUM_TABLE_ABSENT. Cette station n’a pas de plans d’élévation publiés : le quai ne peut pas être ramené à une seule référence.",
    };
  }
  if (reason === "DATUM_UNKNOWN") {
    return {
      en: "DATUM_UNKNOWN. The named datum is not an elevation plane in the published table. Ranges such as GT are not datums.",
      fr: "DATUM_UNKNOWN. La référence nommée n’est pas un plan d’élévation de la table publiée. Les marnages comme GT ne sont pas des références.",
    };
  }
  return {
    en: "Datum matched a published elevation plane on the station datum.",
    fr: "La référence correspond à un plan d’élévation publié sur le zéro de la station.",
  };
}

function numberCopy(reason: string | null): { en: string; fr: string } {
  if (
    reason === SDB_FORBIDDEN ||
    reason === ICESAT2_FORBIDDEN ||
    reason === ETOPO_FORBIDDEN_FOR_PORT_ACCESS
  ) {
    return {
      en: `${reason}. Quay elevation must be an explicit user input.`,
      fr: `${reason}. L’altitude du quai doit être fournie par l’utilisateur.`,
    };
  }
  if (reason === "sentinel") {
    return {
      en: "Sentinel (-999) removed. The value is null and is not interpolated.",
      fr: "Sentinelle (-999) retirée. La valeur est nulle et n’est pas interpolée.",
    };
  }
  if (reason === "missing") {
    return {
      en: "MM removed. The value is null and is not interpolated.",
      fr: "MM retiré. La valeur est nulle et n’est pas interpolée.",
    };
  }
  if (reason === "empty") {
    return {
      en: "Quay elevation is empty. No height is assumed.",
      fr: "L’altitude du quai est vide. Aucune hauteur n’est supposée.",
    };
  }
  if (reason === "not_a_number") {
    return {
      en: "Quay elevation is not a finite number. NaN is not interpolated.",
      fr: "L’altitude du quai n’est pas un nombre fini. NaN n’est pas interpolé.",
    };
  }
  return {
    en: "Explicit user input. Not copied from a measurement or from the Leopard 46 demo vessel.",
    fr: "Entrée utilisateur explicite. Ni copiée d’une mesure, ni reprise du préréglage démo Leopard 46.",
  };
}

function hatCopy(
  reason: string | null,
  epoch: string | null,
  hatDate: string | null,
  hatM: number | null,
): { en: string; fr: string } {
  if (hatM != null) {
    const epochText = epoch ?? "epoch not stated";
    const dateText = hatDate ?? "date not stated";
    return {
      en: `Recorded NOAA CO-OPS datums for station ${SAN_JUAN_COOPS_STATION_ID}. The live datums relay publishes MHHW, MLLW and GT only, so HAT is read from that recorded document on station datum STND. Epoch ${epochText}. HAT date ${dateText}.`,
      fr: `Références NOAA CO-OPS enregistrées pour la station ${SAN_JUAN_COOPS_STATION_ID}. Le relais des références ne publie que MHHW, MLLW et GT : la HAT est lue dans ce document enregistré, sur le zéro de station STND. Époque ${epochText}. Date HAT ${dateText}.`,
    };
  }
  const sentences: Record<string, { en: string; fr: string }> = {
    relay_unavailable: {
      en: "The CO-OPS relay did not answer. The San Juan HAT document is not applied without a station id.",
      fr: "Le relais CO-OPS n’a pas répondu. Le document HAT de San Juan n’est pas appliqué sans identifiant de station.",
    },
    no_station: {
      en: "No CO-OPS station was selected. HAT is absent.",
      fr: "Aucune station CO-OPS n’a été choisie. La HAT est absente.",
    },
    station_not_san_juan: {
      en: "HAT is absent. The live datums relay does not publish HAT, and the recorded HAT document is only for station 9755371.",
      fr: "La HAT est absente. Le relais des références ne publie pas la HAT, et le document HAT enregistré ne concerne que la station 9755371.",
    },
    sentinel: {
      en: "HAT sentinel removed. The value is null and is not replaced.",
      fr: "Sentinelle HAT retirée. La valeur est nulle et n’est pas remplacée.",
    },
    unrecognized_units: {
      en: "HAT units are not recognized. No conversion is guessed.",
      fr: "Les unités de la HAT ne sont pas reconnues. Aucune conversion n’est devinée.",
    },
    unreadable_datums: {
      en: "The recorded datums document could not be read. HAT is absent.",
      fr: "Le document de références enregistré est illisible. La HAT est absente.",
    },
  };
  return (
    sentences[reason ?? ""] ?? {
      en: `HAT is absent (${reason ?? "unknown"}). No substitute datum is used.`,
      fr: `La HAT est absente (${reason ?? "inconnu"}). Aucune autre référence n’est substituée.`,
    }
  );
}

function usableVelocity(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value === -999) return null;
  return value;
}

function gapText(missingEn: string[], missingFr: string[]): { en: string; fr: string } {
  return {
    en: `Quay freeboard is not computed. Missing: ${missingEn.join(", ")}. No term is filled in. ${FREEBOARD_FORMULA}.`,
    fr: `Le franc-bord du quai n’est pas calculé. Manque : ${missingFr.join(", ")}. Aucun terme n’est comblé. ${FREEBOARD_FORMULA}.`,
  };
}

function serviceSource(kind: PlaceKind): M11Source {
  return kind === "marina" ? MARINA_SOURCE : PORT_SOURCE;
}

function servicesAbsentCopy(input: BuildM11Input): { en: string; fr: string } {
  if (input.collectionState === "not_applicable" || input.placeKind === "other") {
    return {
      en: "This place is not a port or marina. No berth, supply, tech, or shore list is shown.",
      fr: "Ce lieu n’est ni un port ni une marina. Aucune liste d’amarrage, d’avitaillement, de technique ou de bord n’est affichée.",
    };
  }
  if (input.collectionState === "unavailable") {
    return {
      en: "The published port or marina collection could not be read. No service list is invented.",
      fr: "La collection publiée des ports ou des marinas n’a pas pu être lue. Aucune liste de services n’est inventée.",
    };
  }
  if (!input.placeMatched) {
    return {
      en: "This id is not in the published collection. No service is copied from another place.",
      fr: "Cet identifiant n’est pas dans la collection publiée. Aucun service n’est copié depuis un autre lieu.",
    };
  }
  return {
    en: "The record lists no non-empty berth, supply, tech, or shore service.",
    fr: "La fiche ne liste aucun service d’amarrage, d’avitaillement, technique ou de bord non vide.",
  };
}

export function buildM11Facts(input: BuildM11Input): M11Fact[] {
  const facts: M11Fact[] = [];
  const quay = resolveQuayInput(input.zQuayRaw, input.datum, input.planes);
  const zNumber = numberCopy(quay.zQuayReason);
  const datumText = datumCopy(quay.datumReason);

  if (quay.accepted && quay.zQuayM != null) {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:z-quay",
        labelEn: "Quay elevation",
        labelFr: "Altitude du quai",
        value: quay.zQuayM,
        unit: "m",
        tag: "user_input",
        provenanceEn: `${zNumber.en} Datum ${quay.canonicalDatum}.`,
        provenanceFr: `${zNumber.fr} Référence ${quay.canonicalDatum}.`,
        uncertainty: null,
        source: QUAY_USER_SOURCE,
      }),
    );
  } else {
    const why =
      quay.zQuayReason != null && quay.datumReason !== "OK"
        ? `${zNumber.en} ${datumText.en}`
        : quay.zQuayReason != null
          ? zNumber.en
          : datumText.en;
    const whyFr =
      quay.zQuayReason != null && quay.datumReason !== "OK"
        ? `${zNumber.fr} ${datumText.fr}`
        : quay.zQuayReason != null
          ? zNumber.fr
          : datumText.fr;
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:z-quay",
        labelEn: "Quay elevation",
        labelFr: "Altitude du quai",
        value: null,
        unit: "m",
        tag: "absent",
        provenanceEn: why,
        provenanceFr: whyFr,
        uncertainty: null,
        source: QUAY_USER_SOURCE,
      }),
    );
  }

  if (quay.datumReason === "OK" && quay.canonicalDatum != null) {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:datum",
        labelEn: "Quay datum",
        labelFr: "Référence du quai",
        value: quay.canonicalDatum,
        unit: null,
        tag: "user_input",
        provenanceEn: `${datumText.en} Offset ${quay.datumOffsetM == null ? "absent" : show(quay.datumOffsetM)} m above STND.`,
        provenanceFr: `${datumText.fr} Décalage ${quay.datumOffsetM == null ? "absent" : show(quay.datumOffsetM)} m au-dessus de STND.`,
        uncertainty: null,
        source: QUAY_USER_SOURCE,
      }),
    );
  } else {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:datum",
        labelEn: "Quay datum",
        labelFr: "Référence du quai",
        value: null,
        unit: null,
        tag: "absent",
        provenanceEn: datumText.en,
        provenanceFr: datumText.fr,
        uncertainty: null,
        source: QUAY_USER_SOURCE,
      }),
    );
  }

  if (
    quay.zOnStationM != null &&
    quay.canonicalDatum != null &&
    quay.datumOffsetM != null &&
    quay.zQuayM != null
  ) {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:z-quay-station",
        labelEn: "Quay elevation on station datum",
        labelFr: "Altitude du quai sur le zéro de la station",
        value: quay.zOnStationM,
        unit: "m",
        tag: "derived",
        provenanceEn: `Z_STND = Z_quay + plane(${quay.canonicalDatum}). ${show(quay.zQuayM)} + ${show(quay.datumOffsetM)} m. One datum: STND.`,
        provenanceFr: `Z_STND = Z_quai + plan(${quay.canonicalDatum}). ${show(quay.zQuayM)} + ${show(quay.datumOffsetM)} m. Une seule référence : STND.`,
        uncertainty: null,
        source: COOPS_SOURCE,
      }),
    );
  } else {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:z-quay-station",
        labelEn: "Quay elevation on station datum",
        labelFr: "Altitude du quai sur le zéro de la station",
        value: null,
        unit: "m",
        tag: "absent",
        provenanceEn:
          "Station-datum quay elevation is absent until both a finite Z_quay and a published datum plane exist.",
        provenanceFr:
          "L’altitude du quai sur le zéro de station est absente tant qu’un Z_quai fini et un plan publié n’existent pas tous les deux.",
        uncertainty: null,
        source: COOPS_SOURCE,
      }),
    );
  }

  const hatText = hatCopy(input.hatAbsentReason, input.hatEpoch, input.hatDate, input.hatM);
  const hatM = usableVelocity(input.hatM);
  facts.push(
    makeFact({
      moduleId: M11_MODULE_ID,
      factId: "m11:hat",
      labelEn: "Highest astronomical tide",
      labelFr: "Plus haute mer astronomique",
      value: hatM,
      unit: "m",
      tag: hatM == null ? "absent" : "measured",
      provenanceEn: hatText.en,
      provenanceFr: hatText.fr,
      uncertainty: null,
      source: COOPS_SOURCE,
    }),
  );

  const etaM = usableVelocity(input.etaM);
  if (etaM != null && input.etaFactId) {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:eta-t",
        labelEn: "Water-level anomaly eta_T",
        labelFr: "Anomalie de niveau η_T",
        value: etaM,
        unit: "m",
        tag: "derived",
        provenanceEn: `eta_T is ledger fact ${input.etaFactId}. It is added to HAT and is not a tide-inclusive water level.`,
        provenanceFr: `η_T est le fait ${input.etaFactId} du registre. Il s’ajoute à la HAT et n’est pas un niveau d’eau qui contient déjà la marée.`,
        uncertainty: null,
        source: input.etaFactId.startsWith("m1:")
          ? { id: "m1", labelEn: "M1 compound flooding", labelFr: "Submersion composée M1" }
          : { id: "m2", labelEn: "M2 storm-surge screening", labelFr: "Criblage de surcote M2" },
      }),
    );
  } else {
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:eta-t",
        labelEn: "Water-level anomaly eta_T",
        labelFr: "Anomalie de niveau η_T",
        value: null,
        unit: "m",
        tag: "absent",
        provenanceEn:
          "eta_T is absent. M1 water level and GEV return levels include the tide and are not added to HAT. M2 supplies eta_T only as m2:eta-total-m.",
        provenanceFr:
          "η_T est absent. Le niveau d’eau M1 et les niveaux de retour GEV contiennent la marée et ne sont pas ajoutés à la HAT. M2 ne fournit η_T que via m2:eta-total-m.",
        uncertainty: null,
        source: {
          id: "m2",
          labelEn: "M2 storm-surge screening",
          labelFr: "Criblage de surcote M2",
        },
      }),
    );
  }

  const vUp = usableVelocity(input.vUpMmPerYr);
  const sigma = usableVelocity(input.vUpSigmaMmPerYr);
  facts.push(
    makeFact({
      moduleId: M11_MODULE_ID,
      factId: "m11:v-up",
      labelEn: "GNSS vertical land motion",
      labelFr: "Mouvement vertical GNSS",
      value: vUp,
      unit: "mm/yr",
      tag: vUp == null ? "absent" : "measured",
      provenanceEn:
        vUp == null
          ? "No GNSS vertical velocity is available. Zero is not assumed. Positive is upward."
          : "EarthScope GNSS Up component from the existing relay. Positive is upward. Formal sigma is white-noise only when present. Divided by 1000 when used in metres.",
      provenanceFr:
        vUp == null
          ? "Aucune vitesse verticale GNSS n’est disponible. Zéro n’est pas supposé. Positif vers le haut."
          : "Composante Up GNSS EarthScope du relais existant. Positif vers le haut. Le sigma formel est un bruit blanc seulement lorsqu’il est présent. Divisé par 1000 dans la formule en mètres.",
      uncertainty: vUp == null ? null : sigma,
      source: GNSS_SOURCE,
    }),
  );

  for (const scenario of M1_SCENARIOS) {
    for (const year of M11_YEARS) {
      const slice = input.stationId ? ar6Slice(input.stationId, scenario, year) : null;
      const dslrId = `m11:dslr:${scenario}:${year}`;
      const freeId = `m11:freeboard:${scenario}:${year}`;
      if (!slice) {
        const whyEn = input.stationId
          ? `The committed AR6 table has no ${year} projection for this station. The gap is not interpolated.`
          : "No CO-OPS station id, so no AR6 row is selected. No projection is interpolated.";
        const whyFr = input.stationId
          ? `La table AR6 embarquée n’a pas de projection ${year} pour cette station. Le trou n’est pas interpolé.`
          : "Pas d’identifiant de station CO-OPS, donc aucune ligne AR6. Aucune projection n’est interpolée.";
        facts.push(
          makeFact({
            moduleId: M11_MODULE_ID,
            factId: dslrId,
            labelEn: `AR6 ${scenario} ${year} median`,
            labelFr: `Médiane AR6 ${scenario} ${year}`,
            value: null,
            unit: "m",
            tag: "absent",
            provenanceEn: whyEn,
            provenanceFr: whyFr,
            uncertainty: null,
            source: AR6_SOURCE,
          }),
        );
        const missing = gapText(
          [
            ...(quay.zOnStationM == null ? ["Z_quay on STND"] : []),
            ...(hatM == null ? ["HAT"] : []),
            ...(etaM == null ? ["eta_T"] : []),
            ["dSLR"],
            ...(vUp == null ? ["v_up"] : []),
          ].flat(),
          [
            ...(quay.zOnStationM == null ? ["Z_quai sur STND"] : []),
            ...(hatM == null ? ["HAT"] : []),
            ...(etaM == null ? ["η_T"] : []),
            ["dSLR"],
            ...(vUp == null ? ["v_up"] : []),
          ].flat(),
        );
        facts.push(
          makeFact({
            moduleId: M11_MODULE_ID,
            factId: freeId,
            labelEn: `Quay freeboard ${scenario} ${year}`,
            labelFr: `Franc-bord du quai ${scenario} ${year}`,
            value: null,
            unit: "m",
            tag: "absent",
            provenanceEn: `${missing.en} ${whyEn}`,
            provenanceFr: `${missing.fr} ${whyFr}`,
            uncertainty: null,
            source: AR6_SOURCE,
          }),
        );
        continue;
      }
      const percentiles = [
        ["median", slice.medianM, "median", "médiane"],
        ["p17", slice.p17M, "17th percentile", "17e percentile"],
        ["p83", slice.p83M, "83rd percentile", "83e percentile"],
      ] as const;
      for (const [suffix, value, en, fr] of percentiles) {
        const id = suffix === "median" ? dslrId : `${dslrId}:${suffix}`;
        facts.push(
          makeFact({
            moduleId: M11_MODULE_ID,
            factId: id,
            labelEn: `AR6 ${scenario} ${year} ${en}`,
            labelFr: `AR6 ${scenario} ${year}, ${fr}`,
            value,
            unit: "m",
            tag: "derived",
            provenanceEn:
              "IPCC AR6 relative sea-level change versus 1995–2014, metres. Not interpolated from another year.",
            provenanceFr:
              "Variation relative du niveau de la mer GIEC AR6 par rapport à 1995–2014, en mètres. Pas une interpolation depuis une autre année.",
            uncertainty: null,
            source: AR6_SOURCE,
          }),
        );
      }
      const dt = year - AR6_BASELINE_CENTER_YEAR;
      const missingEn = [
        ...(quay.zOnStationM == null ? ["Z_quay on STND"] : []),
        ...(hatM == null ? ["HAT"] : []),
        ...(etaM == null ? ["eta_T"] : []),
        ...(vUp == null ? ["v_up"] : []),
      ];
      const missingFr = [
        ...(quay.zOnStationM == null ? ["Z_quai sur STND"] : []),
        ...(hatM == null ? ["HAT"] : []),
        ...(etaM == null ? ["η_T"] : []),
        ...(vUp == null ? ["v_up"] : []),
      ];
      if (
        missingEn.length > 0 ||
        quay.zOnStationM == null ||
        hatM == null ||
        etaM == null ||
        vUp == null
      ) {
        const missing = gapText(missingEn, missingFr);
        facts.push(
          makeFact({
            moduleId: M11_MODULE_ID,
            factId: freeId,
            labelEn: `Quay freeboard ${scenario} ${year}`,
            labelFr: `Franc-bord du quai ${scenario} ${year}`,
            value: null,
            unit: "m",
            tag: "absent",
            provenanceEn: missing.en,
            provenanceFr: missing.fr,
            uncertainty: null,
            source: AR6_SOURCE,
          }),
        );
        continue;
      }
      for (const [suffix, dslr, en, fr] of percentiles) {
        const freeboard = quayFreeboardM({
          zQuayOnStationM: quay.zOnStationM,
          hatM,
          etaTM: etaM,
          dslrM: dslr,
          vUpMmPerYr: vUp,
          year,
        });
        const id = suffix === "median" ? freeId : `${freeId}:${suffix}`;
        facts.push(
          makeFact({
            moduleId: M11_MODULE_ID,
            factId: id,
            labelEn: `Quay freeboard ${scenario} ${year} ${en}`,
            labelFr: `Franc-bord du quai ${scenario} ${year}, ${fr}`,
            value: freeboard,
            unit: "m",
            tag: freeboard == null ? "absent" : "derived",
            provenanceEn: `${FREEBOARD_FORMULA}. One datum: STND. Z_quay ${show(quay.zOnStationM)} m, HAT ${show(hatM)} m, eta_T ${show(etaM)} m, dSLR ${show(dslr)} m (${en}), v_up ${show(vUp)} mm/yr, dt ${dt} yr from ${AR6_BASELINE_CENTER_YEAR}. v_up is divided by 1000. GNSS sigma is not folded into this number.`,
            provenanceFr: `${FREEBOARD_FORMULA}. Une seule référence : STND. Z_quai ${show(quay.zOnStationM)} m, HAT ${show(hatM)} m, η_T ${show(etaM)} m, dSLR ${show(dslr)} m (${fr}), v_up ${show(vUp)} mm/an, dt ${dt} ans depuis ${AR6_BASELINE_CENTER_YEAR}. v_up est divisé par 1000. Le sigma GNSS n’est pas combiné à ce nombre.`,
            uncertainty: null,
            source: AR6_SOURCE,
          }),
        );
      }
    }
  }

  if (input.services.length > 0 && input.placeMatched && input.collectionState === "ok") {
    for (const service of input.services) {
      facts.push(
        makeFact({
          moduleId: M11_MODULE_ID,
          factId: `m11:service:${service.key}`,
          labelEn: `Listed service ${service.key}`,
          labelFr: `Service publié ${service.key}`,
          value: service.items.join("; "),
          unit: null,
          tag: "measured",
          provenanceEn:
            "Non-empty svc list on the published port or marina record. Items are shown verbatim.",
          provenanceFr:
            "Liste svc non vide sur la fiche publiée du port ou de la marina. Les éléments sont recopiés tels quels.",
          uncertainty: null,
          source: serviceSource(input.placeKind),
        }),
      );
    }
  } else {
    const why = servicesAbsentCopy(input);
    facts.push(
      makeFact({
        moduleId: M11_MODULE_ID,
        factId: "m11:services",
        labelEn: "Listed services",
        labelFr: "Services publiés",
        value: null,
        unit: null,
        tag: "absent",
        provenanceEn: why.en,
        provenanceFr: why.fr,
        uncertainty: null,
        source: serviceSource(input.placeKind),
      }),
    );
  }

  const channel = assessChannelDepth(input.channelProbe);
  facts.push(
    makeFact({
      moduleId: M11_MODULE_ID,
      factId: "m11:channel-depth",
      labelEn: "Channel depth",
      labelFr: "Profondeur de chenal",
      value: null,
      unit: "m",
      tag: "absent",
      provenanceEn: channel.reasonEn,
      provenanceFr: channel.reasonFr,
      uncertainty: null,
      source: POLICY_SOURCE,
    }),
  );

  const vesselNoteEn = `${M11_DEMO_LABEL.en} Not used for quay freeboard, channel depth, berth depth, or a safe pass.`;
  const vesselNoteFr = `${M11_DEMO_LABEL.fr} Non utilisé pour le franc-bord du quai, la profondeur de chenal, la profondeur de poste ou un passage sûr.`;
  if (input.vessel) {
    for (const [field, factId, labelEn, labelFr] of VESSEL_FIELDS) {
      const value = input.vessel[field];
      const ok = typeof value === "number" && Number.isFinite(value) && value !== -999;
      facts.push(
        makeFact({
          moduleId: M11_MODULE_ID,
          factId,
          labelEn,
          labelFr,
          value: ok ? value : null,
          unit: "m",
          tag: ok ? "user_input" : "absent",
          provenanceEn: ok ? vesselNoteEn : `${vesselNoteEn} The entered value is not finite.`,
          provenanceFr: ok ? vesselNoteFr : `${vesselNoteFr} La valeur saisie n’est pas finie.`,
          uncertainty: null,
          source: VESSEL_SOURCE,
        }),
      );
    }
  }

  return facts;
}

export function portAccessCard(
  facts: readonly M11Fact[],
  scenario: M1Scenario = M11_CARD_SCENARIO,
): PortAccessCard {
  const years: PortAccessYearCard[] = M11_YEARS.map((year) => {
    const fact = facts.find((entry) => entry.factId === `m11:freeboard:${scenario}:${year}`);
    const freeboardM = typeof fact?.value === "number" ? fact.value : null;
    return {
      year,
      scenario,
      freeboardM,
      tag: fact?.tag ?? "absent",
      reasonEn: fact && fact.tag === "absent" ? fact.provenanceEn : null,
      reasonFr: fact && fact.tag === "absent" ? fact.provenanceFr : null,
    };
  });
  const services = facts.flatMap((entry) => {
    if (
      !entry.factId.startsWith("m11:service:") ||
      entry.tag === "absent" ||
      typeof entry.value !== "string"
    )
      return [];
    return [{ key: entry.factId.slice("m11:service:".length), value: entry.value }];
  });
  const summary = facts.find((entry) => entry.factId === "m11:services");
  return {
    scenario,
    years,
    services,
    servicesNoteEn: summary && summary.tag === "absent" ? summary.provenanceEn : null,
    servicesNoteFr: summary && summary.tag === "absent" ? summary.provenanceFr : null,
  };
}

function matlabNumber(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "NaN";
  const text = Number(value.toPrecision(12)).toString();
  return text === "-0" ? "0" : text;
}

function matlabString(value: string): string {
  const clean = value
    .replace(/[^\p{L}\p{N} .,'’():/+_—-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return `'${clean.replace(/'/g, "''")}'`;
}

export interface PortAccessMatlabInput {
  placeName: string;
  generatedAt: string;
  zQuayRaw: unknown;
  datum: string | null;
  planes: readonly DatumPlane[];
  hatM: number | null;
  etaM: number | null;
  etaFactId: string | null;
  vUpMmPerYr: number | null;
  stationId: string | null;
  vessel: DemoVesselInput | null;
}

/** Standalone MATLAB script. No toolbox, no network, no ETOPO depth. */
export function buildPortAccessMatlab(input: PortAccessMatlabInput): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.generatedAt)) {
    throw new Error("Invalid generation date");
  }
  const quay = resolveQuayInput(input.zQuayRaw, input.datum, input.planes);
  const rows: string[] = [];
  for (const scenario of M1_SCENARIOS) {
    for (const year of M11_YEARS) {
      const slice = input.stationId ? ar6Slice(input.stationId, scenario, year) : null;
      rows.push(
        `    ${matlabString(scenario)}, ${String(year)}, ${matlabNumber(slice?.medianM ?? null)}, ${matlabNumber(slice?.p17M ?? null)}, ${matlabNumber(slice?.p83M ?? null)}`,
      );
    }
  }
  const vessel = input.vessel;
  const lines = [
    "function port_access()",
    "% Blue Intelligence — M11 quay freeboard",
    `% Generated: ${input.generatedAt}`,
    `% Place: ${matlabString(input.placeName)}`,
    "% Not for navigation.",
    "% Ne pas utiliser pour la navigation.",
    `% ${FREEBOARD_FORMULA}`,
    "% v_up is mm/yr and is divided by 1000. dt = year - 2005.",
    "% One datum: station datum STND. Z_quay is shifted by the published plane offset.",
    "% User inputs are tagged user_input. NaN means absent. Nothing is interpolated.",
    "% ETOPO is not used for channel depth, berth depth, or a safe pass.",
    "% Demo vessel fields, when present, are not used in F.",
    "",
    `zQuayM = ${matlabNumber(quay.zQuayM)};`,
    `zQuayDatum = ${matlabString(quay.canonicalDatum ?? input.datum ?? "")};`,
    "zQuayTag = 'user_input';",
    `datumAccepted = ${quay.accepted ? "true" : "false"};`,
    `datumOffsetM = ${matlabNumber(quay.datumOffsetM)};`,
    `hatM = ${matlabNumber(usableVelocity(input.hatM))};`,
    `etaM = ${matlabNumber(usableVelocity(input.etaM))};`,
    `etaFactId = ${matlabString(input.etaFactId ?? "")};`,
    `vUpMmPerYr = ${matlabNumber(usableVelocity(input.vUpMmPerYr))};`,
    `baselineYear = ${AR6_BASELINE_CENTER_YEAR};`,
    `vesselDraftM = ${matlabNumber(vessel && Number.isFinite(vessel.draftM) ? vessel.draftM : null)};`,
    `vesselSafetyMarginM = ${matlabNumber(vessel && Number.isFinite(vessel.safetyMarginM) ? vessel.safetyMarginM : null)};`,
    `vesselChartSoundingM = ${matlabNumber(vessel && Number.isFinite(vessel.chartSoundingM) ? vessel.chartSoundingM : null)};`,
    `vesselDockHeightM = ${matlabNumber(vessel && Number.isFinite(vessel.dockHeightAboveMllwM) ? vessel.dockHeightAboveMllwM : null)};`,
    "vesselTag = 'user_input';",
    `vesselLabel = ${matlabString(vessel ? M11_DEMO_LABEL.en : "")};`,
    `vesselLabelFr = ${matlabString(vessel ? M11_DEMO_LABEL.fr : "")};`,
    "if datumAccepted && isfinite(zQuayM) && isfinite(datumOffsetM)",
    "    zOnStationM = zQuayM + datumOffsetM;",
    "else",
    "    zOnStationM = NaN;",
    "end",
    "ar6 = {",
    rows.join(";\n"),
    "};",
    "for k = 1:size(ar6, 1)",
    "    scenario = ar6{k, 1};",
    "    year = ar6{k, 2};",
    "    dslr = ar6{k, 3};",
    "    if isfinite(zOnStationM) && isfinite(hatM) && isfinite(etaM) && isfinite(dslr) && isfinite(vUpMmPerYr)",
    "        dt = year - baselineYear;",
    "        freeboard = zOnStationM - (hatM + etaM + dslr - (vUpMmPerYr / 1000) * dt);",
    "        fprintf('freeboard %s %g (m): %g\\n', scenario, year, freeboard);",
    "    else",
    "        fprintf('freeboard %s %g absent\\n', scenario, year);",
    "    end",
    "end",
    "fprintf('Not for navigation.\\n');",
    "fprintf('Ne pas utiliser pour la navigation.\\n');",
    "end",
    "",
  ];
  return lines.join("\n");
}

export function buildPortAccessUserInputJson(input: {
  zQuayRaw: unknown;
  datum: string | null;
  planes: readonly DatumPlane[];
  vessel: DemoVesselInput | null;
}): string {
  const quay = resolveQuayInput(input.zQuayRaw, input.datum, input.planes);
  const vessel = input.vessel;
  const finiteOrNull = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value !== -999 ? value : null;
  const body = {
    schema: "blue-intelligence-m11-user-input-v1",
    tag: "user_input",
    zQuayM: quay.zQuayM,
    zQuayReason: quay.zQuayReason,
    datum: quay.canonicalDatum ?? (input.datum?.trim() ? input.datum.trim() : null),
    datumAccepted: quay.datumReason === "OK",
    datumReason: quay.datumReason,
    freeboardAccepted: quay.accepted,
    vessel: vessel
      ? {
          tag: "user_input" as const,
          presetId: DEMO_VESSEL_PRESET_ID,
          labelEn: M11_DEMO_LABEL.en,
          labelFr: M11_DEMO_LABEL.fr,
          draftM: finiteOrNull(vessel.draftM),
          safetyMarginM: finiteOrNull(vessel.safetyMarginM),
          chartSoundingM: finiteOrNull(vessel.chartSoundingM),
          dockHeightAboveMllwM: finiteOrNull(vessel.dockHeightAboveMllwM),
          usedForFreeboard: false,
          usedForChannelDepth: false,
          usedForSafePass: false,
        }
      : null,
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildPortAccessCsv(entries: readonly M11Fact[]): string {
  const header = [
    "fact_id",
    "tag",
    "value",
    "unit",
    "uncertainty",
    "provenance_en",
    "provenance_fr",
  ];
  const lines = [header.join(",")];
  for (const entry of entries) {
    lines.push(
      [
        entry.factId,
        entry.tag,
        entry.value == null ? "" : String(entry.value),
        entry.unit ?? "",
        entry.uncertainty == null ? "" : String(entry.uncertainty),
        entry.provenanceEn,
        entry.provenanceFr,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
