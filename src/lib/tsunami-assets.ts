// Browser-safe loaders for the committed Slab2 / ETOPO 2022 assets under /data.
import {
  loadEtopo,
  loadSlab2,
  type EtopoGrid,
  type GridSidecar,
  type Slab2Grid,
} from "./tsunami-physics";

export type EtopoRegionId = "pr-usvi" | "ny-bight";

export const ETOPO_REGIONS: Record<
  EtopoRegionId,
  { sidecar: string; data: string; labelEn: string; labelFr: string }
> = {
  "pr-usvi": {
    sidecar: "/data/etopo/etopo2022-pr-usvi-2arcmin.json",
    data: "/data/etopo/etopo2022-pr-usvi-2arcmin.i16",
    labelEn: "Puerto Rico / USVI (committed)",
    labelFr: "Porto Rico / îles Vierges (engagé)",
  },
  "ny-bight": {
    sidecar: "/data/etopo/etopo2022-ny-bight-2arcmin.json",
    data: "/data/etopo/etopo2022-ny-bight-2arcmin.i16",
    labelEn: "New York Bight (committed ETOPO 2022 2-arcmin tile)",
    labelFr: "New York Bight (tuile ETOPO 2022 à 2′ déjà incluse)",
  },
};

export const TSUNAMI_ASSETS = {
  slab2Sidecar: "/data/slab2/car_slab2.json",
  dep: "/data/slab2/car_slab2_dep.i16",
  dip: "/data/slab2/car_slab2_dip.i16",
  str: "/data/slab2/car_slab2_str.i16",
  unc: "/data/slab2/car_slab2_unc.i16",
  etopoSidecar: ETOPO_REGIONS["pr-usvi"].sidecar,
  etopo: ETOPO_REGIONS["pr-usvi"].data,
} as const;

export function etopoAssetsForRegion(region: EtopoRegionId = "pr-usvi") {
  return ETOPO_REGIONS[region];
}
export type AssetFetch = (url: string, init?: RequestInit) => Promise<Response>;
async function get(f: AssetFetch, url: string, signal?: AbortSignal): Promise<Response> {
  const response = await f(url, signal ? { signal } : {});
  if (!response.ok) throw new Error("ASSET_UNAVAILABLE");
  return response;
}
export async function fetchSidecars(
  f: AssetFetch,
  signal?: AbortSignal,
): Promise<{ slab2: GridSidecar; etopo: GridSidecar }> {
  const [slab2, etopo] = await Promise.all([
    get(f, TSUNAMI_ASSETS.slab2Sidecar, signal),
    get(f, TSUNAMI_ASSETS.etopoSidecar, signal),
  ]);
  return { slab2: (await slab2.json()) as GridSidecar, etopo: (await etopo.json()) as GridSidecar };
}
export async function fetchEtopoGrid(
  f: AssetFetch,
  region: EtopoRegionId = "pr-usvi",
  signal?: AbortSignal,
): Promise<EtopoGrid> {
  const assets = etopoAssetsForRegion(region);
  const [sidecar, data] = await Promise.all([
    get(f, assets.sidecar, signal),
    get(f, assets.data, signal),
  ]);
  return loadEtopo({
    sidecar: (await sidecar.json()) as GridSidecar,
    data: await data.arrayBuffer(),
  });
}

export async function fetchGrids(
  f: AssetFetch,
  signal?: AbortSignal,
  etopoRegion: EtopoRegionId = "pr-usvi",
): Promise<{ slab2: Slab2Grid; etopo: EtopoGrid }> {
  const buffer = async (url: string) => (await get(f, url, signal)).arrayBuffer();
  const [sidecars, dep, dip, str, unc, etopo] = await Promise.all([
    fetchSidecars(f, signal),
    buffer(TSUNAMI_ASSETS.dep),
    buffer(TSUNAMI_ASSETS.dip),
    buffer(TSUNAMI_ASSETS.str),
    buffer(TSUNAMI_ASSETS.unc),
    fetchEtopoGrid(f, etopoRegion, signal),
  ]);
  return { slab2: loadSlab2({ sidecar: sidecars.slab2, layers: { dep, dip, str, unc } }), etopo };
}
