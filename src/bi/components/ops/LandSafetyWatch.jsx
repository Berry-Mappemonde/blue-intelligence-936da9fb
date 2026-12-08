import MultiHazard from "../landfall/MultiHazard";

export default function LandSafetyWatch({ nasa, ...props }) {
  const fr = props.lang === "fr";
  const events = nasa?.data?.provenanceMode === "live" ? nasa.data.watchroomEvents : [];
  return (
    <>
      {nasa && (
        <section className="space-y-2 text-xs text-m-fg2" aria-label="NASA EONET">
          <h3 className="font-semibold text-m-fg">
            {fr ? "Événements NASA EONET" : "NASA EONET events"}
          </h3>
          {events?.length > 0 ? (
            <ul className="list-disc pl-4">
              {events.map((event, index) => (
                <li key={`${event.id}-${index}`}>
                  {[event.title, event.category, event.observedAtUtc].filter(Boolean).join(" · ")}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {nasa.status === "loading"
                ? fr
                  ? "Chargement…"
                  : "Loading…"
                : fr
                  ? "Aucun événement disponible pour ce lieu."
                  : "No events available for this place."}
            </p>
          )}
        </section>
      )}
      <MultiHazard {...props} surface="ops" />
    </>
  );
}
