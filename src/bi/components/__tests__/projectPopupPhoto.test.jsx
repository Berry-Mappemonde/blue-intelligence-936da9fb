import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import useProjectsLayer from "../map/useProjectsLayer";

// Drives the real projects layer hook with real Leaflet markers, then reads
// the HTML each marker's popup would show.
function popupsFor(properties, lang = "en") {
  let markers = [];
  const features = properties.map((props, i) => ({
    type: "Feature",
    properties: { id: `p${i}`, funder: "Org", category_group: "coast", ...props },
    geometry: { type: "Point", coordinates: [-4.5, 48.4] },
  }));
  renderHook(() =>
    useProjectsLayer({
      mapObj: { current: { closePopup: () => {}, getZoom: () => 5 } },
      clusterRef: {
        current: {
          clearLayers: () => {},
          addLayers: (layers) => {
            markers = layers;
          },
        },
      },
      zoomingRef: { current: false },
      pendingRef: { current: null },
      markersById: { current: new Map() },
      projects: { features },
      funderFilter: "All",
      categoryFilter: "All",
      searchQuery: "",
      colorOf: () => "#22d3ee",
      tRef: { current: makeT(lang) },
      lang,
    }),
  );
  return markers.map((marker) => {
    const content = marker.getPopup().getContent();
    const el = document.createElement("div");
    el.innerHTML = typeof content === "function" ? content(marker) : content;
    return el;
  });
}

const popupFor = (props, lang) => popupsFor([props], lang)[0];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("project popup photo", () => {
  it("shows the record's photo lazily, without referrer, with the project name as alt", () => {
    const el = popupFor({ title: "Reef Watch", image: "https://cdn.example.org/reef.jpg" });
    const imgs = el.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    const img = imgs[0];
    expect(img.getAttribute("src")).toBe("https://cdn.example.org/reef.jpg");
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("Reef Watch");
    expect(img.getAttribute("onerror")).toBe("this.style.display='none'");
  });

  it("hides the photo when it fails to load", () => {
    const img = popupFor({
      title: "Reef Watch",
      image: "https://cdn.example.org/404.jpg",
    }).querySelector("img");
    img.dispatchEvent(new Event("error"));
    expect(img.style.display).toBe("none");
  });

  it("keeps an http photo URL as published, without rewriting it to https", () => {
    const img = popupFor({ title: "Old site", image: "http://example.org/a.jpg" }).querySelector(
      "img",
    );
    expect(img.getAttribute("src")).toBe("http://example.org/a.jpg");
  });

  it.each([undefined, "", "   ", null, 42])(
    "shows no <img> when the record has no photo (%s)",
    (image) => {
      expect(popupFor({ title: "No photo", image }).querySelector("img")).toBeNull();
    },
  );

  it.each([
    "javascript:alert(1)",
    "data:image/png;base64,iVBORw0KGgo=",
    "data:text/html,<script>alert(1)</script>",
    "ftp://example.org/a.jpg",
    "not a url",
  ])("shows no <img> for a non-http(s) photo URL: %s", (image) => {
    expect(popupFor({ title: "Bad photo", image }).querySelector("img")).toBeNull();
  });

  it("ignores photo fields the catalogue does not publish", () => {
    const el = popupFor({ title: "X", image_url: "https://example.org/a.jpg" });
    expect(el.querySelector("img")).toBeNull();
  });

  it("does not fetch anything to build a popup without a photo", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    popupFor({ title: "No photo" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps quotes in a photo URL inside the src attribute", () => {
    const img = popupFor({
      title: "Q",
      image: 'https://example.org/a.jpg" onload="alert(1)',
    }).querySelector("img");
    expect(img.getAttribute("onload")).toBeNull();
    expect(img.getAttribute("src").startsWith("https://example.org/a.jpg")).toBe(true);
  });
});

describe("project popup escaping", () => {
  const payload = "<img src=x onerror=alert(1)>";

  it("renders a hostile title as text, in the heading and the alt", () => {
    const el = popupFor({ title: payload, image: "https://example.org/p.jpg" });
    const imgs = el.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://example.org/p.jpg");
    expect(imgs[0].getAttribute("alt")).toBe(payload);
    expect(el.textContent).toContain(payload);
  });

  it("renders a hostile title, funder and description as text with no photo", () => {
    const el = popupFor({ title: payload, funder: payload, description: payload });
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent.split(payload)).toHaveLength(4);
  });

  it("keeps a hostile project URL inside the href", () => {
    const link = popupFor({
      title: "T",
      url: 'https://example.org/p" onmouseover="alert(1)',
    }).querySelector("a");
    expect(link.getAttribute("onmouseover")).toBeNull();
    expect(link.getAttribute("href").startsWith("https://example.org/p")).toBe(true);
  });

  it.each(["javascript:alert(1)", "data:text/html,hi", undefined])(
    "shows no project link for a non-http(s) URL: %s",
    (url) => {
      expect(popupFor({ title: "T", url }).querySelector("a")).toBeNull();
    },
  );

  it.each([
    ["en", "View project"],
    ["fr", "Voir le projet"],
  ])("keeps the http(s) project link in %s", (lang, label) => {
    const link = popupFor({ title: "T", url: "https://example.org/p" }, lang).querySelector("a");
    expect(link.getAttribute("href")).toBe("https://example.org/p");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(link.textContent).toContain(label);
  });
});
