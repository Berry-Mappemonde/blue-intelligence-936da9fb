import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { siteOriginFor } from "./site-config";

export const getSiteOrigin = createServerFn({ method: "GET" }).handler(() => {
  const request = getRequest();
  return { origin: siteOriginFor(request.url, request.headers.get("x-forwarded-host")) };
});
