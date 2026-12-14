import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { useSource } from "./sourceLoad";

function Probe({ id }) {
  const [state] = useSource(`probe:${id}`, (_signal, show) => {
    show({ status: "ok", data: { id } });
  });
  if (state.status === "loading" || state.data == null) return <p>Loading...</p>;
  return <p>{state.data.id}</p>;
}

it("does not return to Loading when a cached source remounts", () => {
  const first = render(<Probe id="road-town" />);
  expect(screen.getByText("road-town")).toBeTruthy();
  first.unmount();
  render(<Probe id="road-town" />);
  expect(screen.queryByText("Loading...")).toBeNull();
  expect(screen.getByText("road-town")).toBeTruthy();
});
