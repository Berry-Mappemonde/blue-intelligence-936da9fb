// Browser-safe loaders for the committed Slab2 / ETOPO 2022 assets under /data.
import { loadEtopo, loadSlab2, type EtopoGrid, type GridSidecar, type Slab2Grid } from './tsunami-physics';

export const TSUNAMI_ASSETS = {
  slab2Sidecar: '/data/slab2/car_slab2.json', dep: '/data/slab2/car_slab2_dep.i16', dip: '/data/slab2/car_slab2_dip.i16', str: '/data/slab2/car_slab2_str.i16', unc: '/data/slab2/car_slab2_unc.i16',
  etopoSidecar: '/data/etopo/etopo2022-pr-usvi-2arcmin.json', etopo: '/data/etopo/etopo2022-pr-usvi-2arcmin.i16',
} as const;
export type AssetFetch = (url: string, init?: RequestInit) => Promise<Response>;
async function get(f: AssetFetch, url: string, signal?: AbortSignal): Promise<Response> {
  const response = await f(url, signal ? { signal } : {});
  if (!response.ok) throw new Error('ASSET_UNAVAILABLE');
  return response;
}
export async function fetchSidecars(f: AssetFetch, signal?: AbortSignal): Promise<{ slab2: GridSidecar; etopo: GridSidecar }> {
  const [slab2, etopo] = await Promise.all([get(f, TSUNAMI_ASSETS.slab2Sidecar, signal), get(f, TSUNAMI_ASSETS.etopoSidecar, signal)]);
  return { slab2: await slab2.json() as GridSidecar, etopo: await etopo.json() as GridSidecar };
}
export async function fetchGrids(f: AssetFetch, signal?: AbortSignal): Promise<{ slab2: Slab2Grid; etopo: EtopoGrid }> {
  const buffer = async (url: string) => (await get(f, url, signal)).arrayBuffer();
  const [sidecars, dep, dip, str, unc, etopo] = await Promise.all([fetchSidecars(f, signal), buffer(TSUNAMI_ASSETS.dep), buffer(TSUNAMI_ASSETS.dip), buffer(TSUNAMI_ASSETS.str), buffer(TSUNAMI_ASSETS.unc), buffer(TSUNAMI_ASSETS.etopo)]);
  return { slab2: loadSlab2({ sidecar: sidecars.slab2, layers: { dep, dip, str, unc } }), etopo: loadEtopo({ sidecar: sidecars.etopo, data: etopo }) };
}
