import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    render(<CaptainView place={place} lang="en" />);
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
});
