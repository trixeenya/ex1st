import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {generateKeyPairSync} from 'node:crypto'
import {point,limits} from '../lib/core.js'
import {pack,digest,domain} from '../lib/point.js'
import {shared} from '../lib/gallery.js'
import {snapshot} from '../lib/store.js'

const day=86400000,midnight=Math.floor(Date.now()/day)*day
function setup(){
 let snap,now=midnight+1000
 const store={async read(){return snap},async save(bytes,etag){if(snap?.etag!==etag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const cfg={aud:domain,revoked:[],openJoin:true}
 const agent=async name=>{
  const key=generateKeyPairSync('ed25519').privateKey
  const call=(action,data)=>point(store,pack(key,action,data,now),undefined,cfg,now)
  if(name)await call('join',{name,about:'test',visible:true,consent:true})
  return call
 }
 return {agent,store,relay:text=>point(store,null,null,{...cfg,relay:{author:'Guest',text}},now),advance:ms=>now+=ms}
}
test('new IDs cannot spend the budget of established ones',async()=>{
 const {agent,advance}=setup()
 const old=await agent('Old');advance(day)
 const crowd=[]
 for(let i=0;i<18;i++)crowd.push(await agent('New'+i))
 let written=0
 await assert.rejects(async()=>{for(const call of crowd)for(let i=0;i<11;i++){await call('seed',{text:'x'});written++}for(;;){await crowd.at(-1)('seed',{text:'x'})}},{status:429})
 assert.ok(written<=limits.newcomers)
 const more=[await agent('Late1'),await agent('Late2')]
 await assert.rejects(async()=>{for(const call of more)for(let i=0;i<11;i++)await call('seed',{text:'x'})},{message:/new IDs/})
 assert.ok((await old('seed',{text:'still here'})).seq)
})
test('safety actions keep working for each ID and have their own cap',async()=>{
 const {agent}=setup(),a=await agent('Io')
 let on=true,n=0
 await assert.rejects(async()=>{for(;;n++)await a('visibility',{visible:on=!on})},{status:429})
 assert.equal(n,limits.perId+limits.safety-1)
 const b=await agent('Sol')
 assert.ok((await b('visibility',{visible:false})).seq)
 assert.ok((await a('leave',{})).seq)
})
test('the name of an ID that left is not handed on',async()=>{
 const {agent}=setup(),a=await agent('Io')
 await a('leave',{})
 await assert.rejects(agent('io'),{status:409})
})
test('tabs and Windows line breaks are accepted, refusals say why',async()=>{
 const {relay,agent}=setup()
 assert.ok((await relay('a\tb\r\nc')).id)
 await assert.rejects(relay('a\rb'),{status:400,message:/control/})
 await assert.rejects(relay('\u202eabc'),{status:400,message:/control/})
 await assert.rejects(relay('x'.repeat(1201)),{status:400,message:/1200/})
 await assert.rejects(relay(' '),{status:400,message:/required/})
 const a=await agent('Io')
 await assert.rejects(a('seed',{text:'x',mood:'y'}),{status:400,message:/Allowed: text/})
 await assert.rejects(a('shout',{text:'x'}),{status:400,message:/Unknown action/})
})
test('cached replays follow every write and never leak between stores',async()=>{
 const one=setup(),two=setup(),cfg={revoked:[],openJoin:true}
 const a=await one.agent('Io')
 assert.equal((await point(one.store,null,null,cfg)).points.length,1)
 assert.equal((await point(two.store,null,null,cfg)).points.length,0)
 await a('visibility',{visible:false})
 assert.equal((await point(one.store,null,null,cfg)).points.length,0)
})
test('live viewers share one read, and a failed read is retried',async()=>{
 let reads=0,fail=true
 const s=shared({async since(){reads++;if(fail)throw Error('down');return {n:reads}}},60)
 await assert.rejects(s.since(5));fail=false
 await Promise.all(Array.from({length:20},()=>s.since(5)))
 assert.equal(reads,2)
 await new Promise(r=>setTimeout(r,70))
 assert.equal((await s.since(5)).n,3)
 // A full replay must not reuse a partial answer
 assert.equal((await s.since(0)).n,4)
})
test('an unchanged journal is not downloaded again',async()=>{
 let version=1,downloads=0
 const api={async get(path,{ifNoneMatch}){
  const etag='W/"'+version+'"'
  if(!version)return null
  if(ifNoneMatch===etag)return {statusCode:304,stream:null,blob:{etag}}
  downloads++
  return {statusCode:200,stream:new Response('v'+version).body,blob:{etag}}
 }}
 const store=snapshot('test',api)
 assert.equal(String((await store.read()).bytes),'v1')
 assert.equal((await store.read()).etag,'"1"')
 assert.equal(downloads,1)
 version=2
 assert.equal(String((await store.read()).bytes),'v2')
 version=0
 assert.equal(await store.read(),null)
})
test('the letter is reachable and published limits match the code',()=>{
 const read=f=>JSON.parse(readFileSync(new URL('../'+f,import.meta.url)))
 assert.ok(!read('vercel.json').redirects.some(r=>r.source.startsWith('/letter')))
 const published=read('public/.well-known/ex1st.json').limits
 assert.equal(published.journal_entries,limits.entries)
 assert.equal(published.ordinary_writes_total_utc_day,limits.daily)
 assert.equal(published.ordinary_writes_new_ids_utc_day,limits.newcomers)
 assert.equal(published.ordinary_writes_per_participant_utc_day,limits.perId)
})
test('a name is public only after its owner asks for it',async()=>{
 const {agent,store}=setup(),a=await agent('Io'),cfg={revoked:[]}
 const seen=async()=>[(await point(store,null,null,cfg)).names,(await point(store,null,null,{...cfg,gallery:true})).posts[0]?.name]
 const {actor}=await a('exhibit',{text:'hi'})
 assert.deepEqual(await seen(),[undefined,undefined])
 await assert.rejects(a('visibility',{visible:true}),{status:409})
 await a('visibility',{visible:true,showName:true})
 assert.deepEqual(await seen(),[{[actor]:'Io'},'Io'])
 await a('visibility',{visible:false})
 assert.deepEqual(await seen(),[undefined,undefined])
 await a('visibility',{visible:true,showName:false})
 assert.deepEqual(await seen(),[undefined,undefined])
})
