import axios from "axios";

// BI data is always same-origin; no browser-visible backend override or admin credential.
export const BACKEND_URL = "";
export const hasAdminKey = () => false;
export const clearAdminKey = () => {};
export function assertSameOriginRead(config) {
  const url = config.url || "";
  if (
    !url.startsWith("/") ||
    url.startsWith("//") ||
    url.includes("\\") ||
    (config.baseURL && config.baseURL !== "/api") ||
    !["get", "head"].includes((config.method || "get").toLowerCase())
  ) {
    throw new Error("Blue Intelligence uses same-origin, read-only adapters");
  }
  return config;
}
const api = axios.create({ baseURL: "/api", timeout: 30000 });
api.interceptors.request.use(assertSameOriginRead);
export default api;
export async function verifyZonePoe() {
  throw new Error("Research mutations are not available in the read-only app");
}
