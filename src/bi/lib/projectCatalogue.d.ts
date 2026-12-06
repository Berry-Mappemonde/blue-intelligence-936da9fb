import type { ProjectV3Fields } from "@/lib/bi-certified";

export interface ProjectCatalogueClient {
  get(path: string, options?: { timeout: number }): Promise<{ data: unknown }>;
}
export interface ProjectFeatureCollection {
  type: 'FeatureCollection';
  features: { properties: Record<string, unknown> & ProjectV3Fields; geometry?: unknown }[];
  [key: string]: unknown;
}
export function loadProjectCatalogue(
  client: ProjectCatalogueClient,
  run?: { id?: string } | null,
): Promise<{ projects: ProjectFeatureCollection; funders: unknown }>;
