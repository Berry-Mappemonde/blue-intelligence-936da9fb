import { useId, useState } from "react";
import { ChevronDown, ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Legend({ t, children, className = "", testId }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className={className} data-testid={testId}>
      <Button
        variant="ghost"
        className="legend-toggle w-full justify-start text-m-fg2 hover:text-m-fg hover:bg-m-raised min-h-11"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ListFilter aria-hidden="true" /> {t(open ? "hideLegend" : "showLegend")}
        <ChevronDown className={open ? "ml-auto rotate-180" : "ml-auto"} aria-hidden="true" />
      </Button>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
