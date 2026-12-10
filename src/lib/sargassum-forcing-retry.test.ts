import { describe, expect, it, vi } from "vitest";
import {
  SARGASSUM_FORCING_CLIENT_RETRY_MS,
  withRateLimitRetry,
  waitForcingRetry,
} from "./sargassum-forcing-retry";

describe("sargassum forcing client retry", () => {
  it("retries a rate limit once after the pause, and not a third time", async () => {
    vi.useFakeTimers();
    try {
      const run = vi
        .fn()
        .mockRejectedValueOnce(new Error("RATE_LIMIT"))
        .mockRejectedValueOnce(new Error("RATE_LIMIT"));
      const pending = withRateLimitRetry(run, waitForcingRetry);
      const caught = pending.then(
        () => null,
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(SARGASSUM_FORCING_CLIENT_RETRY_MS - 1);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const error = await caught;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("RATE_LIMIT");
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns the second attempt when the pause clears the limit", async () => {
    vi.useFakeTimers();
    try {
      const run = vi
        .fn()
        .mockRejectedValueOnce(new Error("RATE_LIMIT"))
        .mockResolvedValueOnce("field");
      const pending = withRateLimitRetry(run, waitForcingRetry);
      await vi.advanceTimersByTimeAsync(SARGASSUM_FORCING_CLIENT_RETRY_MS);
      await expect(pending).resolves.toBe("field");
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not pause on any other error", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("TIMEOUT"));
    await expect(withRateLimitRetry(run, waitForcingRetry)).rejects.toThrow("TIMEOUT");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
