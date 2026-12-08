/**
 * Attribution bar, presentation only: every provider once, whatever the layers add.
 * Leaflet joins each layer's attribution string; raster and vector basemaps, the
 * overlay and the WMS layers repeat "© OpenStreetMap contributors" and "© Open Waters".
 */

const SEPARATOR = /\s*(?:,|·|\|)\s*|\s+(?=©|&copy;)/;

const keyOf = (part) =>
  part
    .replace(/<[^>]+>/g, "")
    .replace(/&copy;/g, "©")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Unique attribution items, in first-seen order, from the raw strings of every layer. */
export function uniqueAttributionItems(texts) {
  const seen = new Set();
  const items = [];
  (texts || []).forEach((text) => {
    String(text || "")
      .split(SEPARATOR)
      .forEach((raw) => {
        const part = raw.trim();
        const key = keyOf(part);
        if (!key || seen.has(key)) return;
        seen.add(key);
        items.push(part);
      });
  });
  return items;
}

const OSM_LINK =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

/** Plain "OpenStreetMap contributors" becomes the mandatory link to the copyright page. */
export function linkOsm(item) {
  return /<a\b/i.test(item) ? item : item.replace(/OpenStreetMap contributors/, OSM_LINK);
}

function hardenLinks(container) {
  if (typeof container?.querySelectorAll !== "function") return;
  container.querySelectorAll("a").forEach((a) => {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  });
}

/**
 * Collapsed ⓘ circle; opens on hover/focus (CSS) and on click/tap (.is-open),
 * closes on outside click or Escape. Never adds children: Leaflet owns innerHTML.
 */
export function installAttributionToggle(control) {
  const el = control?._container || control?.getContainer?.();
  if (!el || el._biToggle) return () => {};
  el._biToggle = true;
  el.classList.add("bi-attrib");
  el.tabIndex = 0;
  el.setAttribute("aria-label", "Map data attribution");
  const setOpen = (open) => el.classList.toggle("is-open", open);
  const onClick = (e) => {
    if (!e.target.closest("a")) setOpen(!el.classList.contains("is-open"));
  };
  const onDoc = (e) => {
    if (!el.contains(e.target)) setOpen(false);
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      setOpen(false);
      if (el.contains(document.activeElement)) el.blur();
    }
  };
  el.addEventListener("click", onClick);
  document.addEventListener("pointerdown", onDoc);
  document.addEventListener("keydown", onKey);
  return () => {
    el.removeEventListener("click", onClick);
    document.removeEventListener("pointerdown", onDoc);
    document.removeEventListener("keydown", onKey);
    el._biToggle = false;
  };
}

/** Replace the control's renderer so it prints the unique items (same markup as Leaflet). */
export function installAttributionDedupe(control) {
  if (!control || control._biDedupe) return;
  control._biDedupe = true;
  control._update = function update() {
    if (!this._map || !this._container) return;
    const texts = Object.keys(this._attributions || {}).filter((k) => this._attributions[k]);
    const items = uniqueAttributionItems(texts);
    const prefix = this.options?.prefix;
    this._container.innerHTML = [prefix, items.map(linkOsm).join(", ")]
      .filter(Boolean)
      .join(' <span aria-hidden="true">|</span> ');
    hardenLinks(this._container);
  };
  try {
    control._update();
  } catch (_) {
    /* not on a map yet */
  }
}
