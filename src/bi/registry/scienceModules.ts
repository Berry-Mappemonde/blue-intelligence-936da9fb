/** Declarative Science view panels (Wave 1–4 agents add modules here). */

export type ScienceModuleId =
  | "coords"
  | "depth"
  | "climatology"
  | "water"
  | "salt"
  | "hypoxia"
  | "sediment"
  | "seismic"
  | "tsunami"
  | "m1"
  | "storm-surge"
  | "sargassum"
  | "sal-dust"
  | "m11"
  | "m6"
  | "floods"
  | "plumes"
  | "datasets"
  | "papers"
  | "m12"
  | "mhw"
  | "exports";

export interface ScienceModuleDef {
  id: ScienceModuleId;
  titleEn: string;
  titleFr: string;
  testId?: string;
  defaultOpen?: boolean;
  order: number;
}

export const SCIENCE_MODULES: readonly ScienceModuleDef[] = [
  { id: "coords", titleEn: "Coordinates", titleFr: "Coordonnées", order: 10, defaultOpen: true },
  {
    id: "depth",
    titleEn: "Approach depth",
    titleFr: "Profondeur d’approche",
    testId: "place-depth",
    order: 20,
    defaultOpen: true,
  },
  {
    id: "climatology",
    titleEn: "Climatology",
    titleFr: "Climatologie",
    testId: "place-climatology",
    order: 30,
    defaultOpen: true,
  },
  {
    id: "mhw",
    titleEn: "Marine heatwaves & DHW",
    titleFr: "Canicules marines et DHW",
    testId: "place-section-mhw",
    order: 35,
    defaultOpen: false,
  },
  {
    id: "water",
    titleEn: "USGS water",
    titleFr: "Eau USGS",
    testId: "place-section-water",
    order: 40,
    defaultOpen: true,
  },
  {
    id: "salt",
    titleEn: "Saltwater intrusion",
    titleFr: "Intrusion saline",
    testId: "place-section-salt",
    order: 45,
    defaultOpen: false,
  },
  {
    id: "hypoxia",
    titleEn: "Coastal hypoxia",
    titleFr: "Hypoxie côtière",
    testId: "place-section-hypoxia",
    order: 46,
    defaultOpen: false,
  },
  {
    id: "sediment",
    titleEn: "Sediment budget",
    titleFr: "Bilan sédimentaire",
    testId: "place-section-sediment",
    order: 47,
    defaultOpen: false,
  },
  {
    id: "seismic",
    titleEn: "Seismic & GNSS",
    titleFr: "Sismicité et GNSS",
    testId: "place-section-seismic",
    order: 50,
    defaultOpen: true,
  },
  {
    id: "tsunami",
    titleEn: "Tsunami hazard screening",
    titleFr: "Criblage de l’aléa tsunami",
    testId: "place-section-tsunami",
    order: 60,
    defaultOpen: true,
  },
  {
    id: "m1",
    titleEn: "Compound coastal flooding",
    titleFr: "Submersion côtière composée",
    testId: "place-section-m1",
    order: 65,
    defaultOpen: false,
  },
  {
    id: "storm-surge",
    titleEn: "Storm surge & cyclonic setup",
    titleFr: "Surcote et setup cyclonique",
    testId: "place-section-storm-surge",
    order: 66,
    defaultOpen: false,
  },
  {
    id: "sargassum",
    titleEn: "Sargassum drift",
    titleFr: "Dérive des sargasses",
    testId: "place-section-sargassum",
    order: 67,
    defaultOpen: false,
  },
  {
    id: "sal-dust",
    titleEn: "Saharan dust (SAL)",
    titleFr: "Poussière saharienne (SAL)",
    testId: "place-section-sal-dust",
    order: 68,
    defaultOpen: false,
  },
  {
    id: "m11",
    titleEn: "Port resilience",
    titleFr: "Résilience portuaire",
    testId: "place-section-m11",
    order: 69,
    defaultOpen: false,
  },
  {
    id: "m6",
    titleEn: "Multi-hazard synthesis",
    titleFr: "Synthèse multi-aléas",
    testId: "place-section-m6",
    order: 71,
    defaultOpen: false,
  },
  {
    id: "floods",
    titleEn: "Floods (FloodNet)",
    titleFr: "Inondations (FloodNet)",
    testId: "place-section-floods",
    order: 70,
    defaultOpen: true,
  },
  {
    id: "plumes",
    titleEn: "River plumes, turbidity and HAB conditions",
    titleFr: "Panaches fluviaux, turbidité et conditions d’HAB",
    testId: "place-section-plumes",
    order: 75,
    defaultOpen: false,
  },
  {
    id: "datasets",
    titleEn: "Datasets",
    titleFr: "Jeux de données",
    testId: "place-section-datasets",
    order: 80,
    defaultOpen: true,
  },
  {
    id: "papers",
    titleEn: "Papers",
    titleFr: "Publications",
    testId: "place-section-papers",
    order: 90,
    defaultOpen: true,
  },
  {
    id: "m12",
    titleEn: "FAIR data paper bundle",
    titleFr: "Paquet FAIR (article de données)",
    testId: "place-section-m12",
    order: 95,
    defaultOpen: false,
  },
  {
    id: "exports",
    titleEn: "Exports & brief",
    titleFr: "Exports et résumé",
    order: 100,
    defaultOpen: false,
  },
] as const;

export function scienceModuleById(id: ScienceModuleId): ScienceModuleDef | undefined {
  return SCIENCE_MODULES.find((m) => m.id === id);
}

export function orderedScienceModules(): ScienceModuleDef[] {
  return [...SCIENCE_MODULES].sort((a, b) => a.order - b.order);
}
