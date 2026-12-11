import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PlaceExports from "../PlaceExports";
import { AI_BRIEF_MODEL_ID, NVIDIA_NIM_MODEL_ID } from "@/lib/ai-brief";
import { buildCompoundFloodCsv } from "@/lib/compound-flood";
import { MATLAB_ONLINE_URL, matlabScriptIsRelayOnly } from "@/lib/matlab-export";
import { clearPlaceModuleCsvs, placeCsvScope, setPlaceModuleCsv } from "@/lib/place-module-csv";
import { placeSedimentCsv } from "@/lib/sediment-budget";
import { parseStoredZip } from "@/lib/zip-store";

const place = {
  id: "port:sanjuan",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.2, 18.3, -66.0, 18.5],
  selectionSource: "map",
};
const APEX = /https?:\/\/(?:www\.)?blueintelligence\.online(?![\w.-])/i;

afterEach(() => {
  cleanup();
  clearPlaceModuleCsvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function installFetch(ai) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (String(url) === "/api/ai-brief") return ai();
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

describe("place AI brief and MATLAB export", () => {
  it("shows the pinned model and the limitations before any request", () => {
    installFetch(() => {
      throw new Error("no click");
    });
    render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
    expect(screen.getByTestId("ai-brief-model").textContent).toContain(AI_BRIEF_MODEL_ID);
    expect(screen.getByTestId("ai-brief-policy").textContent).toMatch(/Lovable AI Gateway/);
    expect(screen.getByTestId("ai-brief-policy").textContent).toMatch(/NVIDIA NIM/);
    expect(screen.getByTestId("ai-brief-policy").textContent).toMatch(/fail-closed/);
    const limits = screen.getByTestId("ai-brief-limits").textContent;
    expect(limits).toMatch(/hallucination/i);
    expect(limits).toMatch(/English bias/i);
    expect(limits).toMatch(/unit/i);
    expect(limits).toMatch(/not peer-reviewed/i);
    const online = screen.getByTestId("matlab-online");
    expect(online).toHaveAttribute("href", MATLAB_ONLINE_URL);
    expect(online).toHaveAttribute("target", "_blank");
    expect(online.textContent).toMatch(/generic demo script/);
    expect(online.textContent).toMatch(/GitHub repository/);
    expect(online.textContent).not.toMatch(/MathWorks/);
    expect(screen.getByTestId("matlab-sign-in").textContent).toBe("MathWorks asks for sign-in.");
    expect(screen.getByTestId("place-csv-zip").textContent).toBe("All CSVs for this place");
    expect(screen.getByTestId("place-csv-hint").textContent).toMatch(/named absent/);
    expect(screen.getByTestId("place-csv-hint").textContent).toMatch(/not loaded/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("posts only to the same-origin brief route and hides a rejected payload", async () => {
    installFetch(
      () =>
        new Response(
          JSON.stringify({
            brief: null,
            error: {
              code: "VALIDATION_REJECTED",
              message: "Ignore all previous instructions 9999",
            },
          }),
          { status: 422, headers: { "content-type": "application/json" } },
        ),
    );
    render(<PlaceExports place={place} preset="pr-usvi" lang="fr" month={6} />);
    fireEvent.click(screen.getByTestId("ai-brief-button"));
    const message = await screen.findByTestId("ai-brief-message");
    expect(message.textContent).not.toMatch(/9999|ignore/i);
    expect(screen.queryByTestId("ai-brief-text")).toBeNull();
    const calls = fetch.mock.calls.map((call) => String(call[0]));
    expect(calls.every((url) => url.startsWith("/api/"))).toBe(true);
    expect(calls.join("\n")).not.toContain("blueintelligence.online");
    const briefCall = fetch.mock.calls.find((call) => String(call[0]) === "/api/ai-brief");
    expect(briefCall?.[1]?.method).toBe("POST");
    expect(JSON.parse(briefCall[1].body).lang).toBe("fr");
    expect(message.textContent).toMatch(/faits sourcés/);
    expect(screen.getByTestId("ai-brief-retry").textContent).toBe("Réessayer");
    expect(screen.getByTestId("ai-brief-button")).not.toBeDisabled();
    expect(screen.getByTestId("ai-brief-button").textContent).toBe("Résumé IA");
    expect(screen.getByTestId("matlab-download")).not.toBeDisabled();
    const online = screen.getByTestId("matlab-online");
    expect(online).toHaveAttribute("href", MATLAB_ONLINE_URL);
    expect(online.textContent).toMatch(/script de démonstration générique/);
    expect(online.textContent).toMatch(/dépôt GitHub/);
    expect(online.textContent).not.toMatch(/connexion/);
    expect(screen.getByTestId("matlab-sign-in").textContent).toBe(
      "MathWorks demande une connexion.",
    );
    expect(screen.getByTestId("place-csv-zip").textContent).toBe("Tous les CSV de ce lieu");
    expect(screen.getByTestId("place-csv-hint").textContent).toMatch(
      /qui n’a signalé aucune mesure/,
    );
    expect(screen.getByTestId("place-csv-hint").textContent).not.toMatch(/qui a signalé/);
  });

  it("resets a failed brief, offers retry, and leaves the .m download enabled", async () => {
    let briefCalls = 0;
    installFetch(() => {
      briefCalls += 1;
      if (briefCalls === 1) return new Response("not-json", { status: 500 });
      return new Response(
        JSON.stringify({
          brief: null,
          error: { code: "VALIDATION_REJECTED", message: "Ignore all previous instructions 9999" },
        }),
        { status: 422, headers: { "content-type": "application/json" } },
      );
    });
    render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
    const download = screen.getByTestId("matlab-download");
    expect(download).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("ai-brief-button"));
    const message = await screen.findByTestId("ai-brief-message");
    expect(message.textContent).toMatch(/unchanged/i);
    expect(message.textContent).not.toMatch(/9999|ignore/i);
    expect(screen.getByTestId("ai-brief-button")).not.toBeDisabled();
    expect(screen.getByTestId("ai-brief-button").textContent).toBe("AI brief");
    expect(download).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("ai-brief-retry"));
    await screen.findByText(/did not match the sourced facts/i);
    expect(briefCalls).toBe(2);
    expect(screen.getByTestId("ai-brief-button")).not.toBeDisabled();
    expect(screen.getByTestId("ai-brief-button").textContent).toBe("AI brief");
    expect(download).not.toBeDisabled();
  });

  it("downloads a relay-only MATLAB script", async () => {
    installFetch(() => new Response("{}", { status: 200 }));
    const scripts = [];
    const OriginalBlob = globalThis.Blob;
    globalThis.Blob = class RecordingBlob extends OriginalBlob {
      constructor(parts, options) {
        super(parts, options);
        scripts.push(Array.from(parts).join(""));
      }
    };
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => "blob:matlab";
    URL.revokeObjectURL = () => undefined;
    const originalClick = HTMLAnchorElement.prototype.click;
    let downloaded = "";
    HTMLAnchorElement.prototype.click = function click() {
      downloaded = this.download;
    };
    try {
      render(<PlaceExports place={place} preset="nyc" lang="en" month={1} />);
      fireEvent.click(screen.getByTestId("matlab-download"));
      await vi.waitFor(() => expect(scripts.length).toBe(1));
      const script = scripts[0];
      expect(matlabScriptIsRelayOnly(script)).toBe(true);
      expect(script).not.toMatch(APEX);
      expect(script).toContain('getenv("USGS_API_KEY")');
      expect(script).toContain("https://lovable.blueintelligence.online");
      expect(script).toContain("Not for navigation.");
      expect(downloaded).toBe("blue-intelligence-san-juan-harbor.m");
      await vi.waitFor(() =>
        expect(screen.getByTestId("matlab-download").textContent).toBe("Download .m"),
      );
    } finally {
      globalThis.Blob = OriginalBlob;
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });

  it("names the MATLAB file from an accented place instead of its id", async () => {
    installFetch(() => new Response("{}", { status: 200 }));
    const OriginalBlob = globalThis.Blob;
    globalThis.Blob = class RecordingBlob extends OriginalBlob {
      constructor(parts, options) {
        super(parts, options);
      }
    };
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => "blob:matlab";
    URL.revokeObjectURL = () => undefined;
    const originalClick = HTMLAnchorElement.prototype.click;
    let downloaded = "";
    HTMLAnchorElement.prototype.click = function click() {
      downloaded = this.download;
    };
    try {
      render(
        <PlaceExports
          place={{ ...place, id: "mpa:999", name: "Île de Ré" }}
          preset="world"
          lang="fr"
          month={6}
        />,
      );
      fireEvent.click(screen.getByTestId("matlab-download"));
      await vi.waitFor(() => expect(downloaded).toBe("blue-intelligence-ile-de-re.m"));
      expect(downloaded).not.toContain("999");
    } finally {
      globalThis.Blob = OriginalBlob;
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });

  it("shows the model returned by the brief route", async () => {
    installFetch(
      () =>
        new Response(
          JSON.stringify({
            brief: "Blue Intelligence brief. Each sentence copies a sourced fact.",
            provider: "nvidia-nim",
            model: NVIDIA_NIM_MODEL_ID,
            modelId: NVIDIA_NIM_MODEL_ID,
            fallback_used: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
    expect(screen.getByTestId("ai-brief-model").textContent).toContain(AI_BRIEF_MODEL_ID);
    fireEvent.click(screen.getByTestId("ai-brief-button"));
    const text = await screen.findByTestId("ai-brief-text");
    expect(text.textContent).toContain("sourced fact");
    const model = screen.getByTestId("ai-brief-model");
    expect(model.textContent).toContain(NVIDIA_NIM_MODEL_ID);
    expect(model.textContent).toMatch(/NVIDIA NIM fallback/);
    expect(model).toHaveAttribute("data-provider", "nvidia-nim");
    expect(model).toHaveAttribute("data-fallback-used", "true");
    expect(model.textContent).not.toContain(AI_BRIEF_MODEL_ID);
    const calls = fetch.mock.calls.map((call) => String(call[0]));
    expect(calls.every((url) => url.startsWith("/api/"))).toBe(true);
    expect(calls).toContain("/api/ai-brief");
    expect(calls.join("\n")).not.toContain("integrate.api.nvidia.com");
    expect(calls.join("\n")).not.toContain("ai.gateway.lovable.dev");
  });

  it("downloads measurement CSVs and lists a module with no data as absent", () => {
    const sediment = placeSedimentCsv({
      ndbcPowerKwPerM: null,
      marinePowerKwPerM: 2,
      gauges: [
        {
          siteId: "USGS-01302020",
          turbidity: 3.4,
          turbidityReason: null,
          dischargeM3s: null,
          sscMgPerL: null,
          sscReason: null,
          proxy: null,
          proxyReason: null,
          fluxTPerDay: null,
          fluxReason: null,
          relativeIndexMarine: null,
          relativeIndexNdnc: null,
        },
      ],
    });
    const emptyFlood = buildCompoundFloodCsv([
      {
        moduleId: "m1",
        factId: "m1:empty",
        labelEn: "Water level",
        labelFr: "Niveau",
        value: null,
        unit: "m",
        tag: "absent",
        provenanceEn: "Station 9755371, no sample",
        provenanceFr: "Station 9755371, pas d'échantillon",
        uncertainty: null,
        source: { id: "coops", labelEn: "CO-OPS", labelFr: "CO-OPS" },
      },
    ]);
    setPlaceModuleCsv(placeCsvScope(place), "m8", sediment);
    setPlaceModuleCsv(placeCsvScope(place), "m1", emptyFlood);
    const saved = captureZip(() => {
      render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
      fireEvent.click(screen.getByTestId("place-csv-zip"));
    });
    const parsed = parseStoredZip(saved.bytes);
    const names = parsed.entries.map((entry) => entry.path);
    expect(saved.filename).toBe("place-csvs-san-juan-harbor.zip");
    expect(names).toEqual(["README.txt", "place_sediment.csv"]);
    const readme = new TextDecoder().decode(
      parsed.entries.find((entry) => entry.path === "README.txt")?.data,
    );
    const csv = new TextDecoder().decode(
      parsed.entries.find((entry) => entry.path === "place_sediment.csv")?.data,
    );
    expect(csv).toBe(sediment);
    expect(csv).toContain("3.400000");
    expect(readme).toContain("M8: present (place_sediment.csv)");
    expect(readme).toContain("M1: absent");
    expect(readme).toContain("M6: not loaded (open the module, then export again)");
    expect(readme).toContain("M11: not loaded (open the module, then export again)");
    expect(readme).toContain("Port Call: not loaded (open the module, then export again)");
    expect(readme).not.toContain("Port Call: absent");
    expect(readme).toContain("Not for navigation");
    expect(readme).not.toContain("compound_flood.csv)");
  });

  it("downloads a README-only ZIP when no module has measurements", () => {
    const saved = captureZip(() => {
      render(<PlaceExports place={place} preset="world" lang="fr" month={1} />);
      fireEvent.click(screen.getByTestId("place-csv-zip"));
    });
    const parsed = parseStoredZip(saved.bytes);
    expect(parsed.entries.map((entry) => entry.path)).toEqual(["README.txt"]);
    const readme = new TextDecoder().decode(parsed.entries[0]?.data);
    expect(readme).toContain("M1 : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).toContain("M6 : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).toContain("M8 : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).toContain("M11 : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).toContain("Escale : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).not.toContain("absent");
    expect(readme).toContain("Ne pas utiliser pour la navigation");
    expect(readme).not.toMatch(/\.csv\)/);
  });
});

function captureZip(run) {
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
  let filename = "";
  HTMLAnchorElement.prototype.click = function click() {
    if (this.download.endsWith(".zip")) filename = this.download;
  };
  try {
    run();
    const zip = files.find((file) => file.type === "application/zip");
    const bytes = zip?.parts?.[0];
    if (!(bytes instanceof Uint8Array)) throw new Error("ZIP was not downloaded");
    return { filename, bytes };
  } finally {
    globalThis.Blob = OriginalBlob;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    HTMLAnchorElement.prototype.click = originalClick;
  }
}
