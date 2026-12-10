import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PresetBar } from "../PlaceShell";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));

const STOPS = ["Saint-Maur", "La Rochelle", "Ajaccio", "Fort-de-France", "Gustavia"].map(
  (name) => ({ id: name.toLowerCase(), name, fullName: name }),
);
const shell = (over = {}) => ({
  preset: "world",
  choosePreset: () => {},
  retry: () => {},
  placeError: null,
  ...over,
});
const renderBar = (over) =>
  render(<PresetBar shell={shell(over)} lang="en" stops={STOPS} onStop={() => {}} />);

/** The stop card sitting in the centre window (offset 0). */
const centred = () =>
  STOPS.map((stop) => screen.getByRole("button", { name: stop.name })).find((button) =>
    button.style.transform.includes("+ 0px"),
  )?.textContent;
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

const realMatchMedia = window.matchMedia;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.matchMedia = realMatchMedia;
});

describe("stops carousel manual navigation only", () => {
  it("does not advance automatically over time", () => {
    renderBar();
    expect(centred()).toBe("Saint-Maur");
    wait(6000);
    expect(centred()).toBe("Saint-Maur");
    wait(30000);
    expect(centred()).toBe("Saint-Maur");
  });

  it("advances to the next stop when clicking Next arrow", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("La Rochelle");
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("Ajaccio");
  });

  it("goes to the previous stop when clicking Previous arrow", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("La Rochelle");
    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    expect(centred()).toBe("Saint-Maur");
  });

  it("centers on a stop when clicking its card", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Fort-de-France" }));
    expect(centred()).toBe("Fort-de-France");
    // Subsequent arrow clicks work from the held position
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("Gustavia");
  });

  it("does not autoplay while a stop is open (stopId provided)", () => {
    renderBar({ stopId: "ajaccio" });
    expect(centred()).toBe("Ajaccio");
    wait(30000);
    expect(centred()).toBe("Ajaccio");
    // Arrows still work
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("Fort-de-France");
  });

  it("wraps around from last to first and first to last", () => {
    renderBar();
    // From first (Saint-Maur) go previous -> last (Gustavia)
    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    expect(centred()).toBe("Gustavia");
    // From last go next -> first
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("Saint-Maur");
  });
});
