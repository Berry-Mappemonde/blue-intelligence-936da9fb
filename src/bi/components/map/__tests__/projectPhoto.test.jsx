import { describe, expect, it } from "vitest";
import { resolveProjectPhotoUrl, safeHttpUrl } from "../../../lib/projectPhoto";

describe("resolveProjectPhotoUrl", () => {
  it("reads the image field from a feature or its properties", () => {
    const properties = { image: "https://example.com/photo.jpg" };
    expect(resolveProjectPhotoUrl({ type: "Feature", properties })).toBe(
      "https://example.com/photo.jpg",
    );
    expect(resolveProjectPhotoUrl(properties)).toBe("https://example.com/photo.jpg");
  });

  it("keeps http URLs as http", () => {
    expect(resolveProjectPhotoUrl({ properties: { image: "http://cdn.example.com/p.jpg" } })).toBe(
      "http://cdn.example.com/p.jpg",
    );
  });

  it("trims whitespace around the URL", () => {
    expect(resolveProjectPhotoUrl({ properties: { image: "  https://example.com/p.jpg " } })).toBe(
      "https://example.com/p.jpg",
    );
  });

  it("reads only the published image field", () => {
    for (const field of ["image_url", "photo_url", "thumbnail_url", "cover_image"]) {
      expect(resolveProjectPhotoUrl({ properties: { [field]: "https://example.com/a.jpg" } })).toBe(
        null,
      );
    }
    expect(resolveProjectPhotoUrl({ properties: { images: ["https://example.com/a.jpg"] } })).toBe(
      null,
    );
  });

  it.each([
    "",
    "   ",
    123,
    null,
    "not-a-url",
    "ftp://example.com/a.jpg",
    "javascript:alert(1)",
    "data:image/png;base64,AA==",
  ])("returns null for %s", (image) => {
    expect(resolveProjectPhotoUrl({ properties: { image } })).toBeNull();
  });

  it("returns null without a record", () => {
    expect(resolveProjectPhotoUrl(null)).toBeNull();
    expect(resolveProjectPhotoUrl(undefined)).toBeNull();
    expect(resolveProjectPhotoUrl({})).toBeNull();
    expect(resolveProjectPhotoUrl({ properties: null })).toBeNull();
  });
});

describe("safeHttpUrl", () => {
  it("percent-encodes quotes and angle brackets", () => {
    const out = safeHttpUrl('https://example.com/a"<b>.jpg');
    expect(out).not.toMatch(/["<>]/);
  });
});
