import { expect, it } from "vitest";
import { formatDepthValue } from "../depthRow";
import { makeT } from "../../../i18n";

const outside = { available: false, reason: "outside_europe_coverage", depth_m: null };

it("labels EMODnet coverage and still shows a European sea depth", () => {
  expect(formatDepthValue(outside, makeT("en"))).toBe("Not available here: EMODnet covers European waters only");
  expect(formatDepthValue(outside, makeT("fr"))).toBe("Non disponible ici : EMODnet couvre uniquement les eaux européennes");
  expect(formatDepthValue({ depth_m: 12.4, on_land: false }, makeT("en"))).toBe("≈ 12.4 m · EMODnet");
  expect(formatDepthValue({ depth_m: 4, on_land: true }, makeT("en"))).toBe("—");
  expect(formatDepthValue(null, makeT("en"))).toBe("—");
});
