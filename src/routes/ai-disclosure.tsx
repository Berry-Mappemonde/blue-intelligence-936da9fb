import { createFileRoute } from "@tanstack/react-router";
import { InfoPage } from "@/components/InfoPage";
import { infoHead } from "@/lib/site-pages";
import { getSiteOrigin } from "@/lib/site-origin.functions";

export const Route = createFileRoute("/ai-disclosure")({
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) =>
    loaderData?.origin ? infoHead("ai-disclosure", loaderData.origin) : infoHead("ai-disclosure"),
  component: function AiDisclosurePage() {
    return <InfoPage pageId="ai-disclosure" />;
  },
});
