import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../api", () => ({
  default: { get: vi.fn(() => Promise.reject(new Error("offline"))) },
}));
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import SargassumDrift from "../SargassumDrift";
import PlaceCard from "../PlaceShell";
import { parseAfaiGrid, summarizeAfai } from "@/lib/sargassum-afai";
import { formatForcingWhen, sargassumCopy } from "../../i18n/landfall/sargassum";

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const place = {
  id: "sju",
  type: "port",
  name: "San Juan",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.2, 18.4, -66, 18.5],
  selectionSource: "map",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows the navigation banner in English and French and does not fetch outside coverage", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const english = render(<SargassumDrift place={{ ...place, lat: 40.7, lon: -74 }} lang="en" />);
  expect(english.getByTestId("sargassum-nav-banner").textContent).toBe("Not for navigation");
  expect(
    english.getByRole("link", { name: "Weather data by Open-Meteo.com" }).getAttribute("href"),
  ).toBe("https://open-meteo.com/");
  expect(english.getByTestId("open-meteo-attribution-sargassum").textContent).toContain(
    "CC BY 4.0",
  );
  expect(english.getByTestId("sargassum-outside").textContent).toMatch(
    /Outside the AOML AFAI domain/,
  );
  expect(english.queryByTestId("sargassum-risk-3")).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  cleanup();
  const french = render(<SargassumDrift place={{ ...place, lat: 40.7, lon: -74 }} lang="fr" />);
  expect(french.getByTestId("sargassum-nav-banner").textContent).toBe(
    "Ne pas utiliser pour la navigation",
  );
  expect(
    french.getByRole("link", { name: "Données météo par Open-Meteo.com" }).getAttribute("href"),
  ).toBe("https://open-meteo.com/");
  expect(french.getByTestId("open-meteo-attribution-sargassum").textContent).toContain("CC BY 4.0");
  expect(french.getByTestId("sargassum-outside").textContent).toMatch(/Hors du domaine AFAI/);
  expect(french.queryByTestId("sargassum-risk-7")).toBeNull();
});

it("keeps the recorded missing AFAI pixel empty and does not show a zero risk", async () => {
  const grid = parseAfaiGrid(read("sargassum-afai-7d-mixed.json"));
  const afai = {
    coverage: true,
    datasetId: "noaa_aoml_atlantic_oceanwatch_AFAI_7D",
    productDays: 7,
    afaiTime: grid.time,
    pixels: grid.pixels,
    counts: summarizeAfai(grid.pixels),
    window: { south: 14, north: 15, west: -52, east: -51, clipped: false },
    reference: "doi:10.1016/j.rse.2016.04.019",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/sargassum-afai")) return Response.json(afai);
      if (target.includes("/api/sargassum-forcing"))
        return Response.json({
          coverage: true,
          currents: {
            times: ["2026-12-04T00:00:00.000Z"],
            nodes: [],
            speedUnit: "m/s",
            directionSense: "to",
            missingSamples: 0,
          },
          wind: {
            times: ["2026-12-04T00:00:00.000Z"],
            nodes: [],
            speedUnit: "m/s",
            directionSense: "from",
            missingSamples: 0,
          },
        });
      return Response.json({ type: "FeatureCollection", features: [] });
    }),
  );
  const view = render(<SargassumDrift place={{ ...place, lat: 14.94, lon: -51.53 }} lang="en" />);
  await waitFor(() => expect(view.getByTestId("sargassum-missing").textContent).toContain("1"));
  expect(view.getByTestId("sargassum-no-particles").textContent).toMatch(/not reported as zero/);
  expect(view.queryByTestId("sargassum-risk-3")).toBeNull();
  expect(view.getByTestId("sargassum-run")).toBeDisabled();
  expect(view.getByTestId("sargassum-alpha-value").textContent).toMatch(/assumption/);
});

it("reports an exact arrival count for recorded pixels that start inside the place cell", async () => {
  const grid = parseAfaiGrid(read("sargassum-afai-7d-high.json"));
  const afai = {
    coverage: true,
    datasetId: "noaa_aoml_atlantic_oceanwatch_AFAI_7D",
    productDays: 7,
    afaiTime: grid.time,
    pixels: grid.pixels,
    counts: summarizeAfai(grid.pixels),
    window: { clipped: false },
    reference: "doi:10.1016/j.rse.2016.04.019",
  };
  const node = { lat: 14.941966048164232, lon: -51.53, eastMs: [0.2], northMs: [0] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/sargassum-afai")) return Response.json(afai);
      if (target.includes("/api/sargassum-forcing")) {
        return Response.json({
          coverage: true,
          currents: {
            times: ["2026-12-04T00:00:00.000Z"],
            nodes: [node],
            speedUnit: "m/s",
            directionSense: "to",
            missingSamples: 0,
          },
          wind: {
            times: ["2026-12-04T00:00:00.000Z"],
            nodes: [{ ...node, eastMs: [0], northMs: [0] }],
            speedUnit: "m/s",
            directionSense: "from",
            missingSamples: 0,
          },
        });
      }
      return Response.json({ type: "FeatureCollection", features: [] });
    }),
  );
  const view = render(
    <SargassumDrift
      place={{ ...place, name: "High pixel", lat: 14.941966048164232, lon: -51.53 }}
      lang="en"
    />,
  );
  await waitFor(() => expect(view.getByTestId("sargassum-seeds").textContent).toContain("2"));
  vi.stubGlobal("Worker", undefined);
  fireEvent.click(view.getByTestId("sargassum-run"));
  await waitFor(() => expect(view.getByTestId("sargassum-risk-3").textContent).toContain("2/2"));
  expect(view.getByTestId("sargassum-risk-7").textContent).toContain("derived");
  expect(view.getByTestId("sargassum-panel").textContent).toContain(
    "Arrival risk, not a beached mass.",
  );
});

it("labels Captain and Expedition views as not for navigation and labels the Leopard 46 preset", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: { code: "UPSTREAM" } }, { status: 502 })),
  );
  const view = render(
    <PlaceCard
      place={place}
      preset="pr-usvi"
      lang="en"
      t={(key) => key}
      onClose={() => undefined}
      month={1}
      onMonth={() => undefined}
    />,
  );
  fireEvent.click(view.getByTestId("place-view-captain"));
  // Captain and expedition share NotForNavigationBanner (ops-not-for-navigation).
  expect((await view.findByTestId("ops-not-for-navigation")).textContent).toContain(
    "Not for navigation",
  );
  expect(view.getByTestId("captain-demo-label").textContent).toContain(
    "Demo user input — Leopard 46",
  );
  fireEvent.click(view.getByTestId("place-view-expedition"));
  await view.findByTestId("expedition-lead");
  expect(view.getAllByTestId("ops-not-for-navigation")).toHaveLength(1);
  expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
  cleanup();
  const french = render(
    <PlaceCard
      place={place}
      preset="pr-usvi"
      lang="fr"
      t={(key) => key}
      onClose={() => undefined}
      month={1}
      onMonth={() => undefined}
    />,
  );
  fireEvent.click(french.getByTestId("place-view-captain"));
  expect((await french.findByTestId("ops-not-for-navigation")).textContent).toContain(
    "Ne pas utiliser pour la navigation",
  );
  expect(french.getByTestId("captain-demo-label").textContent).toContain(
    "Entrée utilisateur de démo — Leopard 46",
  );
});

it("says what RATE_LIMIT and TIMEOUT mean instead of printing the codes, with a retry", async () => {
  const fetcher = vi.fn(async (url) => {
    const target = String(url);
    if (target.includes("/api/sargassum-afai"))
      return Response.json({ error: { code: "RATE_LIMIT" } }, { status: 429 });
    if (target.includes("/api/sargassum-forcing"))
      return Response.json({ error: { code: "TIMEOUT" } }, { status: 504 });
    return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
  });
  vi.stubGlobal("fetch", fetcher);
  const view = render(<SargassumDrift place={place} lang="en" />);
  await waitFor(() =>
    expect(view.getByTestId("sargassum-afai-error").textContent).toContain(
      "Unavailable. Too many requests right now. Try again in a minute.",
    ),
  );
  expect(view.getByTestId("sargassum-forcing-error").textContent).toContain(
    "Unavailable. The source took too long to answer. Try again in a minute.",
  );
  expect(view.container.textContent).not.toMatch(/RATE_LIMIT|TIMEOUT/);
  const calls = fetcher.mock.calls.length;
  fireEvent.click(
    within(view.getByTestId("sargassum-forcing-error")).getByRole("button", { name: "Retry" }),
  );
  await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(calls));
  cleanup();
  const french = render(<SargassumDrift place={place} lang="fr" />);
  await waitFor(() =>
    expect(french.getByTestId("sargassum-afai-error").textContent).toContain(
      "Indisponible. Trop de demandes en ce moment.",
    ),
  );
});

it("labels a stored forcing field in English and French and hides the rate-limit alert", async () => {
  const fetchedAt = "2026-12-09T15:00:00.000Z";
  const forcing = {
    coverage: true,
    fetchedAt,
    cache: { stale: true, hit: true },
    warning: { code: "RATE_LIMIT", message: "Open-Meteo Forecast rate limit reached" },
    currents: {
      times: ["2026-12-04T00:00:00.000Z"],
      nodes: [],
      speedUnit: "m/s",
      directionSense: "to",
      missingSamples: 0,
    },
    wind: {
      times: ["2026-12-04T00:00:00.000Z"],
      nodes: [],
      speedUnit: "m/s",
      directionSense: "from",
      missingSamples: 0,
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/sargassum-afai"))
        return Response.json({
          coverage: true,
          afaiTime: "2026-12-04T00:00:00Z",
          pixels: [],
          counts: { pixels: 0, finite: 0, missing: 0 },
          window: { clipped: false },
        });
      if (target.includes("/api/sargassum-forcing")) return Response.json(forcing);
      return Response.json({ type: "FeatureCollection", features: [] });
    }),
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-09T18:00:00.000Z"));
  try {
    const view = render(<SargassumDrift place={place} lang="en" />);
    await waitFor(() =>
      expect(view.getByTestId("sargassum-forcing-asof").textContent).toBe(
        "Open-Meteo is busy. Showing the field fetched 9 Dec 15:00 UTC (3 h ago).",
      ),
    );
    expect(view.queryByTestId("sargassum-forcing-error")).toBeNull();
    expect(view.getByTestId("sargassum-forcing-hour").textContent).toBe(
      sargassumCopy("en").forecastStart(formatForcingWhen(forcing.currents.times[0], "en")),
    );
    expect(view.container.textContent).not.toMatch(/RATE_LIMIT/);
    cleanup();
    const french = render(<SargassumDrift place={place} lang="fr" />);
    await waitFor(() =>
      expect(french.getByTestId("sargassum-forcing-asof").textContent).toBe(
        "Open-Meteo est saturé. Champ récupéré le 9 déc. à 15:00 UTC (il y a 3 h).",
      ),
    );
    expect(french.getByTestId("sargassum-forcing-hour").textContent).toBe(
      sargassumCopy("fr").forecastStart(formatForcingWhen(forcing.currents.times[0], "fr")),
    );
    expect(french.queryByTestId("sargassum-forcing-error")).toBeNull();
    expect(french.container.textContent).not.toMatch(/RATE_LIMIT/);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the 7-day drift off and says so in English and French when currents stay rate limited", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const fetcher = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/sargassum-afai"))
        return Response.json({
          coverage: true,
          afaiTime: "2026-12-10T00:00:00Z",
          pixels: [
            {
              time: "2026-12-10T00:00:00Z",
              lat: 18.4655,
              lon: -66.1057,
              afai: 0.001,
              reason: null,
            },
          ],
          counts: { pixels: 1, finite: 1, missing: 0 },
          window: { clipped: false },
        });
      if (target.includes("/api/sargassum-forcing"))
        return Response.json({ error: { code: "RATE_LIMIT" } }, { status: 429 });
      return Response.json({ type: "FeatureCollection", features: [] });
    });
    vi.stubGlobal("fetch", fetcher);
    const view = render(<SargassumDrift place={place} lang="en" />);
    await waitFor(
      () =>
        expect(view.getByTestId("sargassum-forcing-error").textContent).toContain(
          "Currents are not available: too many requests right now. The 7-day drift stays off until a current field arrives. Try again in a minute.",
        ),
      { timeout: 4000 },
    );
    expect(view.getByTestId("sargassum-run")).toBeDisabled();
    expect(view.container.textContent).not.toMatch(/RATE_LIMIT/);
    const forcingCalls = () =>
      fetcher.mock.calls.filter((call) => String(call[0]).includes("/api/sargassum-forcing"))
        .length;
    expect(forcingCalls()).toBe(2);
    cleanup();
    const french = render(<SargassumDrift place={place} lang="fr" />);
    await waitFor(
      () =>
        expect(french.getByTestId("sargassum-forcing-error").textContent).toContain(
          "Les courants ne sont pas disponibles : trop de demandes en ce moment. La dérive sur 7 jours reste arrêtée tant qu’aucun champ n’est arrivé.",
        ),
      { timeout: 4000 },
    );
    expect(french.container.textContent).not.toMatch(/RATE_LIMIT/);
    expect(french.getByRole("button", { name: "Réessayer" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("enables the 7-day drift when a rate-limited first visit still receives a dated field", async () => {
  const fetchedAt = "2026-12-10T04:31:48.000Z";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/sargassum-afai"))
        return Response.json({
          coverage: true,
          afaiTime: "2026-12-10T00:00:00Z",
          pixels: [
            {
              time: "2026-12-10T00:00:00Z",
              lat: 18.425766,
              lon: -64.6230914,
              afai: 0.001,
              reason: null,
            },
          ],
          counts: { pixels: 1, finite: 1, missing: 0 },
          window: { clipped: false },
        });
      if (target.includes("/api/sargassum-forcing"))
        return Response.json({
          coverage: true,
          fetchedAt,
          cache: { stale: true, hit: false, scope: "recorded-demo" },
          warning: { code: "RATE_LIMIT", message: "Open-Meteo rate limit reached" },
          currents: {
            times: ["2026-12-10T00:00:00.000Z"],
            nodes: [{ lat: 18.426, lon: -64.623, eastMs: [0.1], northMs: [0] }],
            speedUnit: "m/s",
            directionSense: "to",
            missingSamples: 0,
          },
          wind: {
            times: ["2026-12-10T00:00:00.000Z"],
            nodes: [],
            speedUnit: "m/s",
            directionSense: "from",
            missingSamples: 0,
          },
        });
      return Response.json({ type: "FeatureCollection", features: [] });
    }),
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-13T04:31:48.000Z"));
  try {
    const roadTown = { ...place, name: "Road Town", lat: 18.425766, lon: -64.6230914 };
    const view = render(<SargassumDrift place={roadTown} lang="en" />);
    await waitFor(() =>
      expect(view.getByTestId("sargassum-forcing-asof").textContent).toBe(
        "Open-Meteo is busy. Showing the field fetched 10 Dec 04:31 UTC (3 d ago).",
      ),
    );
    expect(view.getByTestId("sargassum-forcing-hour").textContent).toContain("10 Dec 00:00 UTC");
    expect(view.queryByTestId("sargassum-forcing-error")).toBeNull();
    expect(view.container.textContent).not.toMatch(/RATE_LIMIT/);
    expect(view.getByTestId("sargassum-run")).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});
