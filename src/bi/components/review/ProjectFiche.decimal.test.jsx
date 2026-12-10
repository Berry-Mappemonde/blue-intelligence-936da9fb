import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProjectFiche from "./ProjectFiche";

afterEach(() => cleanup());

describe("Project site coordinates", () => {
  it("keeps a full keyboard so a west longitude can be typed, and reads a comma on blur", async () => {
    const onChoice = vi.fn();
    render(
      <ProjectFiche
        t={(key) => key}
        fiche={{
          title: "Site",
          sites: [{ site_id: "s1", name: "Road Town", lat: 18.42, lon: -64.62 }],
        }}
        choices={{}}
        onChoice={onChoice}
      />,
    );
    const lat = screen.getByTestId("review-project-site-lat-s1");
    const lon = screen.getByTestId("review-project-site-lon-s1");
    expect(lat).toHaveAttribute("inputMode", "text");
    expect(lon).toHaveAttribute("inputMode", "text");
    expect(lat).not.toHaveAttribute("type", "number");
    expect(lon).not.toHaveAttribute("type", "number");

    const user = userEvent.setup({ delay: null });
    await user.clear(lon);
    await user.type(lon, "-64,62");
    expect(lon).toHaveValue("-64,62");
    await user.tab();
    expect(onChoice).toHaveBeenCalledWith(
      expect.objectContaining({ target: "gps_edit", lat: 18.42, lon: -64.62 }),
    );
  });
});
