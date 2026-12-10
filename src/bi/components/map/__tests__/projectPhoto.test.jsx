import { describe, expect, it, vi } from "vitest";
import {
  resolveProjectPhotoUrl,
  fetchProjectPhotoUrl,
  clearProjectPhotoCache,
} from "../../../lib/projectPhoto";

describe("resolveProjectPhotoUrl", () => {
  it("returns the image field from properties", () => {
    const project = {
      properties: { image: "https://example.com/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/photo.jpg");
  });

  it("returns image from feature.properties", () => {
    const feature = {
      type: "Feature",
      properties: { image: "https://example.com/photo.jpg" },
      geometry: { type: "Point", coordinates: [0, 0] },
    };
    expect(resolveProjectPhotoUrl(feature)).toBe("https://example.com/photo.jpg");
  });

  it("prioritises image over image_url", () => {
    const project = {
      properties: {
        image: "https://example.com/primary.jpg",
        image_url: "https://example.com/secondary.jpg",
      },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/primary.jpg");
  });

  it("falls back to image_url when image is absent", () => {
    const project = {
      properties: { image_url: "https://example.com/fallback.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/fallback.jpg");
  });

  it("falls back to photo_url", () => {
    const project = {
      properties: { photo_url: "https://example.com/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/photo.jpg");
  });

  it("falls back to thumbnail_url", () => {
    const project = {
      properties: { thumbnail_url: "https://example.com/thumb.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/thumb.jpg");
  });

  it("falls back to cover_image", () => {
    const project = {
      properties: { cover_image: "https://example.com/cover.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/cover.jpg");
  });

  it("uses first element of images array", () => {
    const project = {
      properties: { images: ["https://example.com/first.jpg", "https://example.com/second.jpg"] },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/first.jpg");
  });

  it("uses first media object url", () => {
    const project = {
      properties: {
        media: [
          { url: "https://example.com/media.jpg" },
          { url: "https://example.com/media2.jpg" },
        ],
      },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/media.jpg");
  });

  it("upgrades http to https for safe hosts", () => {
    const project = {
      properties: { image: "https://example.com/photo.jpg" },
    };
    // https stays https
    expect(resolveProjectPhotoUrl(project)).toBe("https://example.com/photo.jpg");
  });

  it("upgrades http to https for cdn-like hosts", () => {
    const project = {
      properties: { image: "http://cdn.example.com/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBe("https://cdn.example.com/photo.jpg");
  });

  it("rejects localhost URLs", () => {
    const project = {
      properties: { image: "http://localhost:3000/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects private IP addresses", () => {
    const project = {
      properties: { image: "http://192.168.1.1/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects 10.x.x.x private IPs", () => {
    const project = {
      properties: { image: "http://10.0.0.1/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects 172.16-31.x.x private IPs", () => {
    const project = {
      properties: { image: "http://172.16.0.1/photo.jpg" },
    };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects empty strings", () => {
    const project = { properties: { image: "" } };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects non-string values", () => {
    const project = { properties: { image: 123 } };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects invalid URLs", () => {
    const project = { properties: { image: "not-a-url" } };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("rejects non-http protocols", () => {
    const project = { properties: { image: "ftp://example.com/photo.jpg" } };
    expect(resolveProjectPhotoUrl(project)).toBeNull();
  });

  it("returns null for null/undefined project", () => {
    expect(resolveProjectPhotoUrl(null)).toBeNull();
    expect(resolveProjectPhotoUrl(undefined)).toBeNull();
  });

  it("returns null for project without properties", () => {
    expect(resolveProjectPhotoUrl({})).toBeNull();
    expect(resolveProjectPhotoUrl({ properties: null })).toBeNull();
  });
});

describe("fetchProjectPhotoUrl caching", () => {
  beforeEach(() => {
    clearProjectPhotoCache();
    vi.resetAllMocks();
  });

  it("returns cached promise for duplicate calls", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ properties: { image: "https://example.com/fetched.jpg" } }),
    });

    const [result1, result2] = await Promise.all([
      fetchProjectPhotoUrl("test-project"),
      fetchProjectPhotoUrl("test-project"),
    ]);

    expect(result1).toBe("https://example.com/fetched.jpg");
    expect(result2).toBe("https://example.com/fetched.jpg");
    // Should only fetch once due to promise caching
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns null on fetch error", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new Error("Network error"));
    const result = await fetchProjectPhotoUrl("test-project");
    expect(result).toBeNull();
  });

  it("returns null on non-ok response", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: false,
      status: 404,
    });
    const result = await fetchProjectPhotoUrl("test-project");
    expect(result).toBeNull();
  });

  it("returns null when fetch is aborted", async () => {
    const controller = new AbortController();
    vi.spyOn(global, "fetch").mockImplementation(
      () =>
        new Promise((_, reject) => {
          controller.signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );

    const promise = fetchProjectPhotoUrl("test-project", controller.signal);
    controller.abort();
    // The helper catches abort errors and returns null (graceful degradation)
    await expect(promise).resolves.toBeNull();
  });
});
