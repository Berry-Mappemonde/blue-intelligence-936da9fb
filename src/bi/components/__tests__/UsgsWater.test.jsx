import {afterEach,it,expect,vi} from 'vitest';
import {render,waitFor,cleanup,fireEvent} from '@testing-library/react';
import UsgsWater from '../UsgsWater';
const place={lat:40.544,lon:-74.133};
const sites={features:[{id:'USGS-01376562',properties:{id:'USGS-01376562',monitoring_location_name:'GREAT KILLS HARBOR AT GREAT KILLS NY',site_type_code:'ES'},geometry:{coordinates:[-74.129888,40.538888]}}],cache:{stale:false}};
const water={features:[{properties:{monitoring_location_id:'USGS-01376562',parameter_code:'62620',time:'2020-01-01T00:00:00Z',value:1,unit_of_measure:'ft',approval_status:'Approved'}}],fetchedAt:'2026-12-02T10:00:00Z',cache:{stale:false}};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('metadata renders independently while observations are pending',async()=>{
 vi.stubGlobal('fetch',vi.fn(async url=>String(url).includes('monitoring-locations')?Response.json(sites):new Promise(()=>{})));
 const view=render(<UsgsWater place={place} lang="en"/>);
 await waitFor(()=>expect(view.container.querySelectorAll('a').length).toBe(1));
 expect(view.getByTestId('place-section-water').dataset.state).toBe('loading');
});
it('null observation remains no-data instead of a zero measurement',async()=>{
 vi.stubGlobal('fetch',vi.fn(async url=>Response.json(String(url).includes('monitoring-locations')?sites:{...water,features:water.features.map(f=>({...f,properties:{...f.properties,value:null}}))})));
 const view=render(<UsgsWater place={place} lang="en"/>);
 await waitFor(()=>expect(view.getByTestId('place-section-water').dataset.state).toBe('no-data'));
});
it('stale-cache response is distinct from ordinary success',async()=>{
 vi.stubGlobal('fetch',vi.fn(async url=>Response.json(String(url).includes('monitoring-locations')?sites:{...water,cache:{stale:true},warning:{code:'UPSTREAM_OUTAGE'}})));
 const view=render(<UsgsWater place={place} lang="en"/>);
 await waitFor(()=>expect(view.getByTestId('place-section-water').dataset.state).toBe('stale'));
});
it('429 stays an error and retry can recover without replacing the card',async()=>{
 let failure=true;const fetcher=vi.fn(async url=>String(url).includes('monitoring-locations')?Response.json(sites):failure?Response.json({error:{code:'RATE_LIMIT'}},{status:429}):Response.json(water));vi.stubGlobal('fetch',fetcher);
 const view=render(<UsgsWater place={place} lang="en"/>);
 await waitFor(()=>expect(view.getByTestId('place-section-water').dataset.state).toBe('error'));
 failure=false;fireEvent.click(view.getByRole('button'));
 await waitFor(()=>expect(view.getByTestId('place-section-water').dataset.state).toBe('ok'));
 expect(fetcher).toHaveBeenCalledTimes(4);
});
