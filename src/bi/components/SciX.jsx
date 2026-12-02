import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SCIX_KEYWORDS, sanitizePlaceKeyword, scixSearchUrl } from '@/lib/scix';
import { ERR } from './SeismicGeodesy';

const S = {
  en: {
    loading: 'Loading…', ok: 'Available', stale: 'Stale cached data', retry: 'Retry', fetched: 'Fetched', source: 'Source', search: 'Search SciX',
    unconfigured: 'SciX credentials are not configured on the server. The search link still opens this place.',
    unauthorized: 'SciX rejected the server credentials.',
    rate: 'SciX rate limit reached.',
    empty: 'No SciX papers matched this place.',
    error: 'SciX is unavailable.',
    citations: n => n == null ? 'citations: —' : `citations: ${n}`,
    more: 'et al.',
  },
  fr: {
    loading: 'Chargement…', ok: 'Disponible', stale: 'Données en cache anciennes', retry: 'Réessayer', fetched: 'Récupérée', source: 'Source', search: 'Rechercher dans SciX',
    unconfigured: 'Les identifiants SciX ne sont pas configurés sur le serveur. Le lien de recherche ouvre quand même ce lieu.',
    unauthorized: 'SciX a refusé les identifiants du serveur.',
    rate: 'Limite de débit SciX atteinte.',
    empty: 'Aucune publication SciX ne correspond à ce lieu.',
    error: 'SciX est indisponible.',
    citations: n => n == null ? 'citations : —' : `citations : ${n}`,
    more: 'et al.',
  },
};
const CODES = new Set(['AUTH_UNCONFIGURED', 'UPSTREAM_AUTH', 'RATE_LIMIT', 'TIMEOUT', 'UPSTREAM_OUTAGE', 'PARSE_FAILURE', 'CACHE_UNAVAILABLE', 'UPSTREAM_REDIRECT']);
function keywordFor(preset, place) {
  if (preset === 'nyc' || preset === 'pr-usvi') return SCIX_KEYWORDS[preset];
  const keyword = sanitizePlaceKeyword(place?.name ?? '');
  return keyword.length >= 2 ? keyword : 'coast';
}
function useScix(url, fallback) {
  const [rev, setRev] = useState(0);
  const [state, setState] = useState({ data: null, error: null, searchUrl: fallback });
  useEffect(() => {
    const controller = new AbortController();
    setState({ data: null, error: null, searchUrl: fallback });
    fetch(url, { signal: controller.signal }).then(async response => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(CODES.has(body.error?.code) ? body.error.code : 'UPSTREAM_OUTAGE');
        error.searchUrl = body.searchUrl || fallback;
        throw error;
      }
      return body;
    }).then(data => { if (!controller.signal.aborted) setState({ data, error: null, searchUrl: data.searchUrl || fallback }); })
      .catch(error => { if (!controller.signal.aborted) setState({ data: null, error: CODES.has(error.message) ? error.message : 'UPSTREAM_OUTAGE', searchUrl: error.searchUrl || fallback }); });
    return () => controller.abort();
  }, [url, fallback, rev]);
  return { ...state, retry: () => setRev(value => value + 1) };
}

export default function SciX({ place, preset, lang, title }) {
  const s = S[lang] ?? S.en;
  const keyword = keywordFor(preset, place);
  const fallback = scixSearchUrl(keyword);
  const params = preset === 'world' ? new URLSearchParams({ preset, q: keyword, lat: String(place.lat), lon: String(place.lon) }) : new URLSearchParams({ preset });
  const result = useScix(`/api/scix?${params}`, fallback);
  const outcome = result.error === 'AUTH_UNCONFIGURED' ? 'unconfigured'
    : result.error === 'UPSTREAM_AUTH' ? 'unauthorized'
      : result.error === 'RATE_LIMIT' ? 'rate-limit'
        : result.error ? 'error'
          : !result.data ? 'loading'
            : result.data.cache?.stale ? 'stale'
              : result.data.outcome === 'empty' || !result.data.papers?.length ? 'empty'
                : 'ok';
  const state = outcome === 'empty' ? 'no-data' : outcome === 'rate-limit' ? 'error' : outcome === 'unauthorized' ? 'unauthorized' : outcome;
  const notice = outcome === 'unconfigured' ? s.unconfigured : outcome === 'unauthorized' ? s.unauthorized : outcome === 'rate-limit' ? s.rate : outcome === 'error' ? (ERR[lang]?.[result.error] ?? s.error) : null;
  return <section className="py-4 space-y-2" data-testid="place-section-papers" data-state={state} data-outcome={outcome} aria-live="polite">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium flex items-center gap-2 min-w-0"><BookOpen className="size-4 text-m-accent-fg shrink-0" /><span className="truncate">{title}</span></h3>
      <span className="flex items-center gap-1 shrink-0"><span className={`text-xs ${outcome === 'stale' || outcome === 'rate-limit' ? 'text-amberx' : 'text-m-fg2'}`}>{outcome === 'loading' ? s.loading : outcome === 'ok' ? s.ok : outcome === 'stale' ? s.stale : outcome === 'empty' ? s.empty : s.error}</span>{(outcome === 'error' || outcome === 'rate-limit' || outcome === 'stale' || outcome === 'unauthorized') && <Button variant="ghost" size="icon" onClick={result.retry} aria-label={`${s.retry} ${title}`} title={s.retry} className="text-m-fg"><RefreshCw /></Button>}</span></div>
    {notice && <p role="alert" className="text-xs text-m-fg2">{notice}</p>}
    {result.data?.papers?.length > 0 && outcome !== 'empty' && <ul className="space-y-2">{result.data.papers.map(paper => {
      const authors = paper.authors.slice(0, 3).join(', ');
      return <li key={paper.bibcode} className="text-xs space-y-0.5" data-testid="scix-paper">
        <a href={paper.url} target="_blank" rel="noreferrer" className="text-m-accent-fg break-words">{paper.title}<ExternalLink className="inline size-3 ml-0.5" /></a>
        <p className="text-m-fg2 break-words">{authors || '—'}{paper.authors.length > 3 ? ` ${s.more}` : ''} · {paper.year ?? '—'} · {s.citations(paper.citation_count)}</p>
        <p className="font-mono text-m-fg3 break-words">{paper.bibcode}{paper.doi && <> · DOI <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer" className="text-m-accent-fg">{paper.doi}</a></>}</p>
      </li>;
    })}</ul>}
    <a href={result.searchUrl || fallback} target="_blank" rel="noreferrer" data-testid="scix-search" className="text-xs text-m-accent-fg inline-flex items-center">{s.search}<ExternalLink className="size-3 ml-0.5" /></a>
    {result.data?.fetchedAt && <p className="text-[11px] text-m-fg3 break-words">{s.fetched}: {result.data.fetchedAt} UTC · <a href="https://scixplorer.org" target="_blank" rel="noreferrer" className="text-m-accent-fg" data-testid="scix-source">{s.source}</a> · {result.data.attribution}</p>}
  </section>;
}
