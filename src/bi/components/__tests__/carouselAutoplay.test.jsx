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
const carousel = () => document.querySelector(".bi-escale-carousel");

const realMatchMedia = window.matchMedia;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.matchMedia = realMatchMedia;
});

describe("stops carousel autoplay", () => {
  it("advances every 6 s on a fresh page", () => {
    renderBar();
    expect(centred()).toBe("Saint-Maur");
    wait(6000);
    expect(centred()).toBe("La Rochelle");
    wait(6000);
    expect(centred()).toBe("Ajaccio");
  });

  it("keeps moving after Next/Previous, with the 6 s timer restarted by each click", () => {
    renderBar();
    wait(4000);
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("La Rochelle");
    // The old timer would have fired at 6 s; a manual step restarts it.
    wait(5000);
    expect(centred()).toBe("La Rochelle");
    wait(1000);
    expect(centred()).toBe("Ajaccio");
    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    expect(centred()).toBe("La Rochelle");
    wait(6000);
    expect(centred()).toBe("Ajaccio");
  });

  it("pauses on hover and resumes when the pointer leaves, even after using the arrows", () => {
    renderBar();
    fireEvent.mouseEnter(carousel());
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    wait(20000);
    expect(centred()).toBe("La Rochelle");
    fireEvent.mouseLeave(carousel());
    wait(6000);
    expect(centred()).toBe("Ajaccio");
  });

  it("pauses while the keyboard is inside, even after the pointer leaves", () => {
    renderBar();
    const next = screen.getByRole("button", { name: "Next stop" });
    act(() => next.focus()); // jsdom treats this focus as :focus-visible
    fireEvent.mouseEnter(carousel());
    fireEvent.mouseLeave(carousel());
    wait(20000);
    expect(centred()).toBe("Saint-Maur");
    act(() => next.blur());
    wait(6000);
    expect(centred()).toBe("La Rochelle");
  });

  it("does not pause on the focus a mouse or touch click leaves on an arrow", () => {
    const matches = Element.prototype.matches;
    const spy = vi.spyOn(Element.prototype, "matches").mockImplementation(function (selector) {
      return selector === ":focus-visible" ? false : matches.call(this, selector);
    });
    renderBar();
    const next = screen.getByRole("button", { name: "Next stop" });
    act(() => next.focus());
    fireEvent.click(next);
    expect(centred()).toBe("La Rochelle");
    wait(6000);
    expect(centred()).toBe("Ajaccio");
    expect(document.activeElement).toBe(next);
    spy.mockRestore();
  });

  it("stays on a stop once the visitor picks one", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Fort-de-France" }));
    expect(centred()).toBe("Fort-de-France");
    wait(30000);
    expect(centred()).toBe("Fort-de-France");
  });

  it("does not autoplay while a stop is open", () => {
    renderBar({ stopId: "ajaccio" });
    expect(centred()).toBe("Ajaccio");
    wait(30000);
    expect(centred()).toBe("Ajaccio");
  });

  it("does not autoplay with reduced motion; the arrows still step", () => {
    window.matchMedia = (query) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    renderBar();
    wait(30000);
    expect(centred()).toBe("Saint-Maur");
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(centred()).toBe("La Rochelle");
    wait(30000);
    expect(centred()).toBe("La Rochelle");
  });
});
