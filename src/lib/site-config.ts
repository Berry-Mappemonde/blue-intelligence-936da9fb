export const SITE_ORIGIN = "https://lovable.blueintelligence.online";
export const OG_IMAGE_PATH = "/og-blue-intelligence-bm.png";

export function siteOriginFor(requestUrl?: string, forwardedHost?: string | null): string {
  if (!requestUrl) return SITE_ORIGIN;
  const url = new URL(requestUrl);
  const host = url.hostname === "localhost" && forwardedHost ? forwardedHost : url.host;
  if (/^[a-zA-Z0-9-]+\.lovable\.app$/.test(host)) return `https://${host}`;
  return SITE_ORIGIN;
}
