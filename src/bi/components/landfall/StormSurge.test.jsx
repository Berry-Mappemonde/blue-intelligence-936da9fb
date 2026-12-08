import { readFileSync } from "node:fs";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider } from "@/lib/landfall-ledger";
import StormSurge from "./StormSurge";

const sidecar = readFileSync("public/data/etopo/etopo2022-pr-usvi-2arcmin.json");
const grid = readFileSync("public/data/etopo/etopo2022-pr-usvi-2arcmin.i16");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch() {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      calls.push(target);
      if (target.includes("etopo2022-pr-usvi-2arcmin.json")) return new Response(sidecar);
      if (target.includes("etopo2022-pr-usvi-2arcmin.i16")) return new Response(grid);
      if (target.includes("/api/nhc?product=current-storms")) {
        return new Response(JSON.stringify({ storms: [], cache: { stale: false, hit: false } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("missing", { status: 404 });
    }),
  );
  return calls;
}

function panel(lang) {
  return (
    <LandfallLedgerProvider place={{ type: "port", id: "san-juan" }}>
      <StormSurge place={{ lat: 18.465, lon: -66.106, name: "San Juan" }} lang={lang} />
    </LandfallLedgerProvider>
  );
}

describe("StormSurge panel", () => {
  it("shows the order-of-magnitude disclaimer and a finite screening level", async () => {
    const calls = stubFetch();
    render(panel("en"));
    const note = screen.getByTestId("storm-surge-disclaimer");
    expect(note.textContent).toContain("neither SLOSH nor ADCIRC");
    expect(note.textContent).toContain("no flood inundation map");
    expect(note.textContent).toContain("breaking-wave setup");
    await waitFor(() =>
      expect(screen.getByTestId("m2-m2:eta-total-m").getAttribute("data-tag")).toBe("derived"),
    );
    expect(screen.getByTestId("m2-m2:central-pressure-hpa").getAttribute("data-tag")).toBe(
      "absent",
    );
    expect(screen.getByTestId("m2-m2:coops-peak-m").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByText("No active storm in CurrentStorms.json.")).toBeTruthy();
    expect(calls.some((url) => url.includes("nhc.noaa.gov"))).toBe(false);
    expect(calls.some((url) => url.includes("/api/nhc?product=current-storms"))).toBe(true);
    cleanup();
    stubFetch();
    render(panel("fr"));
    expect(screen.getByTestId("storm-surge-disclaimer").textContent).toContain(
      "ni SLOSH ni ADCIRC",
    );
    expect(screen.getByTestId("storm-surge-disclaimer").textContent).toContain("déferlement");
    await waitFor(() => expect(screen.getByText("Niveau d’eau de criblage")).toBeTruthy());
  });
});
