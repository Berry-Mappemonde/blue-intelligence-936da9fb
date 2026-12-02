import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import SciX from '../SciX';

const place = { lat: 40.58, lon: -74.1, name: 'Great Kills Harbor' };
const paper = { bibcode: '2020NatGe..13..123A', title: 'A tidal paper', authors: ['Rivera, A.'], year: 2020, doi: '10.1038/s41561-020-1234-5', citation_count: 4, url: 'https://scixplorer.org/abs/2020NatGe..13..123A' };
const bare = { ...paper, bibcode: '2021JGRC..126..456B', title: 'No counts', doi: null, citation_count: null, url: 'https://scixplorer.org/abs/2021JGRC..126..456B' };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mock(body, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

it('renders at most the returned papers with SciX and DOI links', async () => {
  const fetcher = mock({ outcome: 'ok', papers: [paper, bare], searchUrl: 'https://scixplorer.org/search?q=New+York', fetchedAt: '2026-12-02T12:00:00.000Z', source: 'https://api.adsabs.harvard.edu/v1/search/query', attribution: 'NASA SciX (ADS)', cache: { stale: false } });
  const view = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(view.getAllByTestId('scix-paper')).toHaveLength(2));
  expect(view.getByRole('link', { name: /A tidal paper/ }).getAttribute('href')).toBe(paper.url);
  expect(view.getByRole('link', { name: paper.doi }).getAttribute('href')).toBe(`https://doi.org/${paper.doi}`);
  expect(view.getByText(/citations: —/)).toBeTruthy();
  expect(view.getByTestId('place-section-papers').dataset.outcome).toBe('ok');
  expect(String(fetcher.mock.calls[0][0]).startsWith('/api/scix?')).toBe(true);
  expect(String(fetcher.mock.calls[0][0])).not.toContain('adsabs');
  expect(view.getByTestId('scix-source').getAttribute('href')).toBe('https://scixplorer.org');
});

it('keeps an empty match distinct from a missing token and a rate limit', async () => {
  mock({ outcome: 'empty', papers: [], numFound: 0, searchUrl: 'https://scixplorer.org/search?q=New+York', cache: { stale: false } });
  const empty = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(empty.getByTestId('place-section-papers').dataset.outcome).toBe('empty'));
  expect(empty.getByTestId('scix-search').getAttribute('href')).toContain('scixplorer.org/search');
  expect(empty.queryByTestId('scix-paper')).toBeNull();
  cleanup();
  mock({ error: { code: 'AUTH_UNCONFIGURED', message: 'SciX credentials are not configured' }, searchUrl: 'https://scixplorer.org/search?q=New+York' }, 401);
  const missing = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(missing.getByTestId('place-section-papers').dataset.outcome).toBe('unconfigured'));
  expect(missing.getByText(/not configured on the server/)).toBeTruthy();
  expect(missing.getByTestId('scix-search').getAttribute('href')).toBe('https://scixplorer.org/search?q=New+York');
  cleanup();
  mock({ error: { code: 'UPSTREAM_AUTH', message: 'SciX rejected the API token' }, searchUrl: 'https://scixplorer.org/search?q=New+York' }, 401);
  const rejected = render(<SciX place={place} preset="nyc" lang="fr" title="Publications" />);
  await waitFor(() => expect(rejected.getByTestId('place-section-papers').dataset.outcome).toBe('unauthorized'));
  expect(rejected.getByText(/refusé les identifiants/)).toBeTruthy();
  cleanup();
  mock({ error: { code: 'RATE_LIMIT', message: 'SciX rate limit reached' }, searchUrl: 'https://scixplorer.org/search?q=New+York' }, 429);
  const limited = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(limited.getByTestId('place-section-papers').dataset.outcome).toBe('rate-limit'));
  expect(limited.getByText(/rate limit reached/)).toBeTruthy();
  expect(limited.getByTestId('scix-search')).toBeTruthy();
});
