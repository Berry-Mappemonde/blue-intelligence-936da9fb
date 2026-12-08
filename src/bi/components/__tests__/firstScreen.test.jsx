import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PortPlaceList } from "../PlaceShell";
import { PLACE_STRINGS, featuredPorts } from "../placeShellShared";

const port = (id, name) => ({ type: "Feature", properties: { id, name }, geometry: null });
const data = (features) => ({ type: "FeatureCollection", features, snapshot: null });

describe("first screen", () => {
  it("finds the demo ports by name and skips missing ones", () => {
    const rt = port("a", "Road Town Jetty / Port of Road Town");
    const pz = port("b", "Port Zante Marina");
    expect(featuredPorts([pz, port("c", "Aarhus Havn"), rt]).map((f) => f.label)).toEqual([
      "Road Town",
      "Port Zante",
    ]);
    expect(featuredPorts([port("d", "Port Townsend"), port("e", "Broad Town")])).toEqual([]);
  });

  it("shows the tagline and selects a demo port on click", () => {
    const onSelect = vi.fn();
    const rt = port("a", "Road Town Jetty / Port of Road Town");
    render(
      <PortPlaceList
        data={data([rt, port("c", "Aarhus Havn")])}
        status="ok"
        onSelect={onSelect}
        lang="en"
      />,
    );
    expect(screen.getByTestId("ports-tagline").textContent).toBe(PLACE_STRINGS.en.portsTagline);
    fireEvent.click(screen.getByRole("button", { name: "Road Town" }));
    expect(onSelect).toHaveBeenCalledWith(rt);
    expect(screen.queryByRole("button", { name: "Port Zante" })).toBeNull();
  });

  it("hides the start-here line while the list is not ready", () => {
    render(
      <PortPlaceList
        data={data([port("a", "Road Town Jetty")])}
        status="loading"
        onSelect={() => {}}
        lang="fr"
      />,
    );
    expect(screen.getByTestId("ports-tagline").textContent).toBe(PLACE_STRINGS.fr.portsTagline);
    expect(screen.queryByText(PLACE_STRINGS.fr.startHere)).toBeNull();
  });
});
