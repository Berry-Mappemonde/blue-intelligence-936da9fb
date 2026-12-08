import { createFileRoute } from "@tanstack/react-router";
import { InfoPage } from "@/components/InfoPage";
import { infoHead } from "@/lib/site-pages";
import { getSiteOrigin } from "@/lib/site-origin.functions";

export const Route = createFileRoute("/about")({
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) =>
    loaderData?.origin ? infoHead("about", loaderData.origin) : infoHead("about"),
  component: function AboutPage() {
    return <InfoPage pageId="about" />;
  },
});
