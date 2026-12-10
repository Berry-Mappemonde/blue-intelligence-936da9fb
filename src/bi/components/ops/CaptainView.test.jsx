import { existsSync, readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "@/lib/relay-store";
import { assertSedimentUpstream } from "@/lib/bi-relay-policy";
import { createSedimentRelay } from "@/lib/sediment-relay.server";
import CaptainView from "./CaptainView";

const place = { lat: 18.46, lon: -66.11, name: "San Juan" };

describe("Captain view", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the safety banner, the demo label and a clearance from the tide window", async () => {
    const time = "2026-12-04T01:48:00.000Z";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          requested: { lat: 18.46, lon: -66.11 },
          sampled: { lat: 18.5, lon: -66.1 },
          station: { id: "9755371", name: "San Juan", lat: 18.46, lon: -66.12, distanceKm: 2 },
          stationReason: null,
          waterLevel: { timeUtc: time, valueM: 0.3, valueReason: null },
          datums: { mhhwM: 1.512, mllwM: 1.032, gtM: 0.481, units: "meters", reason: null },
          trend: null,
          predictions: [{ timeUtc: time, heightM: 0.4, heightReason: null, kind: "L" }],
        }),
      ),
    );
    const office = {
      ...place,
      name: "Harbour office",
      confidence_level: "O2",
      canal_vhf: "16",
      telephone: "+1 555 0100",
      opening_hours: "08:00–16:00",
      has_clearance_desk: false,
    };
    render(<CaptainView place={place} lang="en" capitaineries={[office]} />);
    expect(screen.getByTestId("captain-harbormaster")).toHaveTextContent("BI V3 · O2");
    expect(screen.getByText("08:00–16:00", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("+1 555 0100")).toBeInTheDocument();
    expect((await screen.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Not for navigation",
    );
    expect(screen.getByTestId("captain-demo-label").textContent).toBe(
      "Demo user input — Leopard 46",
    );
    await waitFor(() =>
      expect(screen.getByTestId("captain-clearance-value").textContent).toContain("0.85"),
    );
    expect(screen.getByTestId("captain-fact-captain:draft").getAttribute("data-tag")).toBe(
      "user_input",
    );
    cleanup();
    render(<CaptainView place={place} lang="fr" />);
    expect((await screen.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(screen.getByTestId("captain-demo-label").textContent).toBe(
      "Entrée utilisateur de démo — Leopard 46",
    );
  });

  it("renders swell, flush and anchor from the sediment relay, or absent with a reason", async () => {
    const read = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
    const recorded = async (input, init) => {
      expect(init?.method ?? "GET").toBe("GET");
      const url = String(input);
      assertSedimentUpstream(url);
      if (url.startsWith("https://marine-api.open-meteo.com/")) {
        return new Response(read("open-meteo-marine-44065.json"), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/latest-continuous/")) {
        return new Response(read("usgs-nyc-turbidity-latest.json"), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/monitoring-locations/")) {
        const payload = JSON.parse(read("usgs-turbidity-location-names.json"));
        return Response.json(payload.response ?? payload);
      }
      const station = /realtime2\/(\d{5})\.(txt|spec|adcp|ocean)$/.exec(new URL(url).pathname);
      const file = station
        ? `ndbc-${station[1]}-${station[2] === "txt" ? "realtime2" : station[2]}.txt`
        : "";
      if (file && existsSync(`src/lib/fixtures/${file}`)) {
        return new Response(read(file), { headers: { "content-type": "text/plain" } });
      }
      return new Response("not published", { status: 404 });
    };
    const relay = createSedimentRelay(createMemoryRelayStore(), recorded, () =>
      Date.parse("2026-12-04T03:00:00Z"),
    );
    const coops = {
      requested: { lat: 40.544, lon: -74.133 },
      sampled: { lat: 40.5, lon: -74.1 },
      station: { id: "8518750", name: "The Battery", lat: 40.7, lon: -74.01, distanceKm: 20 },
      stationReason: null,
      waterLevel: { timeUtc: "2026-12-04T01:48:00.000Z", valueM: 0.3, valueReason: null },
      datums: { mhhwM: 1.5, mllwM: 0, gtM: 1.4, units: "meters", reason: null },
      trend: null,
      predictions: [
        { timeUtc: "2026-12-04T01:48:00.000Z", heightM: 0.4, heightReason: null, kind: "L" },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const href = String(url);
        if (href.includes("/api/sediment-budget"))
          return relay(new Request(`https://app.test${href}`));
        if (href.includes("/api/coops")) return Response.json(coops);
        return new Response("no", { status: 404 });
      }),
    );
    render(
      <CaptainView
        place={{ lat: 40.544, lon: -74.133, name: "New York" }}
        preset="nyc"
        lang="en"
      />,
    );
    expect(screen.getByTestId("ops-not-for-navigation").textContent).toContain(
      "Not for navigation",
    );
    expect(screen.getByTestId("captain-demo-label").textContent).toContain(
      "Demo user input — Leopard 46",
    );
    const wave = await screen.findByTestId("swell-latest-empty");
    expect(wave.getAttribute("data-tag")).toBe("absent");
    expect(wave.textContent).toBe(
      "The buoy's latest report (Fri 4 Dec, 02:10 UTC) has no wave values.",
    );
    expect(screen.queryByTestId("swell-wave-height")).toBeNull();
    expect(screen.getByTestId("captain-swell").textContent).not.toContain("0.8");
    expect(screen.getByTestId("anchor-wind").textContent).toContain("8");
    expect(screen.getByTestId("anchor-wind").getAttribute("data-tag")).toBe("value");
    expect(screen.getByTestId("anchor-marine").textContent).toContain(
      new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(0.4 / 3.6),
    );
    expect(screen.getByTestId("anchor-adcp").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByText("This ratio uses the Open-Meteo current.")).toBeTruthy();
    expect(screen.getByTestId("flush-ssc").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByTestId("flush-ssc").textContent).toContain("No value");
    expect(screen.getByTestId("flush-flux").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByTestId("flush-flux").textContent).toContain("No value");
    expect(screen.getByTestId("flush-turbidity").getAttribute("data-tag")).toBe("value");
    expect(screen.getByTestId("captain-anchor").textContent).toContain("ETOPO is not used");
    expect(screen.getByTestId("captain-anchor").textContent).toContain("Not a depth");
    expect(screen.queryAllByTestId("not-for-navigation")).toHaveLength(0);
    expect(screen.queryByTestId("flush-comparison")).toBeNull();
    fireEvent.change(screen.getByTestId("anchor-rode"), { target: { value: "25" } });
    expect(screen.getByTestId("anchor-radius").textContent).toContain("25");
    expect(screen.getByTestId("anchor-radius").textContent).not.toContain("1.35");
    cleanup();
    render(
      <CaptainView
        place={{ lat: 40.544, lon: -74.133, name: "New York" }}
        preset="nyc"
        lang="fr"
      />,
    );
    expect((await screen.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(screen.getByTestId("captain-demo-label").textContent).toContain(
      "Entrée utilisateur de démo — Leopard 46",
    );
    expect((await screen.findByTestId("swell-latest-empty")).textContent).toContain(
      "Le dernier relevé de la bouée",
    );
    expect(screen.getByTestId("captain-swell").textContent).not.toContain("Manquant NDBC (MM)");
  });

  it("collapses absent tide and clearance facts into one line instead of 'Absent · Absent' rows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 503 })),
    );
    render(<CaptainView place={place} lang="en" />);
    const line = await screen.findByTestId("captain-facts-absent");
    expect(line.textContent).toBe(
      "No value: Tide at clearance time · Negative surge · Under-keel clearance.",
    );
    expect(screen.getByTestId("captain-fact-captain:ukc").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByTestId("captain-fact-captain:draft").getAttribute("data-tag")).toBe(
      "user_input",
    );
    expect(screen.getByTestId("captain-view").textContent).not.toContain("Absent · Absent");
    cleanup();
    render(<CaptainView place={place} lang="fr" />);
    expect((await screen.findByTestId("captain-facts-absent")).textContent).toBe(
      "Aucune valeur : Marée à l’instant du tirant · Décote · Tirant d’eau sous quille.",
    );
  });

  it("keeps 2.1, 1.2 and 2,1 while they are typed, then an empty field stays empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 503 })),
    );
    const user = userEvent.setup({ delay: null });
    render(<CaptainView place={place} lang="en" />);
    const draft = screen.getByTestId("captain-draft");
    expect(draft).toHaveValue("1.35");
    expect(screen.getByTestId("captain-margin")).toHaveValue("0.6");
    expect(screen.getByTestId("captain-chart-sounding")).toHaveValue("2.5");
    expect(screen.getByTestId("captain-dock-height")).toHaveValue("2.2");

    async function typeKept(text) {
      await user.clear(draft);
      let typed = "";
      for (const ch of text) {
        typed += ch;
        await user.type(draft, ch);
        expect(draft).toHaveValue(typed);
      }
    }

    await typeKept("2.1");
    expect(screen.getByTestId("captain-fact-captain:draft").textContent).toContain("2.1");
    expect(screen.getByTestId("captain-fact-captain:draft").textContent).not.toContain("21");

    await typeKept("1.2");
    expect(screen.getByTestId("captain-fact-captain:draft").textContent).toContain("1.2");
    expect(screen.getByTestId("captain-fact-captain:draft").textContent).not.toContain("12");

    await typeKept("2,1");
    expect(draft).toHaveValue("2,1");
    expect(screen.getByTestId("captain-fact-captain:draft").textContent).toContain("2.1");

    await user.clear(draft);
    expect(draft).toHaveValue("");
    expect(screen.getByText(/Check the demo ranges/)).toBeInTheDocument();
    expect(screen.queryByTestId("captain-fact-captain:draft")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Restore Leopard 46 demo" }));
    expect(screen.getByTestId("captain-draft")).toHaveValue("1.35");
    expect(screen.getByTestId("captain-margin")).toHaveValue("0.6");
    expect(screen.getByTestId("captain-chart-sounding")).toHaveValue("2.5");
    expect(screen.getByTestId("captain-dock-height")).toHaveValue("2.2");
    expect(screen.queryByText(/Check the demo ranges/)).toBeNull();
    expect(screen.getByTestId("ops-not-for-navigation").textContent).toContain(
      "Not for navigation",
    );
  });

  it("says when no harbour office is within 5 km, and still shows La Rochelle's office", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const newYork = { lat: 40.70055389404297, lon: -74.01416778564453, name: "New York" };
    render(<CaptainView place={newYork} lang="en" capitaineries={[]} />);
    expect(screen.getByTestId("captain-harbormaster-none").textContent).toBe(
      "No harbour office on the public map within 5 km.",
    );
    expect(screen.queryByTestId("captain-harbormaster")).toBeNull();
    cleanup();
    render(
      <CaptainView place={{ ...newYork, officesLoaded: false }} lang="en" capitaineries={[]} />,
    );
    expect(screen.queryByTestId("captain-harbormaster-none")).toBeNull();
    cleanup();
    render(
      <CaptainView place={{ ...newYork, officesFailed: true }} lang="en" capitaineries={[]} />,
    );
    expect(screen.getByTestId("captain-offices-unavailable").textContent).toBe(
      "Harbour offices are unavailable right now.",
    );
    expect(screen.queryByTestId("captain-harbormaster-none")).toBeNull();
    cleanup();
    render(
      <CaptainView place={{ ...newYork, officesFailed: true }} lang="fr" capitaineries={[]} />,
    );
    expect(screen.getByTestId("captain-offices-unavailable").textContent).toBe(
      "Les capitaineries sont indisponibles pour le moment.",
    );
    cleanup();
    render(<CaptainView place={newYork} lang="fr" capitaineries={[]} />);
    expect(screen.getByTestId("captain-harbormaster-none").textContent).toBe(
      "Aucune capitainerie sur la carte publique dans un rayon de 5 km.",
    );
    cleanup();
    render(
      <CaptainView
        place={{ lat: 46.1574929, lon: -1.2044388, name: "La Rochelle - La Pallice" }}
        lang="en"
        capitaineries={[
          {
            lat: 46.1443,
            lon: -1.1672,
            name: "Capitainerie du Port des Minimes",
            telephone: "+33 5 46 51 60 60",
            canal_vhf: "9",
            source: "curated",
          },
        ]}
      />,
    );
    const card = screen.getByTestId("captain-harbormaster");
    expect(card.textContent).toContain("Capitainerie du Port des Minimes");
    expect(card.textContent).toContain("+33 5 46 51 60 60");
    expect(card.textContent).toContain("9");
    expect(screen.queryByTestId("captain-harbormaster-none")).toBeNull();
  });
});
