import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import PlaceCard, { OpsViewShell } from "../PlaceShell";
import CaptainView from "../ops/CaptainView";
import ExpeditionLeadView from "../ops/ExpeditionLeadView";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { NAV_BANNER_TEST_ID, RETIRED_NAV_BANNER_TEST_IDS } from "../navBannerShared";
import { navigationText } from "../../i18n/landfall/navigation";
import { makeT } from "../../i18n";

/**
 * View-level test ids retired by LL-F5. The single element uses ops-not-for-navigation.
 * Panel ids (plume-not-for-navigation, sal-not-for-navigation, sargassum-nav-banner,
 * m1-not-for-nav, not-for-navigation) stay on that same component via the testId prop.
 */
const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const place = {
  id: "sju",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};

const PHRASE = {
  en: "Not for navigation",
  fr: "Ne pas utiliser pour la navigation",
};

function phraseCount(text, phrase) {
  let count = 0;
  let index = 0;
  while (index <= text.length) {
    const found = text.indexOf(phrase, index);
    if (found < 0) return count;
    count += 1;
    index = found + phrase.length;
  }
  return count;
}

function expectOneBanner(root, phrase) {
  const notes = [...root.querySelectorAll('[role="note"]')].filter((node) =>
    (node.textContent || "").includes(phrase),
  );
  expect(notes).toHaveLength(1);
  expect(root.querySelectorAll(`[data-testid="${NAV_BANNER_TEST_ID}"]`)).toHaveLength(1);
  expect(phraseCount(root.textContent || "", phrase)).toBe(1);
  for (const id of RETIRED_NAV_BANNER_TEST_IDS) {
    expect(root.querySelector(`[data-testid="${id}"]`)).toBeNull();
  }
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(jsx|js|tsx|ts)$/.test(name)) acc.push(path);
  }
  return acc;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiGet.mockReset();
  localStorage.clear();
});

describe("single not-for-navigation banner", () => {
  it("uses one EN/FR sentence", () => {
    expect(navigationText("en").notForNavigation).toBe(PHRASE.en);
    expect(navigationText("fr").notForNavigation).toBe(PHRASE.fr);
    expect(Object.keys(navigationText("en"))).toEqual(Object.keys(navigationText("fr")));
    const english = render(<NotForNavigationBanner lang="en" />);
    expect(english.getByTestId(NAV_BANNER_TEST_ID).textContent).toBe(PHRASE.en);
    cleanup();
    const french = render(<NotForNavigationBanner lang="fr" emphasis />);
    expect(french.getByTestId(NAV_BANNER_TEST_ID).textContent).toBe(PHRASE.fr);
  });

  it("keeps retired view test ids out of component markup", () => {
    const banner = readFileSync("src/bi/components/navBannerShared.js", "utf8");
    for (const id of RETIRED_NAV_BANNER_TEST_IDS) expect(banner).toContain(`"${id}"`);
    for (const file of walk("src")) {
      if (file.endsWith("NotForNavigationBanner.jsx") || file.endsWith("singleNavBanner.test.jsx"))
        continue;
      const source = readFileSync(file, "utf8");
      for (const id of RETIRED_NAV_BANNER_TEST_IDS) {
        expect(source, `${file} ${id}`).not.toContain(`data-testid="${id}"`);
        expect(source, `${file} ${id}`).not.toContain(`data-testid={\`${id}\``);
      }
      expect(source, file).not.toContain("not-for-navigation-${");
      expect(source, file).not.toContain("ops-nav-banner-${");
    }
    expect(readFileSync("src/bi/components/PlaceShell.jsx", "utf8")).toContain(
      'viewId === "captain" || viewId === "expedition"',
    );
  });

  it("shows exactly one banner on the captain and expedition shells", () => {
    const captain = render(<OpsViewShell viewId="captain" lang="en" />);
    expectOneBanner(captain.getByTestId("ops-view-captain"), PHRASE.en);
    cleanup();
    const expedition = render(<OpsViewShell viewId="expedition" lang="fr" />);
    expectOneBanner(expedition.getByTestId("ops-view-expedition"), PHRASE.fr);
    cleanup();
    for (const viewId of ["shore", "story", "science"]) {
      const view = render(<OpsViewShell viewId={viewId} lang="en" />);
      expect(view.queryByTestId(NAV_BANNER_TEST_ID)).toBeNull();
      expect(phraseCount(view.container.textContent || "", PHRASE.en)).toBe(0);
      cleanup();
    }
  });

  it("shows exactly one banner in Captain view and Expedition view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
            status: 502,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const captain = render(<CaptainView place={place} lang="en" />);
    expectOneBanner(await captain.findByTestId("captain-view"), PHRASE.en);
    cleanup();
    const frenchCaptain = render(<CaptainView place={place} lang="fr" />);
    expectOneBanner(await frenchCaptain.findByTestId("captain-view"), PHRASE.fr);
    cleanup();
    const sources = {
      ports: [],
      marinas: [],
      truncated: false,
      salt: null,
      fieldkit: null,
      fieldkitCovered: false,
      harbourError: false,
      saltError: false,
    };
    const expedition = render(
      <ExpeditionLeadView lang="en" place={place} preset="pr-usvi" sources={sources} />,
    );
    expectOneBanner(expedition.getByTestId("expedition-lead"), PHRASE.en);
    cleanup();
    const frenchExpedition = render(
      <ExpeditionLeadView lang="fr" place={place} preset="pr-usvi" sources={sources} />,
    );
    expectOneBanner(frenchExpedition.getByTestId("expedition-lead"), PHRASE.fr);
  });

  it("shows the disclaimer once per place-card captain and expedition view", async () => {
    apiGet.mockImplementation(async (path) => {
      if (String(path).includes("depth")) return { data: { depth_m: 18.2, on_land: false } };
      if (String(path).includes("climatology"))
        return { data: { relay: { sampled: { lat: 18.5, lon: -66 } } } };
      throw new Error(String(path));
    });
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
            status: 502,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    fireEvent.click(view.getByTestId("place-view-captain"));
    const captain = await view.findByTestId("captain-view");
    expectOneBanner(captain, PHRASE.en);
    expect(view.getAllByTestId(NAV_BANNER_TEST_ID)).toHaveLength(1);
    expect(phraseCount(view.container.textContent || "", PHRASE.en)).toBe(1);

    fireEvent.click(view.getByTestId("place-view-expedition"));
    const expedition = await view.findByTestId("expedition-lead");
    expectOneBanner(expedition, PHRASE.en);
    expect(view.getAllByTestId(NAV_BANNER_TEST_ID)).toHaveLength(1);
    expect(phraseCount(view.container.textContent || "", PHRASE.en)).toBe(1);

    fireEvent.click(view.getByTestId("place-view-shore"));
    const shore = view.getByTestId("ops-view-shore");
    expect(shore.querySelector(`[data-testid="${NAV_BANNER_TEST_ID}"]`)).toBeNull();
    expect(phraseCount(shore.textContent || "", PHRASE.en)).toBe(0);
    expect(view.queryByTestId("place-view-land-watch")).toBeNull();

    cleanup();
    const french = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="fr"
        t={makeT("fr")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    fireEvent.click(french.getByTestId("place-view-captain"));
    expectOneBanner(await french.findByTestId("captain-view"), PHRASE.fr);
    expect(phraseCount(french.container.textContent || "", PHRASE.fr)).toBe(1);
    fireEvent.click(french.getByTestId("place-view-expedition"));
    expectOneBanner(await french.findByTestId("expedition-lead"), PHRASE.fr);
    expect(phraseCount(french.container.textContent || "", PHRASE.fr)).toBe(1);
  });
});
