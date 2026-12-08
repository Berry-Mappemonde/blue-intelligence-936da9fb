import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { OpenMeteoAttribution } from "../OpenMeteoAttribution";
import {
  OPEN_METEO_URL,
  openMeteoAttributionCopy,
  openMeteoAttributionStrings,
} from "../../i18n/landfall/open-meteo";

afterEach(cleanup);

describe("Open-Meteo attribution", () => {
  it("uses the same non-empty keys in English and French", () => {
    const english = Object.keys(openMeteoAttributionStrings.en).sort();
    const french = Object.keys(openMeteoAttributionStrings.fr).sort();
    expect(french).toEqual(english);
    for (const key of english) {
      expect(openMeteoAttributionStrings.en[key].length).toBeGreaterThan(0);
      expect(openMeteoAttributionStrings.fr[key].length).toBeGreaterThan(0);
    }
    expect(openMeteoAttributionCopy("en").attribution).toBe("Weather data by Open-Meteo.com");
    expect(openMeteoAttributionCopy("fr").attribution).toBe("Données météo par Open-Meteo.com");
    expect(openMeteoAttributionCopy("en").licence).toBe("CC BY 4.0");
    expect(openMeteoAttributionCopy("fr").licence).toBe("CC BY 4.0");
    expect(OPEN_METEO_URL).toBe("https://open-meteo.com/");
  });

  it("links the required phrase to open-meteo.com in both languages", () => {
    const english = render(<OpenMeteoAttribution lang="en" />);
    const englishLink = english.getByRole("link", { name: "Weather data by Open-Meteo.com" });
    expect(englishLink.getAttribute("href")).toBe("https://open-meteo.com/");
    expect(english.getByTestId("open-meteo-attribution").textContent).toContain("CC BY 4.0");
    english.unmount();

    const french = render(<OpenMeteoAttribution lang="fr" />);
    const frenchLink = french.getByRole("link", { name: "Données météo par Open-Meteo.com" });
    expect(frenchLink.getAttribute("href")).toBe("https://open-meteo.com/");
    expect(french.getByTestId("open-meteo-attribution").textContent).toContain("CC BY 4.0");
  });
});
