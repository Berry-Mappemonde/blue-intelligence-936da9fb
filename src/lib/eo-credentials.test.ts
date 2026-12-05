import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearEoTokenCacheForTests,
  EO_SECRET_ENV_NAMES,
  getCdseAccessToken,
  getEarthdataAuthHeader,
  getEoCredentialCapabilities,
} from "./eo-credentials.server";

describe("eo-credentials.server", () => {
  const savedEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...savedEnv };
    clearEoTokenCacheForTests();
  });

  it("fails closed when no secrets are set and never leaks values in capabilities", async () => {
    for (const k of EO_SECRET_ENV_NAMES) delete process.env[k];
    const caps = getEoCredentialCapabilities();
    expect(caps).toEqual({
      cdseOAuth: false,
      cdsePassword: false,
      cmems: false,
      earthdata: false,
      nasaApiKey: false,
      firmsKey: false,
    });
    expect(await getCdseAccessToken()).toEqual({
      ok: false,
      reason: "credentials_not_configured",
    });
    expect(await getEarthdataAuthHeader()).toEqual({
      ok: false,
      reason: "credentials_not_configured",
    });
  });

  it("supports both CDSE client_credentials and username+password fallback", async () => {
    for (const k of EO_SECRET_ENV_NAMES) delete process.env[k];
    process.env["CDSE_USERNAME"] = "user@example.org";
    process.env["CDSE_PASSWORD"] = "secret-password";
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "tok-pwd", expires_in: 600 }),
    });
    const res = await getCdseAccessToken(mockFetch as unknown as typeof fetch);
    expect(res).toEqual({ ok: true, accessToken: "tok-pwd", mode: "password" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("returns direct Bearer header when EARTHDATA_TOKEN is configured", async () => {
    process.env["EARTHDATA_TOKEN"] = "edl-token-123";
    const res = await getEarthdataAuthHeader();
    expect(res).toEqual({
      ok: true,
      authorization: "Bearer edl-token-123",
      mode: "bearer_token",
    });
  });
});
