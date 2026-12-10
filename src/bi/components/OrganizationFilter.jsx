import { useMemo, useState } from "react";
import { ArrowDownAZ, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { groupOrganizations, organizationKey } from "../lib/organizationKey";
import { sortOrganizations } from "../lib/organizationSort";

export default function OrganizationFilter({ t, lang = "en", funders, value, onChange }) {
  const [order, setOrder] = useState("alphabetical");
  const organizations = useMemo(
    () => sortOrganizations(groupOrganizations(funders.funders), order, lang),
    [funders.funders, order, lang],
  );
  return (
    <section className="px-4 py-3 border-b border-m-line">
      <label
        className="text-[12px] leading-4 font-medium text-m-fg2 block mb-2"
        htmlFor="org-filter-select"
      >
        {t("orgFilter")}
      </label>
      <div className="grid grid-cols-2 gap-1 mb-2" role="group" aria-label={t("orgSort")}>
        <Button
          variant="ghost"
          className="min-h-11 px-2 text-xs text-m-fg2 hover:bg-m-raised"
          aria-pressed={order === "alphabetical"}
          onClick={() => setOrder("alphabetical")}
        >
          <ArrowDownAZ aria-hidden="true" />
          {t("orgAlphabetical")}
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 px-2 text-xs text-m-fg2 hover:bg-m-raised"
          aria-pressed={order === "most-projects"}
          onClick={() => setOrder("most-projects")}
        >
          <ListOrdered aria-hidden="true" />
          {t("orgMostProjects")}
        </Button>
      </div>
      <select
        id="org-filter-select"
        data-testid="org-filter-select"
        className="m-field m-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="All">
          {t("allOrgs")} ({funders.total} {t("projects")})
        </option>
        {organizations.map((f) => (
          <option key={organizationKey(f.name) || f.name} value={f.name}>
            {f.name} ({f.count})
          </option>
        ))}
      </select>
    </section>
  );
}
