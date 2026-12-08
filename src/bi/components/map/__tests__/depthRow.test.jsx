import { expect, it } from "vitest";
import { formatDepthValue } from "../depthRow";
import { makeT } from "../../../i18n";

const outside = { available: false, reason: "outside_europe_coverage", depth_m: null };

it("labels EMODnet coverage and still shows a European sea depth", () => {
  expect(formatDepthValue(outside, makeT("en"))).toBe(
    "Not available here: EMODnet covers European waters only",
  );
  expect(formatDepthValue(outside, makeT("fr"))).toBe(
    "Non disponible ici : EMODnet couvre uniquement les eaux européennes",
  );
  expect(formatDepthValue({ depth_m: 12.4, on_land: false }, makeT("en"))).toBe(
    "≈ 12.4 m · EMODnet",
  );
  expect(formatDepthValue({ depth_m: 4, on_land: true }, makeT("en"))).toBe(
    "Not available here: this point is on land, so there is no water depth",
  );
  expect(formatDepthValue({ depth_m: null, on_land: true }, makeT("fr"))).toBe(
    "Non disponible ici : ce point est à terre, il n’y a donc pas de profondeur d’eau",
  );
  expect(formatDepthValue({ depth_m: 4 }, makeT("en"))).toBe("—");
  expect(formatDepthValue(null, makeT("en"))).toBe("—");
});

it("says EMODnet has no depth for a covered-area point without a cell", () => {
  const noData = { available: false, reason: "no_emodnet_data", depth_m: null };
  expect(formatDepthValue(noData, makeT("en"))).toBe(
    "Not available here: EMODnet has no depth for this point",
  );
  expect(formatDepthValue(noData, makeT("fr"))).toBe(
    "Non disponible ici : EMODnet n’a pas de profondeur pour ce point",
  );
});
