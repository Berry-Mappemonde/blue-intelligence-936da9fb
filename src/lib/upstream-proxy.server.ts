// Forwards same-origin requests to the existing Blue Intelligence service,
// which has no CORS for other origins. Override with BI_UPSTREAM_URL.
const DEFAULT_UPSTREAM = "https://blueintelligence.online";
const PASS_REQ = ["content-type", "accept", "x-admin-key", "range", "accept-language"];
const PASS_RES = ["content-type", "content-disposition", "cache-control", "content-range", "accept-ranges", "etag", "last-modified"];

export async function proxyToUpstream(request: Request): Promise<Response> {
  const base = (process.env["BI_UPSTREAM_URL"] || DEFAULT_UPSTREAM).replace(/\/$/, "");
  const url = new URL(request.url);
  const target = `${base}${url.pathname}${url.search}`;
  const headers = new Headers();
  for (const h of PASS_REQ) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const hasBody = !["GET", "HEAD"].includes(request.method);
  const res = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : null,
    redirect: "follow",
  });
  const out = new Headers();
  for (const h of PASS_RES) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}
