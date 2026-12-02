import { createFileRoute, ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// The map app touches window/localStorage at import time, so it loads in the browser only.
const BiApp = lazy(() => import("../bi/BiApp.jsx"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Blue Intelligence by Berry-Mappemonde — OSINT maritime" },
      {
        name: "description",
        content:
          "Blue Intelligence by Berry-Mappemonde : plateforme d’exploration et d’analyse de données maritimes ouvertes (OSINT).",
      },
      { property: "og:title", content: "Blue Intelligence by Berry-Mappemonde — OSINT maritime" },
      {
        property: "og:description",
        content:
          "Essaim d’analyse et carte interactive pour comprendre le littoral, les ports et les projets maritimes.",
      },
    ],
  }),
  component: Index,
});

function Loading() {
  return <div className="flex min-h-screen items-center justify-center bg-[#020617] text-slate-400">Blue Intelligence…</div>;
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
