import type { LandfallFactKind } from "./landfall-ledger";

type PublishedScalar = string | number | boolean;
export type PublishedValue =
  PublishedScalar | null | PublishedValue[] | { [key: string]: PublishedValue };
type ValueProvenance = LandfallFactKind | { [key: string]: PublishedValue };
type V3Fields<Level extends string> = {
  confidence_level?: Level | null;
  value_provenance?: ValueProvenance | null;
};

export type PoeV3Fields = V3Fields<"C0" | "C1" | "C2" | "C3" | "C4"> & {
  official_evidence?: {
    quote?: string | null;
    url?: string | null;
    act_title?: string | null;
    verified_at?: string | null;
  } | null;
  clearance_points?:
    | {
        lat?: number | null;
        lon?: number | null;
        coord_source?: PublishedValue;
        opening_hours?: PublishedValue;
        quote?: string | null;
        source?: PublishedValue;
      }[]
    | null;
  formalities_details?: {
    documents?: PublishedValue;
    fees?: PublishedValue;
    opening_hours?: PublishedValue;
    last_checked?: string | null;
  } | null;
  ai_disclosure?: PublishedValue;
};

export type OfficeV3Fields = V3Fields<"O0" | "O1" | "O2"> & {
  telephone?: string | null;
  canal_vhf?: string | number | null;
  email?: string | null;
  opening_hours?: PublishedValue;
  has_clearance_desk?: boolean | null;
  official_site?: string | null;
  official_evidence?: {
    quote?: string | null;
    url?: string | null;
    act_title?: string | null;
    verified_at?: string | null;
  } | null;
};

export type MarinaV3Fields = V3Fields<"M0" | "M1" | "M2"> & {
  canal_vhf?: string | number | null;
  tirant_eau_max_metres?: string | number | null;
  not_hydrographic_chart?: boolean | string | null;
  places_visiteurs?: PublishedValue;
  services_disponibles?: PublishedValue;
};

export type ProjectV3Fields = V3Fields<"P0" | "P1" | "P2"> & {
  sites?: PublishedValue[] | null;
  funder?: string | null;
  period?: PublishedValue;
};

export const POE_V3_KEYS = [
  "confidence_level",
  "official_evidence",
  "clearance_points",
  "formalities_details",
  "value_provenance",
  "ai_disclosure",
] as const satisfies readonly (keyof PoeV3Fields)[];

export const MARINA_V3_KEYS = [
  "confidence_level",
  "canal_vhf",
  "tirant_eau_max_metres",
  "not_hydrographic_chart",
  "places_visiteurs",
  "services_disponibles",
  "value_provenance",
] as const satisfies readonly (keyof MarinaV3Fields)[];

export const OFFICE_V3_KEYS = [
  "confidence_level",
  "telephone",
  "canal_vhf",
  "email",
  "opening_hours",
  "has_clearance_desk",
  "official_evidence",
  "value_provenance",
] as const satisfies readonly (keyof OfficeV3Fields)[];

export function publishedHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function at(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

export function provenanceKind(value: unknown): LandfallFactKind | undefined {
  const kind = typeof value === "string" ? value : at(value, "kind");
  if (kind === "measured" || kind === "computed" || kind === "user_input" || kind === "unavailable")
    return kind;
  return undefined;
}

export function publishedField(properties: unknown, path: string): unknown {
  let value = properties;
  let provenance = at(properties, "value_provenance");
  if (
    provenanceKind(provenance) === "unavailable" ||
    provenanceKind(at(provenance, path)) === "unavailable"
  )
    return;
  for (const key of path.split(".")) {
    value = at(value, key);
    provenance = at(provenance, key);
    if (provenanceKind(provenance) === "unavailable") return;
  }
  return value;
}
