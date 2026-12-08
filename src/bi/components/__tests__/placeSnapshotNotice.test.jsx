import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlaceSnapshotNotice } from "../PlaceShell";

afterEach(cleanup);

const bundled = {
  version: "places-v1",
  generatedAt: "2026-12-06T18:00:00.000Z",
  total: 3,
  returned: 3,
  truncated: false,
  storageScope: "bundled",
};

it("offers Retry on a bundled copy once the live snapshot has failed", () => {
  render(<PlaceSnapshotNotice snapshot={bundled} lang="en" onRetry={vi.fn()} />);
  expect(screen.getByText(/Offline copy \(6 Dec\)/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
});

it("hides Retry while the live snapshot is still on its way", () => {
  render(
    <PlaceSnapshotNotice
      snapshot={{ ...bundled, liveLoading: true }}
      lang="en"
      onRetry={vi.fn()}
    />,
  );
  expect(screen.getByText(/Offline copy \(6 Dec\)/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
});
