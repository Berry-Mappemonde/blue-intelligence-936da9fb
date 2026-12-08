import { createFileRoute, ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { getSiteOrigin } from "@/lib/site-origin.functions";
import { OG_IMAGE_PATH, SITE_ORIGIN } from "@/lib/site-config";
import { zodValidator } from "@tanstack/zod-adapter";
import { placeSearchSchema } from "@/lib/place-search";

// The map app touches window/localStorage at import time, so it loads in the browser only.
const BiApp = lazy(() => import("../bi/BiApp.jsx"));

export const Route = createFileRoute("/")({
  validateSearch: zodValidator(placeSearchSchema),
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) => ({
    meta: [
      { title: "Blue Intelligence by Berry-Mappemonde — Landfall Ledger · OSINT maritime" },
      {
        name: "description",
        content:
          "Blue Intelligence by Berry-Mappemonde: sourced maritime OSINT, ports, marinas, protected areas and historical climatology.",
      },
      {
        property: "og:title",
        content: "Blue Intelligence by Berry-Mappemonde — Landfall Ledger · OSINT maritime",
      },
      {
        property: "og:description",
        content:
          "Explore coastal places and historical marine context with source-linked Blue Intelligence map data.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:image", content: `${loaderData?.origin || SITE_ORIGIN}${OG_IMAGE_PATH}` },
      { property: "og:image:width", content: "1600" },
      { property: "og:image:height", content: "900" },
      { name: "twitter:image", content: `${loaderData?.origin || SITE_ORIGIN}${OG_IMAGE_PATH}` },
      { property: "og:url", content: `${loaderData?.origin || SITE_ORIGIN}/` },
    ],
    links: [{ rel: "canonical", href: `${loaderData?.origin || SITE_ORIGIN}/` }],
  }),
  component: Index,
});

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-abyss text-m-fg2">
      Blue Intelligence…
    </div>
  );
}

function Index() {
  return (
    <ClientOnly fallback={<Loading />}>
      <Suspense fallback={<Loading />}>
        <BiApp />
      </Suspense>
    </ClientOnly>
  );
}
