import { isEscapeKey, restoreFocus } from "../../lib/a11y";

/**
 * Dismiss the open popup when the visitor drags the map, or presses Escape.
 * A click elsewhere already closes it: popups use POPUP_OPTS.closeOnClick,
 * which Leaflet wires to the map's preclick.
 * Escape returns focus to the control that opened the popup.
 */
export function attachPopupDismissal(map, doc = document) {
  let popupTrigger = null;
  let closedByKey = false;

  const onPopupOpen = () => {
    popupTrigger = doc.activeElement;
    closedByKey = false;
  };
  const onPopupClose = () => {
    if (closedByKey) restoreFocus(popupTrigger);
    popupTrigger = null;
    closedByKey = false;
  };
  const onEscape = (event) => {
    if (!isEscapeKey(event) || !map._popup) return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('[role="menu"], [role="dialog"], [role="listbox"]')
    ) {
      return;
    }
    closedByKey = true;
    map.closePopup();
  };
  const onDragStart = () => {
    if (map._popup) map.closePopup();
  };

  map.on("popupopen", onPopupOpen);
  map.on("popupclose", onPopupClose);
  map.on("dragstart", onDragStart);
  // Capture runs before Leaflet's own Escape handler, so focus can be restored.
  doc.addEventListener("keydown", onEscape, true);
  map.once("unload", () => {
    doc.removeEventListener("keydown", onEscape, true);
    map.off("popupopen", onPopupOpen);
    map.off("popupclose", onPopupClose);
    map.off("dragstart", onDragStart);
  });
}
