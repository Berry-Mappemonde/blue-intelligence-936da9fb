import { describe, expect, it } from "vitest";
import { SITE_ORIGIN, siteOriginFor } from "./site-config";

describe("dedicated site identity", () => {
  it("production uses the dedicated subdomain", () =>
    expect(SITE_ORIGIN).toBe("https://lovable.blueintelligence.online"));
  it("preview identity follows its own lovable.app host", () =>
    expect(siteOriginFor("https://id-preview--example.lovable.app/")).toBe(
      "https://id-preview--example.lovable.app",
    ));
  it("local preview uses validated forwarded host", () =>
    expect(siteOriginFor("http://localhost:8080", "id-preview--example.lovable.app")).toBe(
      "https://id-preview--example.lovable.app",
    ));
  it("upstream and untrusted host never become the site origin", () => {
    expect(siteOriginFor("https://blueintelligence.online")).toBe(SITE_ORIGIN);
    expect(siteOriginFor("http://localhost:8080", "other.test")).toBe(SITE_ORIGIN);
  });
});
