// Sector bounds recorded from ERDDAP NC_GLOBAL geospatial attributes on 2026-12-04.
// Decimal strings are the attribute tokens. See src/lib/fixtures/coastwatch-kd490-sectors.json.

export interface Kd490SectorRecord {
  dataset: string;
  latMin: string;
  latMax: string;
  lonMin: string;
  lonMax: string;
}

export interface Kd490Sector {
  dataset: string;
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
}

export const KD490_SECTOR_RECORDS: readonly Kd490SectorRecord[] = [
  {
    dataset: "noaacwNPPVIIRSkd490SectorUWDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "-180.03375000000003",
    lonMax: "-119.96625",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorUXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "-180.03375000000003",
    lonMax: "-119.96625",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorUYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "-180.03375000000003",
    lonMax: "-119.96625",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorUZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "-180.03375000000003",
    lonMax: "-119.96625",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorVWDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "-120.03375",
    lonMax: "-59.96624999999998",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorVXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "-120.03375",
    lonMax: "-59.96624999999998",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorVYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "-120.03375",
    lonMax: "-59.96624999999998",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorVZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "-120.03375",
    lonMax: "-59.96624999999998",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorWUDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "-60.03374999999999",
    lonMax: "0.0337500000000141",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorWXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "-60.03374999999999",
    lonMax: "0.0337500000000141",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorWYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "-60.03374999999999",
    lonMax: "0.0337500000000141",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorWZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "-60.03374999999999",
    lonMax: "0.0337500000000141",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorXWDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "-0.03374999999997996",
    lonMax: "60.033750000000026",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorXXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "-0.03374999999997996",
    lonMax: "60.033750000000026",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorXYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "-0.03374999999997996",
    lonMax: "60.033750000000026",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorXZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "-0.03374999999997996",
    lonMax: "60.033750000000026",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorYWDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "59.96625000000003",
    lonMax: "120.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorYXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "59.96625000000003",
    lonMax: "120.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorYYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "59.96625000000003",
    lonMax: "120.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorYZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "59.96625000000003",
    lonMax: "120.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorZWDaily",
    latMin: "-89.77125",
    latMax: "-44.77875",
    lonMin: "119.96625000000003",
    lonMax: "180.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorZXDaily",
    latMin: "-44.88375000000001",
    latMax: "0.10874999999999346",
    lonMin: "119.96625000000003",
    lonMax: "180.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorZYDaily",
    latMin: "-0.1087500000000044",
    latMax: "44.88375",
    lonMin: "119.96625000000003",
    lonMax: "180.03375000000003",
  },
  {
    dataset: "noaacwNPPVIIRSkd490SectorZZDaily",
    latMin: "44.77875000000001",
    latMax: "89.77125000000001",
    lonMin: "119.96625000000003",
    lonMax: "180.03375000000003",
  },
];

export const KD490_SECTORS: readonly Kd490Sector[] = KD490_SECTOR_RECORDS.map((row) => ({
  dataset: row.dataset,
  latMin: Number(row.latMin),
  latMax: Number(row.latMax),
  lonMin: Number(row.lonMin),
  lonMax: Number(row.lonMax),
}));

/** Containing sectors, then the lexicographically first dataset id. Null when none contain the point. */
export function selectKd490Sector(lat: number, lon: number): Kd490Sector | null {
  const hits = KD490_SECTORS.filter(
    (sector) =>
      lat >= sector.latMin && lat <= sector.latMax && lon >= sector.lonMin && lon <= sector.lonMax,
  );
  hits.sort((a, b) => (a.dataset < b.dataset ? -1 : a.dataset > b.dataset ? 1 : 0));
  return hits[0] ?? null;
}
