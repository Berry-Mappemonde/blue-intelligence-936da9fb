/** Declarative operational views (Captain, Expedition, Shore, Story) — shells for Waves 1–4. */

export type OpsViewId =
  "science" | "captain" | "expedition" | "shore" | "land-watch" | "story" | "portcall";

export interface OpsViewDef {
  id: OpsViewId;
  labelEn: string;
  labelFr: string;
  shellTitleEn: string;
  shellTitleFr: string;
  shellBodyEn: string;
  shellBodyFr: string;
  /** Not shown to visitors until the view has real content. */
  hidden?: boolean;
}

export const OPS_VIEWS: readonly OpsViewDef[] = [
  {
    id: "science",
    // The default view: a port's clearance first, then the sourced science sections.
    labelEn: "Overview",
    labelFr: "Aperçu",
    shellTitleEn: "Science view",
    shellTitleFr: "Vue Science",
    shellBodyEn:
      "Sourced panels and numeric facts for the selected place. Operational shortcuts open in the other tabs.",
    shellBodyFr:
      "Panneaux sourcés et faits numériques pour le lieu sélectionné. Les raccourcis opérationnels s’ouvrent dans les autres onglets.",
  },
  {
    id: "captain",
    labelEn: "Captain",
    labelFr: "Capitaine",
    shellTitleEn: "Captain view",
    shellTitleFr: "Vue Capitaine",
    shellBodyEn:
      "Wave 1 will add passage planning, under-keel clearance and quick hazard cues here. Until then, use the Science view for sourced data.",
    shellBodyFr:
      "La Vague 1 ajoutera ici la planification de passage, le tirant d’eau sous quille et les signaux d’aléa rapides. En attendant, utilisez la vue Science pour les données sourcées.",
  },
  {
    id: "expedition",
    labelEn: "Expedition",
    labelFr: "Expédition",
    shellTitleEn: "Expedition view",
    shellTitleFr: "Vue Expédition",
    shellBodyEn:
      "Wave 2 will add cruise legs, provisioning windows and science-to-shore handoffs. Place context is preserved on this tab.",
    shellBodyFr:
      "La Vague 2 ajoutera les étapes de croisière, les fenêtres d’avitaillement et les relais science–terre. Le contexte du lieu est conservé sur cet onglet.",
  },
  {
    id: "shore",
    labelEn: "Shore Watchroom",
    labelFr: "PC Terre",
    shellTitleEn: "Shore watchroom",
    shellTitleFr: "PC Terre",
    shellBodyEn:
      "Clearance, depth and climatology facts copied from the Landfall Ledger. A missing source stays visible as a gap. This watch is not an official warning product.",
    shellBodyFr:
      "Faits de formalités, de profondeur et de climatologie recopiés depuis le registre Landfall. Une source absente reste visible comme une lacune. Cette veille n’est pas un produit d’alerte officiel.",
  },
  {
    id: "land-watch",
    hidden: true,
    labelEn: "Land Safety Watch",
    labelFr: "PC Sécurité Terre",
    shellTitleEn: "Land Safety Watch",
    shellTitleFr: "Vue PC Sécurité Terre",
    shellBodyEn:
      "Lists hazards already on the Landfall Ledger. Absent modules stay absent. No score is computed.",
    shellBodyFr:
      "Liste les aléas déjà présents dans le registre Landfall. Les modules absents restent absents. Aucun score n’est calculé.",
  },
  {
    id: "story",
    labelEn: "Story Mode",
    labelFr: "Carnet d’Étape",
    shellTitleEn: "Story mode",
    shellTitleFr: "Carnet d’Étape",
    shellBodyEn:
      "Wave 4 will weave sourced facts into a narrative logbook. User inputs from the Leopard 46 demo are labelled explicitly when used.",
    shellBodyFr:
      "La Vague 4 tissera les faits sourcés en carnet narratif. Les exemples démo saisis par l’utilisateur sont étiquetés explicitement lorsqu’ils sont utilisés.",
  },
  {
    id: "portcall",
    labelEn: "Port Call",
    labelFr: "Escale",
    shellTitleEn: "Port call and onboard life",
    shellTitleFr: "Escale et vie à bord",
    shellBodyEn:
      "Public shore notes for provisioning, the cabin, and what to see. Every figure comes from a source, a recorded fixture, or a labelled derivation.",
    shellBodyFr:
      "Notes à terre publiques pour l’avitaillement, la cabine et les visites. Chaque chiffre vient d’une source, d’un relevé enregistré ou d’une dérivation étiquetée.",
  },
] as const;

export function opsViewById(id: OpsViewId): OpsViewDef | undefined {
  return OPS_VIEWS.find((v) => v.id === id);
}

export const DEFAULT_OPS_VIEW: OpsViewId = "science";
/** Views shown in the place card. Land Safety Watch stays hidden; Shore Watchroom is one of the five showcase views. */
export const VISIBLE_OPS_VIEWS: readonly OpsViewDef[] = OPS_VIEWS.filter((v) => !v.hidden);
