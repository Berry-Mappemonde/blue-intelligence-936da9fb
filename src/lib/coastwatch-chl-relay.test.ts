import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { COASTWATCH_RELAY_TIMEOUT_MS, assertCoastWatchErddapUrl } from "./bi-relay-policy";
import { createCoastWatchChlRelay } from "./coastwatch-chl-relay.server";
import { createMemoryRelayStore } from "./relay-store";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function lastCsv(name: string): string {
  const lines = read(name).trim().split(/\r?\n/);
  return `${lines[0]}\n${lines[1]}\n${lines[lines.length - 1]}\n`;
}

describe("CoastWatch chlorophyll relay", () => {
  it("rejects a client URL, another method and a bad coordinate before any fetch", async () => {
    const fetcher = vi.fn();
    const relay = createCoastWatchChlRelay(createMemoryRelayStore(), fetcher);
    for (const target of [
      new Request(`${app}/api/coastwatch-chl?lat=18.4655&lon=-66.1057`, { method: "POST" }),
      new Request(
        `${app}/api/coastwatch-chl?lat=18.4655&lon=-66.1057&url=https://evil.test/secret`,
      ),
      new Request(
        `${app}/api/coastwatch-chl?lat=18.4655&lon=-66.1057&dataset=noaacwNPPVIIRSkd490SectorVYDaily`,
      ),
      new Request(`${app}/api/coastwatch-chl?lat=999&lon=0`),
      new Request(`${app}/api/coastwatch-chl?lon=-66`),
    ]) {
      const response = await relay(target);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect(COASTWATCH_RELAY_TIMEOUT_MS).toBe(8000);
  });

  it("fetches only coastwatch.noaa.gov point series for the server-chosen datasets", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(new URL(target).origin).toBe("https://coastwatch.noaa.gov");
      expect(target).not.toContain("pfeg");
      expect(target).not.toContain("pacioos");
      assertCoastWatchErddapUrl(target);
      if (target.includes("noaacwN20VIIRSchlaDaily")) {
        return new Response(
          target.includes("(last)")
            ? lastCsv("coastwatch-chl-sanjuan-harbor.csv")
            : read("coastwatch-chl-sanjuan-harbor.csv"),
          { status: 200 },
        );
      }
      expect(target).toContain("noaacwNPPVIIRSkd490SectorVYDaily");
      return new Response(
        target.includes("(last)")
          ? lastCsv("coastwatch-kd490-sanjuan-harbor.csv")
          : read("coastwatch-kd490-sanjuan-harbor.csv"),
        { status: 200 },
      );
    });
    const relay = createCoastWatchChlRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const response = await relay(new Request(`${app}/api/coastwatch-chl?lat=18.4655&lon=-66.1057`));
    expect(response.status).toBe(200);
    const body = await response.json();
    const chlorophyll = body.chlorophyll.samples as {
      time: string;
      text: string | null;
      value: number | null;
    }[];
    expect(chlorophyll[chlorophyll.length - 1]).toMatchObject({
      time: "2026-11-18T12:00:00Z",
      text: "0.6205483",
    });
    const kd = body.kd490.samples as {
      time: string;
      text: string | null;
      value: number | null;
      reason: string | null;
    }[];
    expect(
      kd.some(
        (sample) => sample.time === "2026-11-12T19:44:34Z" && sample.text === "0.1480000070296228",
      ),
    ).toBe(true);
    expect(kd.some((sample) => sample.value === null && sample.reason === "sentinel_nan")).toBe(
      true,
    );
    expect(body.sector).toBe("noaacwNPPVIIRSkd490SectorVYDaily");
    expect(fetcher.mock.calls.length).toBeGreaterThan(0);
    expect(
      fetcher.mock.calls.every(([url]) =>
        String(url).startsWith("https://coastwatch.noaa.gov/erddap/griddap/"),
      ),
    ).toBe(true);
  });

  it("does not fetch Kd490 when the point is outside every sector", async () => {
    const fetcher = vi.fn(async (url: string) => {
      void url;
      return new Response(lastCsv("coastwatch-chl-sanjuan-harbor.csv"), { status: 200 });
    });
    const relay = createCoastWatchChlRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const response = await relay(new Request(`${app}/api/coastwatch-chl?lat=90&lon=0`));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.kd490).toBeNull();
    expect(body.kd490Coverage).toBe("outside");
    expect(
      fetcher.mock.calls.every(([url]) => String(url).includes("noaacwN20VIIRSchlaDaily")),
    ).toBe(true);
  });

  it("keeps the last pass when the time window is unavailable and does not fill the gap", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (String(url).includes("(last)"))
        return new Response(lastCsv("coastwatch-chl-sanjuan-harbor.csv"), { status: 200 });
      return new Response("<html>not found</html>", { status: 404 });
    });
    const relay = createCoastWatchChlRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const response = await relay(new Request(`${app}/api/coastwatch-chl?lat=90&lon=0`));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.chlorophyll.partial).toBe(true);
    expect(body.chlorophyll.partialReason).toBe("window_unavailable");
    expect(body.chlorophyll.samples).toEqual([
      expect.objectContaining({
        time: "2026-11-18T12:00:00Z",
        text: "0.6205483",
        value: 0.6205483,
      }),
    ]);
    expect(body.kd490).toBeNull();
  });
});
