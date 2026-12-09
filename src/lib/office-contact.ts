import { publishedField } from "./bi-certified";

/**
 * Harbour-office (capitainerie) contact fields as V3 publishes them:
 * `telephone` (or `telephone_capitainerie`, V3 #118) and `canal_vhf`.
 * A value whose provenance is "unavailable" is treated as absent.
 */
type OfficeProps = Record<string, unknown> | null | undefined;

function text(properties: OfficeProps, key: string): string | null {
  const value = publishedField(properties, key);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function officeName(properties: OfficeProps): string | null {
  const value = properties?.["name"];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function officePhone(properties: OfficeProps): string | null {
  return text(properties, "telephone") ?? text(properties, "telephone_capitainerie");
}

export function officeVhf(properties: OfficeProps): string | null {
  return text(properties, "canal_vhf");
}

/** Phone or VHF: what the map draws as a "with contact" dot. */
export function officeHasPhoneOrVhf(properties: OfficeProps): boolean {
  return officePhone(properties) !== null || officeVhf(properties) !== null;
}

/** Any way to reach the office: phone, VHF, email or website. */
export function officeHasContact(properties: OfficeProps): boolean {
  return (
    officeHasPhoneOrVhf(properties) ||
    text(properties, "email") !== null ||
    text(properties, "website") !== null
  );
}

type OfficeFeature = { properties?: OfficeProps } | null | undefined;

const rank = (properties: OfficeProps) =>
  officeName(properties) ? 0 : officeHasContact(properties) ? 1 : 2;

/**
 * Named offices first (A–Z in the visitor's language), then unnamed offices
 * with any contact, then the rest. Ties keep their original order.
 */
export function sortOffices<T extends OfficeFeature>(features: readonly T[], lang = "en"): T[] {
  const collator = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
  return features
    .map((feature, index) => ({ feature, index, props: feature?.properties }))
    .sort((a, b) => {
      const byRank = rank(a.props) - rank(b.props);
      if (byRank) return byRank;
      const byName = collator.compare(officeName(a.props) ?? "", officeName(b.props) ?? "");
      return byName || a.index - b.index;
    })
    .map(({ feature }) => feature);
}
