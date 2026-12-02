import { CATALOGUE_TIMEOUT_MS } from '@/lib/bi-relay-policy';

// The public catalogue is the default; isolated runs are explicit choices only.
export async function loadProjectCatalogue(client, run = null) {
  const endpoint = run?.id ? `/projects/runs/${encodeURIComponent(run.id)}/geojson` : '/projects';
  // The full catalogue is a multi-megabyte cold read. Axios's 30s default aborts it
  // while the relay is still allowed to wait CATALOGUE_TIMEOUT_MS.
  const projectsRequest = run?.id
    ? client.get(endpoint)
    : client.get(endpoint, { timeout: CATALOGUE_TIMEOUT_MS });
  const [projects, funders] = await Promise.all([
    projectsRequest,
    client.get('/funders'),
  ]);
  if (projects.data?.type !== 'FeatureCollection' || !Array.isArray(projects.data.features)) {
    throw new Error('Invalid project catalogue');
  }
  return { projects: projects.data, funders: funders.data };
}