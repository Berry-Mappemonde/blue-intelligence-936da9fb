// In-memory per-client budget for relays that would otherwise call a partner.
// Counts only the requests that reach this helper. Cache hits can skip it.

export interface RequestBudget {
  take(request: Request, now?: number): boolean;
}

/** A stable client bucket. Prefer the edge-provided address; never use it as an allowlist. */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const candidates = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    forwarded,
  ];
  for (const candidate of candidates) {
    const ip = candidate?.trim() ?? "";
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || /^[0-9a-fA-F:]{2,64}$/.test(ip)) return ip;
  }
  return "anonymous";
}

export function createRequestBudget(limit: number, windowMs: number): RequestBudget {
  const buckets = new Map<string, number[]>();
  return {
    take(request, now = Date.now()) {
      const key = clientAddress(request);
      const recent = (buckets.get(key) ?? []).filter((stamp) => stamp > now - windowMs);
      if (recent.length >= limit) {
        buckets.set(key, recent);
        return false;
      }
      recent.push(now);
      buckets.set(key, recent);
      if (buckets.size > 4096) {
        const oldest = buckets.keys().next().value;
        if (oldest) buckets.delete(oldest);
      }
      return true;
    },
  };
}
