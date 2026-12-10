import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PlaceCard from "../PlaceShell";
import PlaceExports from "../PlaceExports";
import { makeT } from "../../i18n";
import { buildCompoundFloodCsv } from "@/lib/compound-flood";
import {
  clearPlaceModuleCsvs,
  placeCsvScope,
  readPlaceModuleCsvs,
  setPlaceModuleCsv,
} from "@/lib/place-module-csv";
import { parseStoredZip } from "@/lib/zip-store";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const placeA = {
  id: "sju",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};
const placeB = {
  id: "rtw",
  type: "port",
  name: "Road Town",
  lat: 18.425766,
  lon: -64.6230914,
  bbox: [-64.6230914, 18.425766, -64.6230914, 18.425766],
  selectionSource: "map",
};

const m1ForA = buildCompoundFloodCsv([
  {
    moduleId: "m1",
    factId: "m1:water-level",
    labelEn: "Water level",
    labelFr: "Niveau",
    value: 0.42,
    unit: "m",
    tag: "measured",
    provenanceEn: "Station 9755371",
    provenanceFr: "Station 9755371",
    uncertainty: null,
    source: { id: "coops", labelEn: "CO-OPS", labelFr: "CO-OPS" },
  },
]);

afterEach(() => {
  cleanup();
  clearPlaceModuleCsvs();
  vi.unstubAllGlobals();
  apiGet.mockReset();
  localStorage.clear();
});

function quietNetwork() {
  apiGet.mockImplementation(async (path) => {
    throw new Error(String(path));
  });
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        }),
    ),
  );
}

function card(place) {
  return (
    <PlaceCard
      key={`${place.type}:${place.id}`}
      place={place}
      preset="pr-usvi"
      lang="en"
      t={makeT("en")}
      onClose={() => undefined}
      month={1}
      onMonth={() => undefined}
    />
  );
}

function exportReadme(place) {
  const OriginalBlob = globalThis.Blob;
  const files = [];
  globalThis.Blob = class RecordingBlob extends OriginalBlob {
    constructor(parts, options) {
      super(parts, options);
      files.push({ parts, type: options?.type ?? "" });
    }
  };
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:place-csv";
  URL.revokeObjectURL = () => undefined;
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = () => undefined;
  try {
    const view = render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
    fireEvent.click(screen.getByTestId("place-csv-zip"));
    view.unmount();
  } finally {
    globalThis.Blob = OriginalBlob;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    HTMLAnchorElement.prototype.click = originalClick;
  }
  const zip = files.find((file) => file.type === "application/zip");
  const parsed = parseStoredZip(zip.parts[0]);
  return {
    names: parsed.entries.map((entry) => entry.path),
    readme: new TextDecoder().decode(
      parsed.entries.find((entry) => entry.path === "README.txt")?.data,
    ),
  };
}

describe("module CSVs are scoped to the open place card", () => {
  it("never exports place A's module report for place B, or for a later visit to A", () => {
    quietNetwork();
    const view = render(card(placeA));
    setPlaceModuleCsv(placeCsvScope(placeA), "m1", m1ForA);
    expect(exportReadme(placeA).readme).toContain("M1: present (compound_flood.csv)");

    view.rerender(card(placeB));
    expect(readPlaceModuleCsvs(placeCsvScope(placeA))).toEqual({});
    const onB = exportReadme(placeB);
    expect(onB.names).toEqual(["README.txt"]);
    expect(onB.readme).toContain("M1: not loaded (open the module, then export again)");
    expect(onB.readme).not.toContain("compound_flood.csv");

    view.rerender(card(placeA));
    setPlaceModuleCsv(placeCsvScope(placeA), "m1", m1ForA);
    view.unmount();
    expect(readPlaceModuleCsvs(placeCsvScope(placeA))).toEqual({});

    render(card(placeA));
    const later = exportReadme(placeA);
    expect(later.names).toEqual(["README.txt"]);
    expect(later.readme).toContain("M1: not loaded (open the module, then export again)");
  });

  it("drops the previous place when the same card is given a new place", () => {
    quietNetwork();
    const props = { preset: "pr-usvi", lang: "en", t: makeT("en"), month: 1 };
    const view = render(<PlaceCard place={placeA} {...props} />);
    setPlaceModuleCsv(placeCsvScope(placeA), "m1", m1ForA);
    setPlaceModuleCsv(placeCsvScope(placeB), "m8", null);
    view.rerender(<PlaceCard place={placeB} {...props} />);
    expect(readPlaceModuleCsvs(placeCsvScope(placeA))).toEqual({});
    expect(readPlaceModuleCsvs(placeCsvScope(placeB))).toEqual({ m8: null });
  });
});
