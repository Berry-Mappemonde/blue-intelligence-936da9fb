import { useMemo, useRef, useState } from "react";
import { ArrowDownAZ, Check, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { groupOrganizations, organizationKey } from "../lib/organizationKey";
import { sortOrganizations } from "../lib/organizationSort";

const ALL = "All";

// The chosen value is a catalogue spelling; the menu shows one grouped entry
// per organisationKey, so the selected entry is found by that key.
function sameOrganization(name, value) {
  const key = organizationKey(value);
  return key === "" ? String(name) === String(value) : organizationKey(name) === key;
}

/**
 * Organisation filter for the Projects panel. The A–Z / Most projects order
 * only sorts the organisations in this menu, so the toggle lives in the menu's
 * sticky header rather than above the selector, where it read as a sort of
 * the project list.
 */
export default function OrganizationFilter({ t, lang = "en", funders, value, onChange }) {
  const [order, setOrder] = useState("alphabetical");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const organizations = useMemo(
    () => sortOrganizations(groupOrganizations(funders.funders), order, lang),
    [funders.funders, order, lang],
  );
  const allLabel = `${t("allOrgs")} (${funders.total} ${t("projects")})`;
  const isAll = value === ALL || value == null || value === "";
  const selected = isAll ? null : organizations.find((f) => sameOrganization(f.name, value));
  const triggerLabel = isAll ? allLabel : selected ? `${selected.name} (${selected.count})` : value;

  const options = () => [...(listRef.current?.querySelectorAll('[role="option"]') || [])];
  const focusSelected = () => {
    const list = options();
    (list.find((el) => el.getAttribute("aria-selected") === "true") || list[0])?.focus();
  };
  const choose = (next) => {
    onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onListKeyDown = (e) => {
    const list = options();
    const at = list.indexOf(document.activeElement);
    if ((e.key === "Enter" || e.key === " ") && at >= 0) {
      e.preventDefault();
      choose(list[at].dataset.value);
      return;
    }
    const go = {
      ArrowDown: Math.min(at + 1, list.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      Home: 0,
      End: list.length - 1,
    }[e.key];
    if (go === undefined || !list.length) return;
    e.preventDefault();
    list[go]?.focus();
  };

  const option = (optionValue, label, count, isSelected) => (
    <div
      key={optionValue === ALL ? ALL : organizationKey(optionValue) || optionValue}
      role="option"
      aria-selected={isSelected}
      tabIndex={isSelected ? 0 : -1}
      data-value={optionValue}
      data-testid="org-filter-option"
      className="bi-menu-item cursor-pointer"
      title={count == null ? label : `${label} (${count})`}
      onClick={() => choose(optionValue)}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && <span className="shrink-0 m-num text-m-fg3"> ({count})</span>}
      <span className="flex w-3.5 shrink-0 justify-center" aria-hidden="true">
        {isSelected && <Check size={14} strokeWidth={1.75} />}
      </span>
    </div>
  );

  return (
    <section className="px-4 py-3 border-b border-m-line">
      <label
        id="org-filter-label"
        className="text-[12px] leading-4 font-medium text-m-fg2 block mb-2"
        htmlFor="org-filter-select"
      >
        {t("orgFilter")}
      </label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            id="org-filter-select"
            data-testid="org-filter-select"
            className="m-field m-select flex items-center text-left cursor-pointer"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-labelledby="org-filter-label org-filter-select"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setOpen(true);
              }
            }}
          >
            <span className="min-w-0 flex-1 truncate">{triggerLabel}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t("orgFilter")}
          data-testid="org-filter-menu"
          className="bi-menu bi-org-menu z-[1300] flex w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-16px)] max-h-[var(--radix-popover-content-available-height)] flex-col border-0 font-ui text-m-fg"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            focusSelected();
          }}
        >
          <div className="sticky top-0 z-10 shrink-0 bg-m-overlay pb-1 mb-1 border-b border-m-line">
            <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("orgSort")}>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 px-2 text-xs text-m-fg2 hover:bg-m-raised"
                aria-pressed={order === "alphabetical"}
                data-testid="org-sort-alphabetical"
                onClick={() => setOrder("alphabetical")}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    focusSelected();
                  }
                }}
              >
                <ArrowDownAZ aria-hidden="true" />
                {t("orgAlphabetical")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 px-2 text-xs text-m-fg2 hover:bg-m-raised"
                aria-pressed={order === "most-projects"}
                data-testid="org-sort-most-projects"
                onClick={() => setOrder("most-projects")}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    focusSelected();
                  }
                }}
              >
                <ListOrdered aria-hidden="true" />
                {t("orgMostProjects")}
              </Button>
            </div>
          </div>
          <div
            ref={listRef}
            role="listbox"
            aria-label={t("orgFilter")}
            data-testid="org-filter-listbox"
            className="min-h-0 max-h-[320px] flex-1 overflow-y-auto [scrollbar-color:rgb(var(--m-line-strong))_transparent]"
            onKeyDown={onListKeyDown}
          >
            {option(ALL, allLabel, null, isAll)}
            {organizations.map((f) =>
              option(f.name, f.name, f.count, !isAll && selected?.name === f.name),
            )}
          </div>
        </PopoverContent>
      </Popover>
    </section>
  );
}
