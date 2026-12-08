import { z } from "zod";

const finite = z.number().finite();
const httpsUrl = z.string().refine((value) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}, "https URL");
const isoTime = z.string().refine((value) => Number.isFinite(Date.parse(value)), "retrieval date");

const point = {
  type: z.literal("Feature"),
  geometry: z
    .object({
      type: z.literal("Point"),
      coordinates: z.tuple([finite, finite]),
    })
    .strict(),
};

const shared = {
  id: z.string().min(1),
  lat: finite,
  lon: finite,
  name: z.string().min(1),
  zone_name: z.string().min(1),
  city: z.string().min(1),
  validated: z.literal(true),
  source_urls: z.array(httpsUrl).min(1),
  extracted_at: isoTime,
  source_bbox: z.tuple([finite, finite, finite, finite]),
};

/** Published Blue Intelligence port: Marine Regions id and no per-port licence field. */
const publishedPort = z
  .object({
    ...point,
    properties: z
      .object({
        ...shared,
        mrgid: z.number().int().positive(),
      })
      .strict(),
  })
  .strict();

/**
 * US CBP port plotted by the coordinate generator.
 * mrgid and licence stay "unavailable" because 19 CFR 101.3, NOAA CO-OPS and USGS GNIS do not publish them.
 */
const cbpPort = z
  .object({
    ...point,
    properties: z
      .object({
        ...shared,
        mrgid: z.literal("unavailable"),
        licence: z.literal("unavailable"),
        geocode_source: z.string().min(1),
        geocode_note: z.string().min(1),
        cbp_list: z.enum(["ports-of-entry", "service-ports"]),
        limits: z.string().min(1).optional(),
        drawback_office: z.literal(true).optional(),
      })
      .strict(),
  })
  .strict();

export const placeSnapshotPortFeatureSchema = z.union([publishedPort, cbpPort]);

export type PlaceSnapshotPortFeature = z.infer<typeof placeSnapshotPortFeatureSchema>;
