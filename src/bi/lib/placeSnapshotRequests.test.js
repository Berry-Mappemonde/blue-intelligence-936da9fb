import { describe, expect, it, vi } from "vitest";
import { SNAPSHOT_CACHE_GEN } from "@/lib/place-snapshots";

const get = vi.hoisted(() => vi.fn());
vi.mock("../api", () => ({ default: { get: (...args) => get(...args) } }));

import { placeSnapshotQuery, requestPlaceSnapshot } from "./placeSnapshotRequests";

function snapshotUrl(query) {
  return `/api/place-snapshot?${new URLSearchParams(query)}`;
}

describe("place snapshot HTTP cache generation", () => {
  it("sends SNAPSHOT_CACHE_GEN on the URL and changes the URL when the generation changes", async () => {
    get.mockReset();
    get.mockResolvedValue({ data: { type: "FeatureCollection", features: [] } });
    const signal = new AbortController().signal;
    await requestPlaceSnapshot({ preset: "world", type: "port", gen: "stale-caller" }, signal);
    expect(get).toHaveBeenCalledTimes(1);
    const [path, config] = get.mock.calls[0];
    expect(path).toBe("/place-snapshot");
    expect(config.params).toEqual(
      placeSnapshotQuery({ preset: "world", type: "port", gen: "stale-caller" }),
    );
    expect(config.params.gen).toBe(SNAPSHOT_CACHE_GEN);
    const current = snapshotUrl(placeSnapshotQuery({ preset: "world", type: "port" }));
    const next = snapshotUrl(
      placeSnapshotQuery({ preset: "world", type: "port" }, `${SNAPSHOT_CACHE_GEN}-next`),
    );
    expect(current).toContain(`gen=${SNAPSHOT_CACHE_GEN}`);
    expect(new URL(current, "https://app.test").searchParams.get("gen")).toBe(SNAPSHOT_CACHE_GEN);
    expect(current).not.toBe(next);
    expect(new URL(next, "https://app.test").searchParams.get("gen")).toBe(
      `${SNAPSHOT_CACHE_GEN}-next`,
    );
  });
});
