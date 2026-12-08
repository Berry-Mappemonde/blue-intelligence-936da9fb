# Blue Intelligence: design direction

This file sets the look for the map app. The tokens live in `src/bi/bi.css` (Meridian, `--m-*`).

## Direction

- **Surface:** Operate. A working map app: restraint and density, a fixed type scale, no load animation.
- **Preset:** Meridian (neutral graphite, dark). Every tab uses the same neutral surfaces; no per-tab tinted themes.
- **Accent:** Meridian blue `#4f8cff`, only for selection, focus and the primary action. Map data keeps its own colours (ports amber, marinas red, protected areas green, science violet), shown on the map and in legends, never as UI chrome.
- **Signature element:** the Landfall card. A port opens on its clearance information, with the official source and the date it was checked, before anything else.
- **The default we refuse:** a different colour theme per tab, and a wall of science sections on a sailor's card.

## References

| Product                   | Take                                                                  | Don't take                    |
| ------------------------- | --------------------------------------------------------------------- | ----------------------------- |
| Windy                     | Full-bleed map; small floating controls; layers in one compact picker | Many overlays on at once      |
| Google Maps (place sheet) | Bottom sheet on phones; title, key facts, then details                | Promoted listings and clutter |
| Navily                    | Sailor-first port information as the main content                     | Social feed noise             |
| Linear                    | Neutral surfaces, one accent, 13px UI text, quiet borders             | Marketing gradients           |

## Rules

- Type: Manrope; 11 / 12 / 13 / 15 / 18 px; weight 500 for UI, 600 for titles; tabular numbers for coordinates and values.
- Spacing scale: 4, 8, 12, 16, 24, 32 px.
- Radius: 6 (controls), 8 (cards, menus), 12 (sheets and panels).
- Text levels: `--m-fg`, `--m-fg-2`, `--m-fg-3`; `--m-fg-4` is decoration only.
- One "not for navigation" banner on the map and one in the entry disclaimer. Panels don't repeat it.
- Unfinished features are hidden from visitors, not shown as placeholders.
- Phones: the map comes first. Lists and place cards open in a bottom sheet.
