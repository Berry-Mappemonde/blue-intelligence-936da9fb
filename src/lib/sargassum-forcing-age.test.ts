import { expect, it } from "vitest";
import { formatForcingAge } from "@/bi/i18n/landfall/sargassum";

it("states a forcing field's age in minutes, hours, then days", () => {
  const at = Date.parse("2026-12-10T12:00:00.000Z");
  expect(formatForcingAge("2026-12-10T11:20:00.000Z", at, "en")).toBe("40 min ago");
  expect(formatForcingAge("2026-12-10T11:20:00.000Z", at, "fr")).toBe("il y a 40 min");
  expect(formatForcingAge("2026-12-10T09:00:00.000Z", at, "en")).toBe("3 h ago");
  expect(formatForcingAge("2026-12-10T09:00:00.000Z", at, "fr")).toBe("il y a 3 h");
  expect(formatForcingAge("2026-12-07T12:00:00.000Z", at, "en")).toBe("3 d ago");
  expect(formatForcingAge("2026-12-07T12:00:00.000Z", at, "fr")).toBe("il y a 3 j");
});
