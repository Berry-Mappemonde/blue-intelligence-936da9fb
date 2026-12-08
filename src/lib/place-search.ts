import { z } from "zod";
import { fallback } from "@tanstack/zod-adapter";
export const placeSearchSchema = z
  .object({
    preset: fallback(z.string(), "world").default("world"),
    place: fallback(z.string(), "").default(""),
  })
  .passthrough();
