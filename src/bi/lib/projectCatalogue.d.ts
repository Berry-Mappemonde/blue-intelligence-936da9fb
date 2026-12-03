export interface ProjectCatalogueClient {
  get(path: string, options?: { timeout: number }): Promise<{ data: unknown }>;
}
export interface ProjectFeatureCollection {
  type: 'FeatureCollection';
  features: unknown[];
  [key: string]: unknown;
}
export function loadProjectCatalogue(
  client: ProjectCatalogueClient,
  run?: { id?: string } | null,
): Promise<{ projects: ProjectFeatureCollection; funders: unknown }>;
