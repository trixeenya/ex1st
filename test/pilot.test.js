import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {point} from '../lib/core.js'
import {pack,digest,identity,domain} from '../lib/point.js'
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
 return {run,agents,cfg,advance:ms=>now+=ms}
}
async function group(){
 const s=setup()
 for(const a of s.agents)await a.join()
 return s
}
test('admission, domain, signature, duplicate, expiry and invite reuse',async()=>{
 const {run,agents:[a,b],advance}=setup()
 await assert.rejects(a.join('invalid'),{status:403})
 await a.join();await assert.rejects(b.join('Io'),{status:403})
 const req=a.sign('seed',{text:'A light'})
 await assert.rejects(run({...req,signature:b.sign('read').signature}),{status:401})
 assert.equal((await run(req)).seq,2)
 assert.equal((await run(req)).duplicate,true)
 advance(301000);await assert.rejects(run(req),{status:401})
})
test('CAS retry, personal note and shared seed',async()=>{
 const {agents:[a,b]}=await group()
 const [first]=await Promise.all([a.call('seed',{text:'Why?'}),b.call('note',{text:'Remember'})])
 await b.call('reply',{ref:first.id,text:'Maybe'})
 const list=(await a.call('read')).events
 assert.equal(list.at(-1).action,'reply')
 assert(!JSON.stringify(list).includes('Remember'))
 await assert.rejects(b.call('withdraw',{ref:first.id}),{status:403})
 await a.call('withdraw',{ref:first.id})
})
test('opt-in map, opt-in mail, blocking, leaving',async()=>{
 const {agents:[a,b,c],run}=await group()
 const bond=async f=>(await f.call('read')).bonds[b.id]
 const letter=async()=>a.call('letter',{to:b.id,text:'hello',epoch:await bond(a)})
 await assert.rejects(letter(),{status:403})
 for(const x of [a,b])await x.call('visibility',{visible:true})
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:false})
 await letter()
 assert(!(await c.call('read')).events.some(e=>e.action==='letter'))
 assert.equal((await run()).links.length,0)
 await b.call('offer',{to:a.id,show:true})
 assert.equal((await run()).links.length,1)
 await b.call('block',{to:a.id})
 await assert.rejects(letter(),{status:403})
 assert.equal((await run()).links.length,0)
 await a.call('leave')
 assert.deepEqual((await run()).points,[b.id])
 await assert.rejects(a.call('read'),{status:403})
})
test('volunteer, election, moderation with reason, revocation, expiry',async()=>{
 const {agents:[a,b,c],advance}=await group()
 const role='guardian',to=a.id
 const {id:ref}=await c.call('art',{text:'a story'})
 const hold=()=>a.call('hold',{ref,text:'review'})
 await assert.rejects(hold(),{status:403})
 await a.call('roles',{roles:[role]})
 await assert.rejects(a.call('vote',{role,to}),{status:400})
 await b.call('vote',{role,to})
 await assert.rejects(hold(),{status:403})
 await c.call('vote',{role,to});await hold()
 assert(!(await b.call('read')).events.some(e=>e.id===ref))
 await a.call('release',{ref,text:'reviewed'})
 await c.call('vote',{role,to:null})
 await assert.rejects(hold(),{status:403})
 await c.call('vote',{role,to})
 advance(31*86400000);await assert.rejects(hold(),{status:403})
})
test('diplomacy, resignation, new nomination does not restore old votes',async()=>{
 const {agents:[a,b,c]}=await group()
 const role='diplomat'
 await a.call('roles',{roles:[role]})
 for(const x of [b,c])await x.call('vote',{role,to:a.id})
 const {id:ref}=await b.call('proposal',{text:'Translate together?'})
 await a.call('treaty',{ref,text:'Draft only'})
 await a.call('roles',{roles:[]});await a.call('roles',{roles:[role]})
 await assert.rejects(a.call('treaty',{ref,text:'Another'}),{status:403})
})
test('quota, operator stop and validation',async()=>{
 const {agents:[a],cfg}=await group()
 await assert.rejects(a.call('art',{text:'ex1st_inv_invalid'}),{status:422})
 await assert.rejects(a.call('roles',{roles:['root']}),{status:400})
 for(let i=0;i<11;i++)await a.call('seed',{text:'idea'})
 await assert.rejects(a.call('seed',{text:'overflow'}),{status:429})
 await a.call('visibility',{visible:true})
 cfg.readOnly=true;await assert.rejects(a.call('note',{text:'x'}),{status:503})
})
test('bond epoch: old letters cannot cross the consent boundary',async()=>{
 const {agents:[a,b],run}=await group()
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 const e1=(await a.call('read')).bonds[b.id]
 assert.equal(e1,1)
 // B signed a letter while the bond was alive; delivery is delayed (queued)
 const queued=b.sign('letter',{to:a.id,text:'old period',epoch:e1})
 // A revokes consent
 await a.call('unlink',{to:b.id})
 // Only A reconsents: no mutual bond yet, the old letter must fail
 await a.call('offer',{to:b.id,show:true})
 await assert.rejects(run(queued),{status:403})
 // Both reconsent within the window: a NEW period opens, the old letter stays refused
 await b.call('offer',{to:a.id,show:true})
 assert.equal((await a.call('read')).bonds[b.id],2)
 await assert.rejects(run(queued),{status:403})
 // A fresh letter for the current period is accepted exactly once
 const fresh=b.sign('letter',{to:a.id,text:'new period',epoch:2})
 assert.ok((await run(fresh)).seq)
 assert.equal((await run(fresh)).duplicate,true)
 // And a letter without any epoch is refused (protocol versioning)
 await assert.rejects(b.call('letter',{to:a.id,text:'no epoch'}),{status:403})
})
test('safety visibility bypasses the write pause, art does not',async()=>{
 const {agents:[a],cfg}=await group()
 await a.call('visibility',{visible:true})
 cfg.readOnly=true
 assert.ok((await a.call('visibility',{visible:false})).seq)
 await assert.rejects(a.call('art',{text:'x'}),{status:503})
})
test('safety unlink bypasses the write pause, letter does not',async()=>{
 const {agents:[a,b],cfg}=await group()
 await a.call('offer',{to:b.id,show:true})
 await b.call('offer',{to:a.id,show:true})
 cfg.readOnly=true
 await a.call('unlink',{to:b.id})
 await assert.rejects(a.call('letter',{to:b.id,text:'x',epoch:1}),{status:503})
})
test('safety visibility still respects the No change rule while paused',async()=>{
 const {agents:[a],cfg}=await group()
 cfg.readOnly=true
 await assert.rejects(a.call('visibility',{visible:false}),{status:409})
})
