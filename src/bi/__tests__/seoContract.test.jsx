import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Route as RootRoute } from "@/routes/__root";
import { Route as IndexRoute } from "@/routes/index";

// SEO contract of blueintelligence.online, now carried by the route head()
// instead of the CRA index.html: brand, Google verification, canonical and
// the JSON-LD graph must stay in place, and the static robots/sitemap files
// must keep pointing at the production domain.
const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "..", "..", "..", "public");

const headOf = (route) => route.options.head({});
const metaOf = (route) => headOf(route).meta || [];
const linksOf = (route) => headOf(route).links || [];
const scriptsOf = (route) => headOf(route).scripts || [];

describe("contrat SEO blueintelligence.online", () => {
  it("racine : marque, vérification Google, canonical, JSON-LD", () => {
    const meta = metaOf(RootRoute);
    const text = JSON.stringify(meta);
    expect(text).toContain("Blue Intelligence by Berry-Mappemonde");
    expect(meta).toContainEqual({
      name: "google-site-verification",
      content: "5QUxdIp_P9JBi-wgFUnp_1efTPnnVDYKQhIp6kTMyeA",
    });
    expect(linksOf(RootRoute)).toContainEqual({
      rel: "canonical",
      href: "https://www.blueintelligence.online/",
    });

    const ld = scriptsOf(RootRoute).find((s) => s.type === "application/ld+json");
    expect(ld).toBeDefined();
    const graph = JSON.parse(ld.children);
    const types = (graph["@graph"] || []).map((n) => n["@type"]);
    expect(types).toEqual(expect.arrayContaining(["NGO", "WebApplication"]));
    const app = (graph["@graph"] || []).find((n) => n["@type"] === "WebApplication");
    expect(app.alternateName).toBeDefined();
    const org = (graph["@graph"] || []).find((n) => n["@type"] === "NGO");
    expect(org.sameAs).toContain("https://lablab.ai/u/@Berry-Mappemonde");
    expect(JSON.stringify(graph)).not.toContain("VideoObject");
  });

  it("page d'accueil : titre, description et partage", () => {
    const text = JSON.stringify(metaOf(IndexRoute));
    expect(text).toContain("Blue Intelligence by Berry-Mappemonde");
    expect(text).toContain("OSINT");
    expect(text).toContain("og:title");
    expect(text).toContain("og:description");
  });

  it("robots.txt et sitemap.xml statiques", () => {
    expect(fs.existsSync(path.join(publicDir, "robots.txt"))).toBe(true);
    expect(fs.existsSync(path.join(publicDir, "sitemap.xml"))).toBe(true);
    const robots = fs.readFileSync(path.join(publicDir, "robots.txt"), "utf8");
    expect(robots).toMatch(/www\.blueintelligence\.online\/sitemap\.xml/);
    const sitemap = fs.readFileSync(path.join(publicDir, "sitemap.xml"), "utf8");
    expect(sitemap).toMatch(/<loc>https:\/\/www\.blueintelligence\.online\/<\/loc>/);
  });
});
