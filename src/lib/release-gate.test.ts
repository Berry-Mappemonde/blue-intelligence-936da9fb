import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Route as IndexRoute } from "@/routes/index";
import { OG_IMAGE_PATH, SITE_ORIGIN } from "./site-config";
import { infoHead } from "./site-pages";
import { AI_BRIEF_MODEL_ID, AI_GATEWAY_URL } from "./ai-brief";
import { FULL_CATALOGUE_COUNT } from "./site-pages";
import { MATLAB_ONLINE_URL, demoMatlabScript, matlabScriptIsRelayOnly } from "./matlab-export";
import { CATALOGUE_TIMEOUT_MS } from "./bi-relay-policy";
import { loadProjectCatalogue } from "../bi/lib/projectCatalogue.js";
import { auditRepository, blockingFindings } from "./release-gate-audit";

function pngSize(bytes: Buffer) {
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("release assets and hygiene", () => {
  it("audits tracked files, MATLAB, naming, and the client bundle when it exists", () => {
    const findings = auditRepository();
    const blocks = blockingFindings(findings);
    expect(blocks, JSON.stringify(blocks, null, 2)).toEqual([]);
    const codes = findings.map((finding) => finding.code);
    expect(codes).toContain("licence");
    expect(findings.find((finding) => finding.code === "history-dotenv")?.detail).toContain(
      "does not rewrite history",
    );
    expect(JSON.stringify(findings)).not.toMatch(/sb_publishable_[A-Za-z0-9_-]+/);
    expect(matlabScriptIsRelayOnly(readFileSync("matlab/blue_intelligence_demo.m", "utf8"))).toBe(
      true,
    );
    expect(matlabScriptIsRelayOnly(demoMatlabScript())).toBe(true);
  });

  it("wires the 16:9 card into Open Graph and Twitter metadata", () => {
    const bytes = readFileSync("public/og-blue-intelligence.png");
    const { width, height } = pngSize(bytes);
    expect(width / height).toBeCloseTo(16 / 9, 5);
    expect(width).toBe(1600);
    expect(height).toBe(900);
    expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
    const home = JSON.stringify(IndexRoute.options.head?.({} as never));
    const about = JSON.stringify(infoHead("about"));
    for (const blob of [home, about]) {
      expect(blob).toContain(`${SITE_ORIGIN}${OG_IMAGE_PATH}`);
      expect(blob).toContain("summary_large_image");
      expect(blob).toContain("1600");
      expect(blob).toContain("900");
    }
  });

  it("keeps the judge-facing README, citation, and submission description exact", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme.startsWith("# Blue Intelligence")).toBe(true);
    expect(readme).toContain(MATLAB_ONLINE_URL);
    expect(readme).toContain("https://lovable.blueintelligence.online");
    expect(readme).toContain("public/og-blue-intelligence.png");
    expect(readme).toContain("https://ai.gateway.lovable.dev/v1/chat/completions");
    expect(readme).toContain(AI_BRIEF_MODEL_ID);
    expect(readme).toContain("LOVABLE_API_KEY");
    expect(readme).toContain("USGS");
    expect(readme).toContain("EarthScope");
    expect(readme).toContain("CUAHSI HydroShare");
    expect(readme).toContain("FloodNet");
    expect(readme).toContain("CARE");
    expect(readme).toContain("SciX");
    expect(readme).toContain("EMODnet");
    expect(readme).toContain("on_land");
    expect(readme).toContain("1994–2020");
    expect(readme).toContain("1993–2019");
    expect(readme).toContain("1993–2016");
    expect(readme).toContain("1980");
    expect(readme).toContain(String(FULL_CATALOGUE_COUNT));
    expect(readme).toContain("npm test");
    expect(readme).toContain("npm run build");
    expect(readme).toContain("LICENSE");
    expect(readme).toContain("CITATION.cff");
    expect(readme).not.toContain("Maritime " + "OSINT Swarm");
    expect(readme).not.toContain("Swarm " + "Intelligence Hub");

    const citation = readFileSync("CITATION.cff", "utf8");
    expect(citation).toContain("cff-version: 1.2.0");
    expect(citation).toContain("title: Blue Intelligence");
    expect(citation).toContain("given-names: Clément");
    expect(citation).toContain("family-names: Filisetti");
    expect(citation).toContain("affiliation: Association Berry-Mappemonde");
    expect(citation).toContain("license: MIT");
    expect(citation).toContain(
      "repository-code: https://github.com/Berry-Mappemonde/blue-intelligence-936da9fb",
    );
    expect(citation).toContain("url: https://lovable.blueintelligence.online");

    const description = readFileSync("docs/agu26-submission-description.md", "utf8").replace(
      /\n$/,
      "",
    );
    const characters = [...description].length;
    expect(characters, `AGU26 description is ${characters} characters`).toBeLessThanOrEqual(1000);
    expect(characters).toBeGreaterThan(400);
    expect(description).toContain("Blue Intelligence");
    expect(description).toContain("Landfall Ledger");
    expect(description).toContain("Association Berry-Mappemonde");
    expect(description).toContain("https://berrymappemonde.org");
    expect(description).toContain("Zero-invented-data");
    expect(description).toContain("13 science modules");
    expect(description).toContain("M1–M12");
    expect(description).toContain("5 views");
    expect(description).toContain("Captain v2");
    expect(description).toContain("16-stop Expedition");
    expect(description).toContain("Shore Watchroom");
    expect(description).toContain("Story Mode");
    expect(description).toContain("Port Call (CBP)");
    expect(description).toContain("toolbox-free MATLAB Online (.m)");
    expect(description).toContain("Jupyter (.ipynb)");
    expect(description).toContain("CSV");
    expect(description).toContain("FAIR ZIP");
    expect(description).toContain("https://lovable.blueintelligence.online/methods");
    expect(description).toContain("Not for navigation");
    expect(description).toContain("Fail-closed AI brief");
    expect(description).not.toContain("Clément Filisetti");
  });

  it("gives the full catalogue a 60 second client timeout", async () => {
    const get = vi.fn(async (path: string) => ({
      data:
        path === "/projects"
          ? { type: "FeatureCollection", features: [] }
          : { total: FULL_CATALOGUE_COUNT, funders: [] },
    }));
    await loadProjectCatalogue({ get });
    expect(get).toHaveBeenCalledWith("/projects", { timeout: CATALOGUE_TIMEOUT_MS });
    expect(CATALOGUE_TIMEOUT_MS).toBe(60_000);
  });
});
