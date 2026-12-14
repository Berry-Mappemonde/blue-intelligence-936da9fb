/** Ledger caveat for risk facts computed from a stored or recorded (not live) forcing field. */
export function oldFieldCaveat(used) {
  const fieldStart =
    used?.stale && used.start ? String(used.start).replace("T", " ").slice(0, 16) + " UTC" : null;
  if (!fieldStart) return { en: "", fr: "" };
  return {
    en: ` Computed from a ${used.recorded ? "recorded" : "stored"} Open-Meteo field starting ${fieldStart}; arrival days count from that time, not from now.`,
    fr: ` Calculé à partir d’un champ Open-Meteo ${used.recorded ? "enregistré" : "en cache"} commençant le ${fieldStart} ; les jours d’arrivée comptent depuis cette heure, pas depuis maintenant.`,
  };
}
