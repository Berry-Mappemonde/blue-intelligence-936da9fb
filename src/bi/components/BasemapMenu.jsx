import { useEffect, useRef, useState } from "react";
import { DEFAULT_BASEMAP } from "./map/basemaps";
import { createPortal } from "react-dom";
import { Check, Moon, Palette, Ship, Sun } from "lucide-react";

const OPTIONS = [
  { id: "light", Icon: Sun, labelKey: "lightMap" },
  { id: "dark", Icon: Moon, labelKey: "darkMap" },
  { id: "sea", Icon: Ship, labelKey: "seaMap" },
];

/**
 * Map style picker. The old button cycled three basemaps under the name of
 * the next one, so two clicks on "Nautical chart" ended on the dark map. This
 * shows the current style and lets the visitor pick one by name.
 */
export default function BasemapMenu({ basemap, setBasemap, t, iconProps }) {
  const [pos, setPos] = useState(null); // null = closed; {top, right} in viewport px when open
  const open = pos !== null;
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const current =
    OPTIONS.find((o) => o.id === basemap) || OPTIONS.find((o) => o.id === DEFAULT_BASEMAP);

  const close = (refocus) => {
    setPos(null);
    if (refocus) btnRef.current?.focus();
  };
  const toggle = () => {
    if (open) return close(false);
    const r = btnRef.current?.getBoundingClientRect();
    setPos(
      r
        ? { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) }
        : { top: 56, right: 8 },
    );
  };

  useEffect(() => {
    if (!open) return undefined;
    // Focus the current style first, as a menu of radio items should.
    const items = () => [...(menuRef.current?.querySelectorAll('[role="menuitemradio"]') || [])];
    (items().find((el) => el.getAttribute("aria-checked") === "true") || items()[0])?.focus();
    const onDoc = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      close(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
        return;
      }
      const list = items();
      const at = list.indexOf(document.activeElement);
      const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
      if (go === undefined || !list.length) return;
      e.preventDefault();
      list[(go + list.length) % list.length].focus();
    };
    const onMove = () => close(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  const label = `${t("mapStyle")}: ${t(current.labelKey)}`;
  // The menu is portalled to <body>: the header nav scrolls sideways on small
  // screens, and a scroll container would clip an absolutely placed popover.
  const menu = open && (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t("mapStyle")}
      data-testid="basemap-menu"
      className="bi-menu fixed min-w-[176px] z-[1300] font-ui"
      style={{ top: pos.top, right: pos.right }}
    >
      {OPTIONS.map(({ id, Icon, labelKey }) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={current.id === id}
          tabIndex={-1}
          data-testid={`basemap-option-${id}`}
          className="bi-menu-item"
          onClick={() => {
            setBasemap(id);
            close(true);
          }}
        >
          <Icon {...iconProps} aria-hidden="true" />
          <span className="flex-1 text-left">{t(labelKey)}</span>
          {current.id === id && <Check {...iconProps} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-testid="basemap-toggle-btn"
        className="nav-icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
      >
        <Palette {...iconProps} aria-hidden="true" />
      </button>
      {menu && createPortal(menu, document.body)}
    </>
  );
}
