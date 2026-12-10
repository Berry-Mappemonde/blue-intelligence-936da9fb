import { readFileSync } from "node:fs";
import L from "leaflet";
import { afterEach, describe, expect, test } from "vitest";
import { POPUP_OPTS } from "../points";
import { attachPopupDismissal } from "../popupDismiss";

function sizedMap() {
  const container = document.createElement("div");
  container.style.width = "640px";
  container.style.height = "480px";
  document.body.appendChild(container);
  Object.defineProperty(container, "clientWidth", { value: 640 });
  Object.defineProperty(container, "clientHeight", { value: 480 });
  Object.defineProperty(container, "offsetWidth", { value: 640 });
  Object.defineProperty(container, "offsetHeight", { value: 480 });
  const map = L.map(container, {
    center: [46.1443, -1.1672],
    zoom: 12,
    fadeAnimation: false,
    zoomAnimation: false,
    closePopupOnClick: true,
  });
  attachPopupDismissal(map);
  return { map, container };
}

function openUnnamedOffice(map) {
  const opener = document.createElement("button");
  opener.textContent = "Harbour office (unnamed)";
  document.body.appendChild(opener);
  opener.focus();
  map.openPopup(
    '<div data-testid="capitainerie-popup">Harbour office (unnamed)</div>',
    [46.1443, -1.1672],
    POPUP_OPTS,
  );
  return { opener };
}

describe("unnamed office popup dismissal", () => {
  const maps = [];

  afterEach(() => {
    while (maps.length) {
      const map = maps.pop();
      map.remove();
    }
    document.body.innerHTML = "";
  });

  test("MapView installs the dismissal used by every popup", () => {
    expect(readFileSync("src/bi/components/MapView.jsx", "utf8")).toContain(
      "attachPopupDismissal(map)",
    );
    expect(POPUP_OPTS.closeOnClick).toBe(true);
    expect(POPUP_OPTS.autoPan).toBe(false);
  });

  test("closes on drag, on a click elsewhere, and on Escape", () => {
    const { map } = sizedMap();
    maps.push(map);
    openUnnamedOffice(map);
    expect(map._popup.getContent()).toContain("Harbour office (unnamed)");
    expect(map._popup.isOpen()).toBe(true);

    map.fire("dragstart");
    expect(map._popup.isOpen()).toBe(false);

    openUnnamedOffice(map);
    expect(map._popup.isOpen()).toBe(true);
    map.fire("preclick");
    expect(map._popup.isOpen()).toBe(false);

    const { opener } = openUnnamedOffice(map);
    expect(map._popup.isOpen()).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(map._popup.isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  test("Escape inside an open menu leaves the popup open", () => {
    const { map } = sizedMap();
    maps.push(map);
    openUnnamedOffice(map);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = document.createElement("button");
    item.textContent = "Dark";
    menu.appendChild(item);
    document.body.appendChild(menu);
    item.focus();
    item.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(map._popup.isOpen()).toBe(true);
  });
});
