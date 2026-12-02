// Typed, non-sensitive error code for the projects list (shown next to Retry).
export function projectsErrorCode(error) {
  if (error?.code === "ECONNABORTED") return "TIMEOUT";
  const relay = error?.response?.data?.error?.code || error?.response?.data?.code;
  if (typeof relay === "string" && /^[A-Z_]{2,40}$/.test(relay)) return relay;
  const status = error?.response?.status;
  if (status) return `HTTP_${status}`;
  return "NETWORK";
}
