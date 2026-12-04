import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import MarinasPanel from "../MarinasPanel";

const t = makeT("en");
const marinas = { type: "FeatureCollection", features: [] };

describe("Marinas sidebar", () => {
  it("shows a loading indicator before displaying a confirmed empty snapshot", () => {
    const { rerender } = render(<MarinasPanel t={t} marinas={marinas} isLoading />);
    expect(screen.getByRole("status")).toHaveTextContent(t("marinaLoading"));
    expect(screen.queryByTestId("marinas-count")).toBeNull();
    expect(screen.queryByText(t("marinasEmpty"))).toBeNull();

    rerender(<MarinasPanel t={t} marinas={marinas} />);
    expect(screen.getByText(t("marinasEmpty"))).toBeInTheDocument();
    expect(screen.getByTestId("marinas-count")).toHaveTextContent("0 marinas");
  });

  it("shows unavailable and Retry without claiming the snapshot is empty", () => {
    const onRefresh = vi.fn();
    render(<MarinasPanel t={t} marinas={marinas} error onRefresh={onRefresh} />);
    expect(screen.getByText(t("marinaError"))).toBeInTheDocument();
    expect(screen.queryByText(t("marinasEmpty"))).toBeNull();
    expect(screen.queryByTestId("marinas-count")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("retry") }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });
});
