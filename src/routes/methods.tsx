import { createFileRoute } from "@tanstack/react-router";
import { InfoPage } from "@/components/InfoPage";
import { infoHead } from "@/lib/site-pages";
import { getSiteOrigin } from "@/lib/site-origin.functions";

export const Route = createFileRoute("/methods")({
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) =>
    loaderData?.origin ? infoHead("methods", loaderData.origin) : infoHead("methods"),
  component: function MethodsPage() {
    return <InfoPage pageId="methods" />;
  },
});
