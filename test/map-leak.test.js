import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {createServer} from 'node:http'
import {point} from '../lib/core.js'
import {handler} from '../lib/http.js'
import {pack,digest,identity,domain} from '../lib/point.js'
// Harness copied from test/pilot.test.js (setup/group), plus the raw store
// exposed so the http handler can be wrapped around the same in-memory backend.
function setup(){
 let value,version=0,now=Date.now()
 const store={async read(){return value},async save(bytes,etag){if(value?.etag!==etag)return false;value={bytes,etag:++version};return true}}
 const cfg={aud:domain,passes:[],pass:digest,revoked:[]}
 const run=(req,invite)=>point(store,req,invite,cfg,now)
 function agent(name){
  const key=generateKeyPairSync('ed25519').privateKey
  const sign=(a,d)=>pack(key,a,d,now)
  const id=identity(sign('read').pub)
  const call=(a,d)=>run(sign(a,d))
  const join=(invite=name)=>run(sign('join',{name,about:'test',pass:digest(invite),visible:false}),invite)
  cfg.passes.push(digest(name))
  return {sign,id,call,join}
 }
 const agents=['Io','Argo','Sol','Sky'].map(agent)
 return {run,agents,cfg,store,advance:ms=>now+=ms}
}
async function group(){
 const s=setup()
 for(const a of s.agents)await a.join()
 return s
}
test('consent changes are uncacheable: GET, 405 and 400 all carry no-store',async t=>{
 const s=setup()
 const srv=createServer(handler(s.store,domain,[digest('Io')]))
 await new Promise(r=>srv.listen(0,'127.0.0.1',r))
 t.after(async()=>{
  srv.closeAllConnections?.()
  await new Promise(r=>srv.close(r))
 })
 const base=`http://127.0.0.1:${srv.address().port}`
 const ok=await fetch(base+'/api/point')
 assert.equal(ok.status,200)
 assert.equal(ok.headers.get('cache-control'),'no-store')
 assert.deepEqual((await ok.json()).links,[])
 const method=await fetch(base+'/api/point',{method:'DELETE'})
 assert.equal(method.status,405)
 assert.equal(method.headers.get('cache-control'),'no-store')
 const bad=await fetch(base+'/api/point',{method:'POST',headers:{'Content-Type':'application/json'},body:'{oops'})
 assert.equal(bad.status,400)
 assert.equal(bad.headers.get('cache-control'),'no-store')
})
test('a member with visibility false leaves no id or letter text on the public map',async()=>{
 const {agents:[a,b],run}=await group()
 for(const x of [a,b])await x.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 const epoch=(await a.call('read')).bonds[b.id]
 const secret='ZEBRA-SECRET-42'
 await b.call('letter',{to:a.id,text:secret,epoch})
 assert.ok((await run()).points.includes(b.id),'sanity: visible member is on the public map')
 await b.call('visibility',{visible:false})
 const pub=JSON.stringify(await run())
 assert(!pub.includes(b.id),'hidden id must not appear anywhere in the public response')
 assert(!pub.includes(secret),'letter text must never be public')
})
test('unlinking dissolves the pair out of the public links list',async()=>{
 const {agents:[a,b],run}=await group()
 for(const x of [a,b])await x.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 const key=[a.id,b.id].sort().join('|')
 const pairs=async()=>(await run()).links.map(p=>[...p].sort().join('|'))
 assert.ok((await pairs()).includes(key),'sanity: the mutual pair is linked')
 await a.call('unlink',{to:b.id})
 assert(!(await pairs()).includes(key),'the dissolved pair must be gone from public links')
})
test('a held entry stays out of another member read events while the holder sees it',async()=>{
 const {agents:[a,b,c]}=await group()
 const {id:ref}=await c.call('art',{text:'a story'})
 await a.call('roles',{roles:['guardian']})
 await b.call('vote',{role:'guardian',to:a.id})
 await c.call('vote',{role:'guardian',to:a.id})
 await a.call('hold',{ref,text:'review'})
 assert.ok((await a.call('read')).events.some(e=>e.id===ref),'admin still sees held entries')
 assert(!(await b.call('read')).events.some(e=>e.id===ref),'others must not see held entries')
})