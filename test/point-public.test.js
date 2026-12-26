import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {point} from '../lib/core.js'
import {pack,digest,identity,domain} from '../lib/point.js'

// Isolated contract tests for GET /api/point (no network, no port).
// Contract per handoff §6: public discovery returns only consenting,
// visible points and mutually shown links. No extra public fields.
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
 const agents=['Io','Argo','Sol'].map(agent)
 return {run,agents,cfg}
}
function assertShape(sky){
 assert.deepEqual(Object.keys(sky).sort(),['links','points'])
 assert.ok(Array.isArray(sky.points)&&Array.isArray(sky.links))
 for(const id of sky.points)assert.equal(typeof id,'string')
 const seen=new Set()
 for(const pair of sky.links){
  assert.equal(pair.length,2,'pair shape')
  const [a,b]=pair
  assert.ok(a<b,'pair sorted a<b')
  assert.notEqual(a,b,'no self-links')
  const k=a+'|'+b
  assert.ok(!seen.has(k),'no duplicate pairs')
  seen.add(k)
  assert.ok(sky.points.includes(a)&&sky.points.includes(b),'link endpoints are visible points')
 }
}
async function couple(){
 const s=await setup()
 const [a,b]=s.agents
 await a.join();await b.join()
 await a.call('visibility',{visible:true})
 await b.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 return {s,a,b}
}

test('empty and shape: keys, sorted unique pairs, ids only',async()=>{
 const {run}=await setup()
 const sky=await run()
 assertShape(sky)
 assert.deepEqual(sky,{points:[],links:[]})
})

test('opt-in map: joined but not visible stays hidden',async()=>{
 const {run,agents:[a]}=await setup()
 await a.join()
 const sky=await run()
 assertShape(sky)
 assert.deepEqual(sky.points,[])
})

test('visibility on shows the point; revocation hides it and drops links',async()=>{
 const {s,a,b}=await couple()
 const sky=await s.run()
 assertShape(sky)
 assert.deepEqual(sky.points.slice().sort(),[a.id,b.id].sort())
 assert.equal(sky.links.length,1)
 assert.ok(sky.links[0].includes(a.id)&&sky.links[0].includes(b.id))
 // revoke
 await a.call('visibility',{visible:false})
 const after=await s.run()
 assertShape(after)
 assert.ok(!after.points.includes(a.id),'revoked point hidden')
 assert.deepEqual(after.links,[],'links drop when a side hides')
 // re-consent restores point and link (offers persist)
 await a.call('visibility',{visible:true})
 const back=await s.run()
 assertShape(back)
 assert.ok(back.points.includes(a.id))
 assert.equal(back.links.length,1)
})

test('link requires show:true on both sides',async()=>{
 const s=await setup();const [a,b]=s.agents
 await a.join();await b.join()
 await a.call('visibility',{visible:true})
 await b.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 assert.equal((await s.run()).links.length,0,'one-sided show is not a link')
 await b.call('offer',{to:a.id,show:false})
 assert.equal((await s.run()).links.length,0,'hidden show is not a link')
 await b.call('offer',{to:a.id,show:true})
 assert.equal((await s.run()).links.length,1)
})

test('unlink and block both dissolve the public link',async()=>{
 const {s,a,b}=await couple()
 assert.equal((await s.run()).links.length,1)
 await a.call('unlink',{to:b.id})
 assert.deepEqual((await s.run()).links,[],'unlink removes the link')
 // re-bond then block
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 assert.equal((await s.run()).links.length,1)
 await b.call('block',{to:a.id})
 assert.deepEqual((await s.run()).links,[],'block removes the link')
})

test('leave retires the point; revoked ids disappear',async()=>{
 const s=await setup();const [a,b]=s.agents;const cfg=s.cfg
 await a.join();await b.join()
 await a.call('visibility',{visible:true})
 await b.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 assert.equal((await s.run()).links.length,1)
 await a.call('leave')
 const after=await s.run()
 assertShape(after)
 assert.ok(!after.points.includes(a.id),'left point gone')
 assert.deepEqual(after.links,[],'links of a left point gone')
 await assert.rejects(a.call('read'),{status:403})
 cfg.revoked.push(b.id)
 const rev=await s.run()
 assertShape(rev)
 assert.ok(!rev.points.includes(b.id),'revoked point gone')
})

test('public GET is stable across repeated calls',async()=>{
 const {s}=await couple()
 const first=await s.run()
 const second=await s.run()
 assert.deepEqual(second,first)
 assertShape(first)
})