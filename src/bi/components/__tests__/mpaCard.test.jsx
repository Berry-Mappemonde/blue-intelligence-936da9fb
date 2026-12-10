import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import PlaceCard from "../PlaceShell";
import { makeT } from "../../i18n";
import { placeWithMpaCard, toBridgedPlace } from "@/lib/bi-bridges";
import { LFP_COLORS } from "../map/constants";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const nelsonPlace = {
  id: "AIAG11",
  type: "mpa",
  name: "Nelson's Dockyard National Park",
  lat: 17.012219812767434,
  lon: -61.777695570982985,
  bbox: [-61.833, 16.995, -61.726, 17.035],
  selectionSource: "list",
};

const nelsonProps = {
  id: "AIAG11",
  site_id: "AIAG11",
  name: "Nelson's Dockyard National Park",
  lfp: 1,
  designation: "National Park",
  country: "Antigua and Barbuda",
  managing_authority: "National Parks Authority",
  manager_url: "https://nationalparksantigua.com",
};

const barePlace = {
  id: "bare",
  type: "mpa",
  name: "Bare area",
  lat: 17.01,
  lon: -61.77,
  bbox: [-61.77, 17.01, -61.77, 17.01],
  selectionSource: "list",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiGet.mockReset();
  localStorage.clear();
});

function renderCard({ place, placeProps = null, lang = "en" }) {
  apiGet.mockImplementation(async () => {
    throw new Error("offline");
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 502 })),
  );
  return render(
    <PlaceCard
      place={place}
      placeProps={placeProps}
      preset="world"
      lang={lang}
      t={makeT(lang)}
      onClose={() => undefined}
      month={1}
      onMonth={() => undefined}
    />,
  );
}

function headerOf(view) {
  return view.getByTestId("place-card").querySelector("header");
}

describe("Protected-area place card", () => {
  it("shows Nelson’s Dockyard level, designation, authority and ProtectedSeas link in English", () => {
    const view = renderCard({ place: placeWithMpaCard(nelsonPlace, nelsonProps), lang: "en" });
    const header = headerOf(view);
    expect(header.querySelector("h2").textContent).toBe("Nelson's Dockyard National Park");
    expect(header.textContent).toContain("Marine protected area");
    const level = view.getByTestId("mpa-card-level");
    expect(level.textContent).toBe("Fishing restriction 1/5 · Least restrictive");
    expect(level).toHaveStyle({ color: LFP_COLORS[1] });
    expect(view.getByTestId("mpa-card-level-swatch")).toHaveStyle({
      backgroundColor: LFP_COLORS[1],
    });
    expect(view.getByTestId("mpa-card-designation").textContent).toBe(
      "Designation · National Park",
    );
    expect(view.getByTestId("mpa-card-authority").textContent).toBe(
      "Managing authority · National Parks Authority",
    );
    const link = view.getByTestId("mpa-source-link");
    expect(link.textContent).toBe("ProtectedSeas Navigator");
    expect(link.getAttribute("href")).toBe("https://navigatormap.org");
    expect(link.getAttribute("href")).not.toBe(nelsonProps.manager_url);
    expect(header.textContent).not.toContain("nationalparksantigua.com");
    expect(view.getByTestId("mpa-card-disclaimer").textContent).toBe(
      "Approximate boundaries — not for navigation or enforcement.",
    );
    expect(view.getByTestId("place-card").querySelector("footer").textContent).toContain(
      "This map is not for navigating",
    );
  });

  it("shows the same Nelson card in French", () => {
    const view = renderCard({ place: placeWithMpaCard(nelsonPlace, nelsonProps), lang: "fr" });
    const header = headerOf(view);
    expect(header.textContent).toContain("Aire marine protégée");
    expect(view.getByTestId("mpa-card-level").textContent).toBe(
      "Restriction de pêche 1/5 · Peu restrictif",
    );
    expect(view.getByTestId("mpa-card-level")).toHaveStyle({ color: LFP_COLORS[1] });
    expect(view.getByTestId("mpa-card-designation").textContent).toBe(
      "Désignation · National Park",
    );
    expect(view.getByTestId("mpa-card-authority").textContent).toBe(
      "Autorité de gestion · National Parks Authority",
    );
    expect(view.getByTestId("mpa-source-link").textContent).toBe("ProtectedSeas Navigator");
    expect(view.getByTestId("mpa-source-link").getAttribute("href")).toBe(
      "https://navigatormap.org",
    );
    expect(view.getByTestId("mpa-card-disclaimer").textContent).toBe(
      "Limites approximatives — ni navigation officielle, ni contrôle légal.",
    );
    expect(view.getByTestId("place-card").querySelector("footer").textContent).toContain(
      "Cette carte n’est pas faite pour naviguer",
    );
  });

  it("says in English when the level, designation and authority are missing", () => {
    const view = renderCard({ place: placeWithMpaCard(barePlace, { lfp: 0 }), lang: "en" });
    expect(view.getByTestId("mpa-card-level").textContent).toBe(
      "The source does not give a fishing-restriction level.",
    );
    expect(view.getByTestId("mpa-card-level").textContent).not.toContain("0/5");
    expect(view.queryByTestId("mpa-card-level-swatch")).toBeNull();
    expect(view.getByTestId("mpa-card-designation").textContent).toBe(
      "The source does not give a designation.",
    );
    expect(view.getByTestId("mpa-card-authority").textContent).toBe(
      "The source does not give a managing authority.",
    );
    expect(view.getByTestId("mpa-source-link").getAttribute("href")).toBe(
      "https://navigatormap.org",
    );
  });

  it("says in French when the level, designation and authority are missing", () => {
    const view = renderCard({ place: placeWithMpaCard(barePlace, null), lang: "fr" });
    expect(view.getByTestId("mpa-card-level").textContent).toBe(
      "La source ne donne pas le niveau de restriction de pêche.",
    );
    expect(view.getByTestId("mpa-card-designation").textContent).toBe(
      "La source ne donne pas la désignation.",
    );
    expect(view.getByTestId("mpa-card-authority").textContent).toBe(
      "La source ne donne pas l’autorité de gestion.",
    );
    expect(view.queryByTestId("mpa-card-level-swatch")).toBeNull();
  });

  it("says when the ProtectedSeas link itself is missing", () => {
    const place = toBridgedPlace({
      kind: "mpa",
      id: "bare",
      name: "Bare area",
      lat: 17.01,
      lon: -61.77,
      sourceUrl: null,
    });
    const view = renderCard({ place, lang: "en" });
    expect(view.getByTestId("mpa-card-source").textContent).toBe(
      "The source does not give a ProtectedSeas link.",
    );
    expect(view.queryByTestId("mpa-source-link")).toBeNull();
    cleanup();
    const french = toBridgedPlace({
      kind: "mpa",
      id: "bare-fr",
      name: "Zone nue",
      lat: 17.01,
      lon: -61.77,
      sourceUrl: "https://nationalparksantigua.com",
    });
    const fr = renderCard({ place: french, lang: "fr" });
    expect(fr.getByTestId("mpa-card-source").textContent).toBe(
      "La source ne donne pas de lien ProtectedSeas.",
    );
    expect(fr.queryByTestId("mpa-source-link")).toBeNull();
  });

  it("reads the bridged place when the card has no separate properties", () => {
    const place = toBridgedPlace({
      kind: "mpa",
      id: "AIAG11",
      name: "Nelson's Dockyard National Park",
      lat: 17.012219812767434,
      lon: -61.777695570982985,
      lfp: 1,
      designation: "National Park",
      managing_authority: "National Parks Authority",
    });
    const view = renderCard({ place, lang: "en" });
    expect(view.getByTestId("mpa-card-level").textContent).toBe(
      "Fishing restriction 1/5 · Least restrictive",
    );
    expect(view.getByTestId("mpa-card-designation").textContent).toBe(
      "Designation · National Park",
    );
    expect(view.getByTestId("mpa-source-link").textContent).toBe("ProtectedSeas Navigator");
  });

  it("leaves port and marina cards unchanged", () => {
    for (const type of ["port", "marina"]) {
      const view = renderCard({
        place: {
          ...nelsonPlace,
          type,
          name: type === "port" ? "English Harbour" : "English Harbour Marina",
        },
        placeProps: nelsonProps,
        lang: "en",
      });
      const header = headerOf(view);
      expect(header.querySelector("[data-testid='mpa-card-facts']")).toBeNull();
      expect(header.textContent).not.toContain("Fishing restriction");
      expect(header.textContent).not.toContain("ProtectedSeas");
      expect(header.textContent).not.toContain("Approximate boundaries");
      expect(header.textContent).not.toContain("National Parks Authority");
      expect(view.getByTestId("place-card").querySelector("footer").textContent).toContain(
        "This map is not for navigating",
      );
      cleanup();
    }
  });
});
