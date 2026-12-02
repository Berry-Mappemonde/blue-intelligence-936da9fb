import { afterEach, expect, it, vi } from 'vitest';
import { createBiRelay } from './upstream-proxy.server';
import { createMemoryRelayStore, type RelayEntry } from './relay-store';
import { createCloudRelayStore } from './relay-store.server';
import { normalizeRelayRequest } from './bi-relay-policy';
const url='https://app.test/api/projects';
const data={type:'FeatureCollection',features:[{type:'Feature',properties:{id:'p1'},geometry:null}]};
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('full catalogue is allowlisted and rejects writes before fetch',async()=>{
 expect(normalizeRelayRequest(new Request(url)).path).toBe('/api/projects');
 const f=vi.fn();expect((await createBiRelay(f)(new Request(url,{method:'POST'}))).status).toBe(405);expect(f).not.toHaveBeenCalled();
});
it('catalogue coalesces and stays cached across relay instances for exactly ten minutes',async()=>{
 const f=vi.fn<typeof fetch>(async()=>Response.json(data)),store=createMemoryRelayStore();
 const relay=createBiRelay(f,()=>0,store);
 const responses=await Promise.all([relay(new Request(url)),relay(new Request(url))]);
 expect(f).toHaveBeenCalledTimes(1);expect(responses[0]?.headers.get('X-BI-Cache-TTL')).toBe('600');
 expect((await createBiRelay(f,()=>599999,store)(new Request(url))).headers.get('X-BI-Cache')).toBe('hit');
 await createBiRelay(f,()=>600000,store)(new Request(url));expect(f).toHaveBeenCalledTimes(2);
});
it.each([{error:'broken'},{type:'FeatureCollection',features:'broken'},{type:'FeatureCollection',features:[null]}])('does not cache invalid catalogue successes: %j',async payload=>{
 const f=vi.fn<typeof fetch>(async()=>Response.json(payload)),relay=createBiRelay(f);
 expect((await relay(new Request(url))).status).toBe(502);await relay(new Request(url));expect(f).toHaveBeenCalledTimes(2);
});
it('supports valid empty catalogue without disguising an outage as empty data',async()=>{
 const f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('',{status:503})).mockResolvedValueOnce(Response.json({type:'FeatureCollection',features:[]}));
 const relay=createBiRelay(f);expect((await relay(new Request(url))).status).toBe(502);
 expect((await (await relay(new Request(url))).json()).features).toEqual([]);
});
it('streams gzip for a 3.5 MB catalogue and preserves every feature',async()=>{
 const large={type:'FeatureCollection',features:Array.from({length:4463},(_,id)=>({type:'Feature',properties:{id,description:'x'.repeat(800)},geometry:null}))};
 const expected=JSON.stringify(large);expect(expected.length).toBeGreaterThan(3500000);
 const relay=createBiRelay(async()=>new Response(expected,{headers:{'Content-Type':'application/json'}}));
 const response=await relay(new Request(url,{headers:{'Accept-Encoding':'gzip'}}));
 expect(response.headers.get('Content-Encoding')).toBe('gzip');
 if(!response.body) throw new Error('Missing gzip stream');
 const decoded=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();expect(decoded).toBe(expected);
 const uncompressed=await relay(new Request(url,{headers:{'Accept-Encoding':'gzip;q=0'}}));expect(uncompressed.headers.has('Content-Encoding')).toBe(false);expect(await uncompressed.text()).toBe(expected);
});
it('Cloud adapter writes and reads the complete 3.5 MB cache envelope without truncation',async()=>{
 vi.stubEnv('SUPABASE_URL','https://cloud.test');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','sb_secret_test-fixture');
 const entry:RelayEntry={text:JSON.stringify({description:'x'.repeat(3500000)}),headers:[['Content-Type','application/json']],status:200,expires:600000};
 let saved:RelayEntry|undefined;
 vi.stubGlobal('fetch',vi.fn<typeof fetch>(async(_url,init)=>{if(init?.method==='POST'){saved=JSON.parse(String(init.body)).body as RelayEntry;return new Response(null,{status:201});}return Response.json(saved?[{body:saved}]:[]);}));
 const store=createCloudRelayStore();await store.set('catalogue',entry);expect((await store.get('catalogue'))?.text).toBe(entry.text);expect(store.scope).toBe('cloud');
});
