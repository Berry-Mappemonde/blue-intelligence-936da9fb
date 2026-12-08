import { createFileRoute } from "@tanstack/react-router";
import { InfoPage } from "@/components/InfoPage";
import { infoHead } from "@/lib/site-pages";
import { getSiteOrigin } from "@/lib/site-origin.functions";

export const Route = createFileRoute("/data-licences")({
  loader: () => getSiteOrigin(),
  head: ({ loaderData }) =>
    loaderData?.origin ? infoHead("data-licences", loaderData.origin) : infoHead("data-licences"),
  component: function DataLicencesPage() {
    return <InfoPage pageId="data-licences" />;
  },
});
