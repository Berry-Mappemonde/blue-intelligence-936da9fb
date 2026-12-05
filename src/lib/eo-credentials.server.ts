export const EO_SECRET_ENV_NAMES = [
  "CDSE_CLIENT_ID",
  "CDSE_CLIENT_SECRET",
  "CDSE_USERNAME",
  "CDSE_PASSWORD",
  "CMEMS_USERNAME",
  "CMEMS_PASSWORD",
  "EARTHDATA_TOKEN",
  "EARTHDATA_USERNAME",
  "EARTHDATA_PASSWORD",
  "NASA_API_KEY",
  "FIRMS_MAP_KEY",
] as const;

export const CDSE_TOKEN_URL =
  "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token";
export const EARTHDATA_URS_TOKENS_URL =
  "https://urs.earthdata.nasa.gov/api/users/tokens";

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  mode: string;
}

const tokenCache: { cdse: CachedToken | null; earthdata: CachedToken | null } = {
  cdse: null,
  earthdata: null,
};

function readEnv(name: (typeof EO_SECRET_ENV_NAMES)[number]): string {
  return (typeof process !== "undefined" && process.env?.[name]?.trim()) || "";
}

export function clearEoTokenCacheForTests(): void {
  tokenCache.cdse = null;
  tokenCache.earthdata = null;
}

export function getEoCredentialCapabilities() {
  return {
    cdseOAuth: Boolean(readEnv("CDSE_CLIENT_ID") && readEnv("CDSE_CLIENT_SECRET")),
    cdsePassword: Boolean(readEnv("CDSE_USERNAME") && readEnv("CDSE_PASSWORD")),
    cmems: Boolean(readEnv("CMEMS_USERNAME") && readEnv("CMEMS_PASSWORD")),
    earthdata: Boolean(
      readEnv("EARTHDATA_TOKEN") ||
        (readEnv("EARTHDATA_USERNAME") && readEnv("EARTHDATA_PASSWORD")),
    ),
    nasaApiKey: Boolean(readEnv("NASA_API_KEY")),
    firmsKey: Boolean(readEnv("FIRMS_MAP_KEY")),
  };
}

export function getNasaApiKeyServerOnly(): string | null {
  return readEnv("NASA_API_KEY") || null;
}

export function getFirmsMapKeyServerOnly(): string | null {
  return readEnv("FIRMS_MAP_KEY") || null;
}

export async function getCdseAccessToken(
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; accessToken: string; mode: "client_credentials" | "password" }
  | { ok: false; reason: "credentials_not_configured" | "upstream_auth_failed" }
> {
  const now = Date.now();
  if (tokenCache.cdse && tokenCache.cdse.expiresAtMs > now + 60_000) {
    return {
      ok: true,
      accessToken: tokenCache.cdse.accessToken,
      mode: tokenCache.cdse.mode as "client_credentials" | "password",
    };
  }

  const clientId = readEnv("CDSE_CLIENT_ID");
  const clientSecret = readEnv("CDSE_CLIENT_SECRET");
  const username = readEnv("CDSE_USERNAME");
  const password = readEnv("CDSE_PASSWORD");

  let body: URLSearchParams | null = null;
  let mode: "client_credentials" | "password" = "client_credentials";

  if (clientId && clientSecret) {
    mode = "client_credentials";
    body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    });
  } else if (username && password) {
    mode = "password";
    body = new URLSearchParams({
      grant_type: "password",
      client_id: "cdse-public",
      username,
      password,
    });
  } else {
    return { ok: false, reason: "credentials_not_configured" };
  }

  try {
    const res = await fetchImpl(CDSE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, reason: "upstream_auth_failed" };
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return { ok: false, reason: "upstream_auth_failed" };
    const ttlSec = Math.max(120, Number(json.expires_in) || 600);
    tokenCache.cdse = {
      accessToken: json.access_token,
      expiresAtMs: now + ttlSec * 1000,
      mode,
    };
    return { ok: true, accessToken: json.access_token, mode };
  } catch {
    return { ok: false, reason: "upstream_auth_failed" };
  }
}

export async function getEarthdataAuthHeader(
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; authorization: string; mode: "bearer_token" | "urs_exchange" }
  | { ok: false; reason: "credentials_not_configured" | "upstream_auth_failed" }
> {
  const directToken = readEnv("EARTHDATA_TOKEN");
  if (directToken) {
    return { ok: true, authorization: `Bearer ${directToken}`, mode: "bearer_token" };
  }

  const now = Date.now();
  if (tokenCache.earthdata && tokenCache.earthdata.expiresAtMs > now + 60_000) {
    return {
      ok: true,
      authorization: `Bearer ${tokenCache.earthdata.accessToken}`,
      mode: "urs_exchange",
    };
  }

  const user = readEnv("EARTHDATA_USERNAME");
  const pass = readEnv("EARTHDATA_PASSWORD");
  if (!user || !pass) {
    return { ok: false, reason: "credentials_not_configured" };
  }

  const basic = Buffer.from(`${user}:${pass}`, "utf8").toString("base64");
  try {
    const res = await fetchImpl(EARTHDATA_URS_TOKENS_URL, {
      method: "GET",
      headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, reason: "upstream_auth_failed" };
    const tokens = (await res.json()) as Array<{ access_token?: string }>;
    const tok = Array.isArray(tokens) ? tokens[0]?.access_token : undefined;
    if (!tok) return { ok: false, reason: "upstream_auth_failed" };
    tokenCache.earthdata = {
      accessToken: tok,
      expiresAtMs: now + 3600_000,
      mode: "urs_exchange",
    };
    return { ok: true, authorization: `Bearer ${tok}`, mode: "urs_exchange" };
  } catch {
    return { ok: false, reason: "upstream_auth_failed" };
  }
}
