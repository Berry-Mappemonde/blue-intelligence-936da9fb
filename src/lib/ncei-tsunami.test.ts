import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  labelValidity,
  parseNceiEventPage,
  rankBenchmarks,
  selectBenchmark,
  type NceiTsunamiEvent,
} from "./ncei-tsunami";

const fixture = JSON.parse(
  readFileSync("src/lib/fixtures/ncei-tsunamis-pr-usvi.json", "utf8"),
) as unknown;
const events = parseNceiEventPage(fixture).items;

describe("objective NCEI benchmark ranking", () => {
  it("keeps only definite events and independently recomputes the fixture order", () => {
    const ranked = rankBenchmarks(events);
    expect(ranked).toHaveLength(events.filter((event) => event.eventValidity === 4).length);
    const nullableDesc = (a: number | null, b: number | null) =>
      a == null ? (b == null ? 0 : 1) : b == null ? -1 : b - a;
    const expected = events
      .filter((event) => event.eventValidity === 4)
      .slice()
      .sort(
        (a, b) =>
          nullableDesc(a.numRunups, b.numRunups) ||
          nullableDesc(a.eqMagnitude, b.eqMagnitude) ||
          nullableDesc(a.maxWaterHeight, b.maxWaterHeight) ||
          a.id - b.id,
      );
    expect(ranked.map((event) => event.id)).toEqual(expected.map((event) => event.id));
    // Recorded fixture facts: 1867 Virgin Islands and 1918 Mona Passage.
    expect(
      ranked.slice(0, 2).map((event) => ({
        id: event.id,
        year: event.year,
        runups: event.numRunups,
        magnitude: event.eqMagnitude,
      })),
    ).toEqual([
      { id: 966, year: 1867, runups: 62, magnitude: 7.3 },
      { id: 1458, year: 1918, runups: 21, magnitude: 7.1 },
    ]);
  });

  it("applies magnitude, water-height, null-last, and id tie-breakers", () => {
    const event = (
      id: number,
      numRunups: number | null,
      eqMagnitude: number | null,
      maxWaterHeight: number | null,
    ): NceiTsunamiEvent => ({
      id,
      year: null,
      month: null,
      day: null,
      latitude: null,
      longitude: null,
      locationName: null,
      country: null,
      eventValidity: 4,
      causeCode: null,
      eqMagnitude,
      eqDepth: null,
      maxWaterHeight,
      numRunups,
      deathsTotal: null,
      earthquakeEventId: null,
    });
    expect(
      rankBenchmarks([
        event(4, 5, 7, null),
        event(3, 5, 7, 2),
        event(2, 5, 7, 2),
        event(1, 5, null, 99),
        event(5, null, 9, 99),
      ]).map((item) => item.id),
    ).toEqual([2, 3, 4, 1, 5]);
  });

  it("honours a user pick with its actual validity label", () => {
    expect(selectBenchmark(events)).toMatchObject({
      id: 966,
      selectedBy: "rank",
      validityLabel: "definite",
    });
    expect(selectBenchmark(events, 969)).toMatchObject({
      id: 969,
      selectedBy: "user",
      validityLabel: "probable",
    });
    expect(selectBenchmark(events, 999999)).toBeNull();
  });

  it("labels every NCEI validity meaning without inventing unknown meanings", () => {
    expect([-1, 0, 1, 2, 3, 4, 99].map(labelValidity)).toEqual([
      "erroneous",
      "seiche or inland river/lake disturbance only",
      "very doubtful",
      "questionable",
      "probable",
      "definite",
      "unknown",
    ]);
  });
});
