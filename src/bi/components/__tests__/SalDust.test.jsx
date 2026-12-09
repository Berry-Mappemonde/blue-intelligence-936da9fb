import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import PlaceCard from "../PlaceShell";
import SalDust from "../SalDust";
import { makeT } from "../../i18n";
import { SAL_DUST_COPY } from "../../i18n/landfall/sal-dust";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const place = { id: "sju", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 };

function localExpected(lang) {
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    timeZone: "America/Puerto_Rico",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date("2026-12-04T00:00:00.000Z"));
}

function Probe() {
  const ledger = useLandfallLedger();
  const dust = ledger.getFact("sal:cams:dust");
  const iron = ledger.getFact("sal:cams:iron");
  return (
    <span data-testid="ledger-probe">
      {dust ? `${dust.kind}:${dust.value}` : ""}|
      {iron ? `${iron.kind}:${iron.value}:${iron.caveatEn}` : ""}
    </span>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiGet.mockReset();
});

describe("SAL dust copy", () => {
  it("has the same non-empty keys in English and French, including the navigation banner", () => {
    const english = Object.keys(SAL_DUST_COPY.en).sort();
    const french = Object.keys(SAL_DUST_COPY.fr).sort();
    expect(french).toEqual(english);
    for (const key of english) {
      expect(SAL_DUST_COPY.en[key].length).toBeGreaterThan(0);
      expect(SAL_DUST_COPY.fr[key].length).toBeGreaterThan(0);
    }
    expect(SAL_DUST_COPY.en.notForNavigation).toBe("Not for navigation");
    expect(SAL_DUST_COPY.fr.notForNavigation).toBe("Ne pas utiliser pour la navigation");
    expect(SAL_DUST_COPY.en.episodeRule).toContain("0.4");
    expect(SAL_DUST_COPY.en.episodeRule).toContain("0.2");
    expect(SAL_DUST_COPY.fr.episodeRule).toContain("0.4");
    expect(SAL_DUST_COPY.fr.episodeRule).toContain("0.2");
    expect(SAL_DUST_COPY.en.episodeRule).toContain("10.5194/acp-11-10733-2011");
    expect(SAL_DUST_COPY.fr.episodeRule).toContain("10.5194/acp-11-10733-2011");
    expect(SAL_DUST_COPY.en.ironAssumption).toContain("3.5%");
    expect(SAL_DUST_COPY.en.ironAssumption).toContain("0.035");
    expect(SAL_DUST_COPY.fr.ironAssumption).toContain("3,5 %");
    expect(SAL_DUST_COPY.fr.ironAssumption).toContain("0,035");
    expect(SAL_DUST_COPY.en.citationJickells).toContain("10.1126/science.1105959");
    expect(SAL_DUST_COPY.fr.citationProspero).toContain("10.1175/BAMS-D-12-00142.1");
  });
});

describe("SAL dust panel", () => {
  it("shows the recorded low December hour, zero Cape episodes, and a labelled deposition assumption", async () => {
    const calls = [];
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const view = render(
      <LandfallLedgerProvider place={place}>
        <SalDust place={place} lang="en" />
        <Probe />
      </LandfallLedgerProvider>,
    );
    expect(view.getByTestId("sal-not-for-navigation").textContent).toBe("Not for navigation");
    expect(
      view.getByRole("link", { name: "Weather data by Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(view.getByTestId("open-meteo-attribution-sal").textContent).toContain("CC BY 4.0");
    expect(view.getByTestId("sal-dust-value").textContent).toBe("0");
    expect(view.getByTestId("sal-pm25-value").textContent).toBe("7.7");
    expect(view.getByTestId("sal-pm10-value").textContent).toBe("12.9");
    expect(view.getByTestId("sal-aod-value").textContent).toBe("0.1");
    expect(view.getByTestId("sal-cams-hour-2026-12-04T00:00").textContent).toContain(
      localExpected("en"),
    );
    expect(localExpected("en")).toContain("20:00");
    expect(view.getByTestId("sal-cape-l20").textContent).toMatch(/not a zero AOD/i);
    expect(view.getByTestId("sal-limits").textContent).toMatch(/association, not a cause/i);
    await waitFor(() =>
      expect(view.getByTestId("sal-capeL15-episode-count").textContent).toContain("0"),
    );
    fireEvent.click(view.getByText(/Days in the requested window/));
    expect(view.getByTestId("sal-cape-gaps").textContent).toContain("2026-11-19");
    expect(view.getByTestId("sal-retro-day-2020-06-21").textContent).toContain("1.549895");
    expect(view.getByTestId("sal-retro-day-2020-06-21").textContent).toContain("Dust episode");
    expect(view.getByTestId("sal-flux-recorded").textContent).toMatch(/not set/i);
    expect(view.getByTestId("sal-iron-recorded").textContent).toContain("0");
    await waitFor(() =>
      expect(view.getByTestId("ledger-probe").textContent).toContain("computed:0"),
    );
    expect(view.getByTestId("ledger-probe").textContent).toContain("measured:0");
    expect(view.getByTestId("ledger-probe").textContent).toContain("3.5%");

    fireEvent.change(view.getByTestId("sal-vd"), { target: { value: "0.02" } });
    await waitFor(() => expect(view.getByTestId("sal-flux-recorded").textContent).toContain("0"));
    expect(view.getByText(/Dust concentration is 0/)).toBeTruthy();

    fireEvent.change(view.getByTestId("sal-vd"), { target: { value: "-1" } });
    await waitFor(() =>
      expect(view.getByTestId("sal-flux-recorded").textContent).toMatch(/not a usable assumption/i),
    );

    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(
      calls.every((url) => url.startsWith("/api/aeronet") || url.startsWith("/api/cams-aq")),
    ).toBe(true);
    expect(
      calls.some((url) => url.includes("aeronet.gsfc.nasa.gov") || url.includes("open-meteo.com")),
    ).toBe(false);
    expect(calls).toContain("/api/cams-aq?lat=18.4655&lon=-66.1057");
    await waitFor(() =>
      expect(view.getByTestId("sal-live-error").textContent).toBe(
        "Unavailable. The source is not answering right now. Try again later.",
      ),
    );
  });

  it("renders the French banner and the French iron assumption", async () => {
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
    const view = render(<SalDust place={place} lang="fr" />);
    expect(view.getByTestId("sal-not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(
      view.getByRole("link", { name: "Données météo par Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(view.getByTestId("open-meteo-attribution-sal").textContent).toContain("CC BY 4.0");
    expect(view.getByTestId("place-section-sal-dust").textContent).toContain("3,5 %");
    expect(view.getByTestId("sal-dust-value").textContent).toBe("0");
    expect(view.getByTestId("sal-aod-value").textContent).toBe("0.1");
    expect(view.getByTestId("sal-cams-hour-2026-12-04T00:00").textContent).toContain(
      localExpected("fr"),
    );
    await waitFor(() =>
      expect(view.getByTestId("sal-retro-day-2020-06-21").textContent).toContain(
        "Épisode de poussière",
      ),
    );
  });
});

describe("Place card SAL accordion", () => {
  it("keeps the section closed until opened and banners captain and expedition views", async () => {
    apiGet.mockImplementation(async (path) => {
      if (String(path).includes("depth")) return { data: { depth_m: 18.2, on_land: false } };
      if (String(path).includes("climatology"))
        return { data: { relay: { sampled: { lat: 18.5, lon: -66 } } } };
      throw new Error(String(path));
    });
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const target = String(url);
        if (!target.startsWith("/api/") && !target.startsWith("/data/"))
          throw new Error(`direct ${target}`);
        if (target.startsWith("/data/")) return new Response(readFileSync(`public${target}`));
        return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={12}
        onMonth={() => undefined}
      />,
    );
    expect(view.getByTestId("accordion-sal-dust").textContent).toContain("Saharan dust (SAL)");
    expect(view.queryByTestId("place-section-sal-dust")).toBeNull();
    fireEvent.click(view.getByTestId("place-view-captain"));
    // Captain and expedition share NotForNavigationBanner (ops-not-for-navigation).
    expect((await view.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Not for navigation",
    );
    fireEvent.click(view.getByTestId("place-view-expedition"));
    await view.findByTestId("expedition-lead");
    expect(view.getAllByTestId("ops-not-for-navigation")).toHaveLength(1);
    expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
    fireEvent.click(view.getByTestId("place-view-science"));
    fireEvent.click(view.getByTestId("accordion-sal-dust").querySelector("button"));
    await waitFor(() => expect(view.getByTestId("sal-dust-value").textContent).toBe("0"));
    expect(view.getByTestId("place-section-sal-dust")).toBeTruthy();
  });

  it("uses the French navigation banner on the captain view", async () => {
    apiGet.mockImplementation(async (path) => {
      if (String(path).includes("depth")) return { data: { depth_m: 18.2, on_land: false } };
      if (String(path).includes("climatology"))
        return { data: { relay: { sampled: { lat: 18.5, lon: -66 } } } };
      throw new Error(String(path));
    });
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const target = String(url);
        if (target.startsWith("/data/")) return new Response(readFileSync(`public${target}`));
        return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="fr"
        t={makeT("fr")}
        onClose={() => undefined}
        month={12}
        onMonth={() => undefined}
      />,
    );
    fireEvent.click(view.getByTestId("place-view-captain"));
    expect((await view.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(view.queryByTestId("accordion-sal-dust")).toBeNull();
  });
});

describe("SAL dust plain-language errors", () => {
  it("says what RATE_LIMIT means instead of 'Unavailable: RATE_LIMIT'", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "RATE_LIMIT" } }), {
            status: 429,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const view = render(
      <LandfallLedgerProvider place={place}>
        <SalDust place={place} lang="en" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() =>
      expect(view.getByTestId("sal-live-error").textContent).toBe(
        "Unavailable. The source is getting too many requests right now. Try again in a minute.",
      ),
    );
    fireEvent.click(view.getAllByRole("button", { name: /^Load/ })[0]);
    await waitFor(() =>
      expect(view.container.textContent).toMatch(
        /Unavailable\. The source is getting too many requests right now\./,
      ),
    );
    expect(view.container.textContent).not.toMatch(/RATE_LIMIT/);
  });

  it("uses the French sentence", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "TIMEOUT" } }), {
            status: 504,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const view = render(
      <LandfallLedgerProvider place={place}>
        <SalDust place={place} lang="fr" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() =>
      expect(view.getByTestId("sal-live-error").textContent).toBe(
        "Indisponible. La source a mis trop de temps à répondre. Réessayez dans une minute.",
      ),
    );
    expect(view.container.textContent).not.toMatch(/TIMEOUT/);
  });
});
