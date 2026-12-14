import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { expeditionStops } from "../../../lib/expeditionRoute";
import { makeT } from "../../../i18n";

const markers = vi.hoisted(() => []);

vi.mock("leaflet", () => ({
  default: {
    layerGroup: () => ({
      addTo() {
        return this;
      },
      remove() {},
    }),
    polyline: () => ({
      addTo() {
        return this;
      },
    }),
    circleMarker: () => {
      const marker = {
        popup: null,
        handlers: {},
        bindPopup(popup) {
          this.popup = popup;
          return this;
        },
        on(name, fn) {
          this.handlers[name] = fn;
          return this;
        },
        addTo() {
          markers.push(this);
          return this;
        },
      };
      return marker;
    },
  },
}));

vi.mock("../points", () => ({ POPUP_OPTS: { maxWidth: 260 } }));

import useRouteLayer from "../useRouteLayer";

const route = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../../public/data/expedition-route.geojson",
    ),
    "utf8",
  ),
);

describe("route stopover popup", () => {
  it("opens the coastal card from the stopover marker", () => {
    markers.length = 0;
    const stop = expeditionStops(route).find((item) => item.name === "Fort-de-France");
    const opened = [];
    renderHook(() =>
      useRouteLayer(
        { current: {} },
        { current: makeT("en") },
        {
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [stop.lon, stop.lat] },
              properties: { point_type: "escale", name: stop.fullName },
            },
          ],
        },
        (id) => opened.push(id),
      ),
    );
    const marker = markers.find((item) => typeof item.popup === "function");
    const root = document.createElement("div");
    root.innerHTML = marker.popup();
    expect(root.textContent).toContain("Open coastal card");
    expect(root.textContent).not.toContain("routeOpenCoastalCard");
    marker.handlers.popupopen({ popup: { getElement: () => root } });
    root.querySelector("button").click();
    expect(opened).toEqual([stop.id]);
  });

  it("labels the French popup as the coastal card", () => {
    markers.length = 0;
    const stop = expeditionStops(route).find((item) => item.name === "Europa");
    renderHook(() =>
      useRouteLayer(
        { current: {} },
        { current: makeT("fr") },
        {
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [stop.lon, stop.lat] },
              properties: { point_type: "escale", name: stop.fullName },
            },
          ],
        },
      ),
    );
    const root = document.createElement("div");
    root.innerHTML = markers.find((item) => typeof item.popup === "function").popup();
    expect(root.textContent).toContain("Ouvrir la fiche côtière");
  });
});
