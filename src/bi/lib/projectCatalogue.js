// The public catalogue is the default; isolated runs are explicit choices only.
export async function loadProjectCatalogue(client, run = null) {
  const endpoint = run?.id ? `/projects/runs/${encodeURIComponent(run.id)}/geojson` : '/projects';
  const [projects, funders] = await Promise.all([client.get(endpoint), client.get('/funders')]);
  if (projects.data?.type !== 'FeatureCollection' || !Array.isArray(projects.data.features)) {
    throw new Error('Invalid project catalogue');
  }
  return { projects: projects.data, funders: funders.data };
}