import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, act } from "@testing-library/react";
import { OfficialBulletins } from "../TsunamiLive";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function hang(init) {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted", "AbortError"));
      return;
    }
    signal?.addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted", "AbortError"));
    });
  });
}

it("leaves Loading after the 10 s bulletin deadline", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn((_url, init) => hang(init)),
  );
  const view = render(<OfficialBulletins lang="en" />);
  expect(view.getByText("Loading…")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(view.getByTestId("tsunami-official").dataset.state).toBe("error");
  expect(view.queryByText("Loading…")).toBeNull();
  expect(view.getByText(/Timed out/)).toBeTruthy();
});

it("leaves Chargement after the 10 s bulletin deadline", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn((_url, init) => hang(init)),
  );
  const view = render(<OfficialBulletins lang="fr" />);
  expect(view.getByText("Chargement…")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(view.getByTestId("tsunami-official").dataset.state).toBe("error");
  expect(view.queryByText("Chargement…")).toBeNull();
  expect(view.getByText(/Délai dépassé/)).toBeTruthy();
});
