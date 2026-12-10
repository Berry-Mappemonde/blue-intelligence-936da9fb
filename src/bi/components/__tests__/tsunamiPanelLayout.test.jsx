import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import TsunamiScreening, { RUNUP_WAIT_MS } from "../TsunamiScreening";
import { showsNeamthm18 } from "../tsunamiLiveShared";
import { tsunamiFetch } from "./tsunamiFetch";

const fixture = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const roadTown = {
  id: "eaae5788-f777-4041-90bb-370360eefaa4",
  type: "port",
  name: "Road Town Jetty / Port of Road Town",
  lat: 18.425766,
  lon: -64.6230914,
};
const marseille = { id: "mrs", type: "port", name: "Marseille", lat: 43.2965, lon: 5.3698 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("NEAMTHM18 box edges", () => {
  const at = (lat, lon) => ({ lat, lon });
  it.each([
    [10.192, 0, true],
    [10.191, 0, false],
    [75.844, 0, true],
    [75.845, 0, false],
    [40, -49.861, true],
    [40, -49.862, false],
    [40, 41.743, true],
    [40, 41.744, false],
  ])("showsNeamthm18(%s, %s) is %s", (lat, lon, inside) => {
    expect(showsNeamthm18(at(lat, lon))).toBe(inside);
  });
});

describe("tsunami panel layout and coverage", () => {
  it("says Road Town is outside NEAMTHM18 and does not ask for a point of interest", async () => {
    expect(showsNeamthm18(roadTown)).toBe(false);
    const fetch = vi.fn(tsunamiFetch());
    vi.stubGlobal("fetch", fetch);
    const view = render(<TsunamiScreening place={roadTown} lang="en" title="Tsunami" />);
    const block = view.getByTestId("tsunami-neam");
    expect(block.getAttribute("data-state")).toBe("outside");
    expect(block.textContent).toContain("NEAMTHM18 probabilistic tsunami hazard");
    expect(block.textContent).toContain("This place is outside that coverage.");
    expect(view.queryByTestId("neam-table")).toBeNull();
    await waitFor(() =>
      expect(view.getByTestId("place-section-tsunami").getAttribute("data-coverage")).toBe(
        "inside",
      ),
    );
    expect(fetch.mock.calls.some(([url]) => String(url).includes("/api/neamthm18"))).toBe(false);
  });

  it("says the same outside note in French", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch()));
    const view = render(<TsunamiScreening place={roadTown} lang="fr" title="Tsunami" />);
    expect(view.getByTestId("tsunami-neam").textContent).toContain(
      "Ce lieu est hors de cette couverture.",
    );
    await waitFor(() =>
      expect(view.getByTestId("place-section-tsunami").getAttribute("data-coverage")).toBe(
        "inside",
      ),
    );
  });

  it("keeps the NEAMTHM18 block for a Mediterranean place", async () => {
    expect(showsNeamthm18(marseille)).toBe(true);
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch({ neam: fixture("neamthm18-marseille.json") })));
    const view = render(<TsunamiScreening place={marseille} lang="en" title="Tsunami" />);
    const block = await view.findByTestId("tsunami-neam");
    expect(block.getAttribute("data-state")).not.toBe("outside");
    expect(block.textContent).not.toContain("This place is outside that coverage.");
    expect(view.queryByTestId("tsunami-outside")).toBeNull();
    await waitFor(() => expect(block.getAttribute("data-state")).toBe("ok"));
  });

  it("gives the MATLAB export a readable button in place of a white outline", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch()));
    const view = render(<TsunamiScreening place={roadTown} lang="en" title="Tsunami" />);
    const wrap = await view.findByTestId("tsunami-matlab-hindcast");
    const button = wrap.querySelector("button");
    expect(button.textContent).toBe("Export MATLAB (okada85.m)");
    expect(button.className).toContain("m-btn-secondary");
    expect(button.className).toContain("text-m-fg");
    expect(button.className).toContain("hover:text-m-fg");
    expect(button.className).not.toContain("bg-background");
  }, 20000);

  it("stacks the hindcast columns instead of a two-column grid", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch()));
    const view = render(<TsunamiScreening place={roadTown} lang="en" title="Tsunami" />);
    const columns = await view.findByTestId("tsunami-hindcast-columns");
    expect(columns.className).not.toContain("grid-cols-2");
    expect(columns.className).toContain("min-w-0");
  }, 20000);

  it("shows a sentence and Retry when observed run-ups do not arrive", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let hold = true;
    const calls = [];
    const base = tsunamiFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn((url, init) => {
        if (String(url).includes("runupsFor") && hold) {
          calls.push(String(url));
          return new Promise((_, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(init.signal.reason ?? new Error("aborted")),
              { once: true },
            );
          });
        }
        return base(url);
      }),
    );
    const view = render(
      <TsunamiScreening place={roadTown} lang="en" title="Tsunami hazard screening" />,
    );
    expect(await view.findByTestId("tsunami-runups-loading")).toHaveTextContent("Loading…");
    await act(() => vi.advanceTimersByTimeAsync(RUNUP_WAIT_MS));
    const status = view.getByTestId("tsunami-runups-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain("Observed run-ups are taking longer than usual.");
    expect(status.textContent).not.toContain("Loading");
    expect(calls).toHaveLength(1);
    hold = false;
    fireEvent.click(view.getByTestId("tsunami-runups-retry"));
    const loading = view.getByTestId("tsunami-runups-loading");
    expect(loading).toBe(status);
    expect(document.activeElement).toBe(loading);
    expect(loading).toHaveTextContent("Loading…");
    expect(loading.textContent).not.toContain("taking longer");
    const runups = await view.findByTestId("tsunami-runups");
    const items = JSON.parse(fixture("ncei-runups-1458.json")).items;
    expect(runups.getAttribute("data-count")).toBe(String(items.length));
    expect(view.queryByTestId("tsunami-runups-status")).toBeNull();
  }, 20000);

  it("shows the run-up sentence and Retry in French", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const base = tsunamiFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn((url, init) => {
        if (String(url).includes("runupsFor")) {
          return new Promise((_, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(init.signal.reason ?? new Error("aborted")),
              { once: true },
            );
          });
        }
        return base(url);
      }),
    );
    const view = render(<TsunamiScreening place={roadTown} lang="fr" title="Tsunami" />);
    await view.findByTestId("tsunami-runups-loading");
    await act(() => vi.advanceTimersByTimeAsync(RUNUP_WAIT_MS));
    const status = view.getByTestId("tsunami-runups-status");
    expect(status.textContent).toContain(
      "Les run-ups observés prennent plus de temps que d'habitude.",
    );
    expect(view.getByTestId("tsunami-runups-retry").textContent).toBe("Réessayer");
  }, 20000);
  it.each([
    ["en", "The source took too long to answer. Try again in a minute.", "Retry"],
    ["fr", "La source a mis trop de temps à répondre. Réessayez dans une minute.", "Réessayer"],
  ])(
    "says a real relay timeout has ended, with Retry (%s)",
    async (lang, sentence, retry) => {
      const base = tsunamiFetch();
      let timeout = true;
      vi.stubGlobal(
        "fetch",
        vi.fn((url) => {
          if (String(url).includes("runupsFor") && timeout) {
            return Promise.resolve(
              new Response(JSON.stringify({ error: { code: "TIMEOUT" } }), { status: 504 }),
            );
          }
          return base(url);
        }),
      );
      const view = render(<TsunamiScreening place={roadTown} lang={lang} title="Tsunami" />);
      const line = await view.findByTestId("tsunami-runups-error");
      expect(line).toHaveTextContent(sentence);
      expect(line.textContent).not.toMatch(/taking longer|plus de temps que d'habitude/);
      expect(view.queryByTestId("tsunami-runups-status")).toBeNull();
      timeout = false;
      fireEvent.click(within(line).getByRole("button", { name: retry }));
      expect(await view.findByTestId("tsunami-runups")).toBeTruthy();
    },
    20000,
  );
});
